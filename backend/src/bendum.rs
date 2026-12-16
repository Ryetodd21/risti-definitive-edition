//! Bendum (Perbendaharaan) — Fase 2 & 3: kas umum, RAB, arsip, OFA
//! (One For All), SPJ, dan laporan keuangan.
//!
//! Money is integer rupiah, never float. The cash balance is always
//! computed from transactions — never entered by hand. Cancelled
//! transactions stay in the table with status `batal` + a reason.
//!
//! Finance endpoints are restricted to bendum/admin (write) and
//! bendum/admin/ketua (read). Sekum and anggota get 403. RAB items can
//! only be edited while the RAB is `draf` or `revisi`.

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use rusqlite::{Row, params};
use serde::{Deserialize, Serialize};

use crate::auth::{AuthUser, ROLE_ADMIN, ROLE_KETUA, require_roles};
use crate::common::{ApiResult, Pagination, clean, csv_escape, db_err, epoch_seconds, err_response, valid_date};
use crate::routes::AppState;

pub fn bendum_router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/kas", get(list_kas).post(create_kas))
        .route("/api/admin/kas/saldo", get(kas_saldo))
        .route("/api/admin/kas/{id}", get(get_kas))
        .route("/api/admin/kas/{id}/batal", post(batal_kas))
        .route("/api/admin/proker/{id}/rab", get(get_rab_by_proker).post(create_rab))
        .route("/api/admin/rab/{id}", get(get_rab).patch(patch_rab))
        .route("/api/admin/rab/{id}/item", post(add_rab_item))
        .route("/api/admin/rab/item/{item_id}", axum::routing::patch(patch_rab_item).delete(delete_rab_item))
        .route("/api/admin/rab/{id}/ajukan", post(rab_ajukan))
        .route("/api/admin/rab/{id}/setujui", post(rab_setujui))
        .route("/api/admin/rab/{id}/tolak", post(rab_tolak))
        .route("/api/admin/rab/{id}/realisasi", get(rab_realisasi))
        .route("/api/admin/arsip", get(list_arsip).post(create_arsip))
        .route("/api/admin/arsip/{id}", get(get_arsip))
        .route("/api/admin/ofa/pemasukan", get(list_ofa_masuk).post(create_ofa_masuk))
        .route("/api/admin/ofa/pembagian", get(list_ofa_bagi).post(create_ofa_bagi))
        .route("/api/admin/ofa/pembagian/{id}", axum::routing::patch(patch_ofa_bagi))
        .route("/api/admin/ofa/rekap", get(ofa_rekap))
        .route("/api/admin/ofa/aturan", get(list_ofa_aturan).post(create_ofa_aturan))
        .route(
            "/api/admin/ofa/aturan/{id}",
            get(get_ofa_aturan)
                .patch(patch_ofa_aturan)
                .delete(delete_ofa_aturan),
        )
        .route("/api/admin/ofa/aturan/{id}/terapkan", post(terapkan_ofa_aturan))
        .route("/api/admin/proker/{id}/spj", post(generate_spj))
        .route("/api/admin/spj", get(list_spj))
        .route("/api/admin/spj/{id}", get(get_spj))
        .route("/api/admin/spj/{id}/unduh", get(spj_csv))
        .route("/api/admin/spj/{id}/setujui", post(spj_setujui))
        .route("/api/admin/laporan/proker/{id}", get(laporan_proker))
        .route("/api/admin/laporan/bendahara", get(laporan_bendahara))
}

fn finance_read(user: &AuthUser) -> ApiResult<()> {
    if user.can_access_finance() {
        Ok(())
    } else {
        Err(err_response(StatusCode::FORBIDDEN, "This endpoint is restricted to bendum, admin, or ketua.", vec![]))
    }
}

fn finance_write(user: &AuthUser) -> ApiResult<()> {
    if user.can_write_finance() {
        Ok(())
    } else {
        Err(err_response(StatusCode::FORBIDDEN, "Only bendum or admin can change financial data.", vec![]))
    }
}

// ---------------------------------------------------------------------------
// Kas umum
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct KasOut {
    pub id: i64,
    pub tanggal: String,
    pub jenis: String,
    pub jumlah: i64,
    pub kategori: String,
    pub proker_id: Option<i64>,
    pub rab_item_id: Option<i64>,
    pub keterangan: String,
    pub bukti_file_id: Option<i64>,
    pub status: String,
    pub batal_alasan: String,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

pub fn kas_from_row(row: &Row) -> rusqlite::Result<KasOut> {
    Ok(KasOut {
        id: row.get("id")?,
        tanggal: row.get("tanggal")?,
        jenis: row.get("jenis")?,
        jumlah: row.get("jumlah")?,
        kategori: row.get("kategori")?,
        proker_id: row.get("proker_id")?,
        rab_item_id: row.get("rab_item_id")?,
        keterangan: row.get("keterangan")?,
        bukti_file_id: row.get("bukti_file_id")?,
        status: row.get("status")?,
        batal_alasan: row.get("batal_alasan")?,
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct KasInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub jenis: String,
    pub jumlah: i64,
    #[serde(default)]
    pub kategori: String,
    pub proker_id: Option<i64>,
    pub rab_item_id: Option<i64>,
    #[serde(default)]
    pub keterangan: String,
    pub bukti_file_id: Option<i64>,
}

async fn create_kas(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<KasInput>,
) -> ApiResult<(StatusCode, Json<KasOut>)> {
    finance_write(&auth)?;
    let jenis = input.jenis.trim().to_lowercase();
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !matches!(jenis.as_str(), "masuk" | "keluar") {
        invalid.push("jenis".to_string());
    }
    if input.jumlah <= 0 {
        invalid.push("jumlah".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid kas fields. Jumlah must be a positive integer (rupiah).", invalid));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(pid) = input.proker_id {
            conn.query_row("SELECT id FROM proker WHERE id = ?1", params![pid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "proker_id does not exist.", vec!["proker_id".to_string()]))?;
        }
        if let Some(rid) = input.rab_item_id {
            let (rab_proker,): (i64,) = conn
                .query_row(
                    "SELECT r.proker_id FROM rab_item ri JOIN rab r ON r.id = ri.rab_id WHERE ri.id = ?1",
                    params![rid],
                    |r| Ok((r.get(0)?,)),
                )
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "rab_item_id does not exist.", vec!["rab_item_id".to_string()]))?;
            if input.proker_id.is_some_and(|pid| pid != rab_proker) {
                return Err(err_response(StatusCode::BAD_REQUEST, "rab_item_id belongs to a different proker.", vec!["rab_item_id".to_string()]));
            }
            if jenis != "keluar" {
                return Err(err_response(StatusCode::BAD_REQUEST, "Only pengeluaran (jenis=keluar) can be linked to a RAB item.", vec!["rab_item_id".to_string()]));
            }
        }
        if let Some(fid) = input.bukti_file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "bukti_file_id does not exist.", vec!["bukti_file_id".to_string()]))?;
        }
        conn.execute(
            "INSERT INTO kas_transaksi (tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'aktif', '', ?9, ?10, ?10)",
            params![input.tanggal.trim(), jenis, input.jumlah, clean(&input.kategori, 60), input.proker_id, input.rab_item_id, clean(&input.keterangan, 500), input.bukti_file_id, auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE id = ?1",
            params![id],
            kas_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "kas.create", "kas_transaksi", item.id, &format!("{} {} {}", item.jenis, item.jumlah, item.kategori));
    Ok((StatusCode::CREATED, Json(item)))
}

#[derive(Debug, Deserialize, Default)]
pub struct KasFilter {
    #[serde(default)]
    pub jenis: String,
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub kategori: String,
    #[serde(default)]
    pub dari: String,
    #[serde(default)]
    pub sampai: String,
    #[serde(default)]
    pub status: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_kas(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KasFilter>,
) -> ApiResult<Json<Vec<KasOut>>> {
    finance_read(&auth)?;
    let jenis = filter.jenis.trim().to_lowercase();
    let status = if filter.status.trim().is_empty() { "aktif".to_string() } else { filter.status.trim().to_lowercase() };
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE (?1 = '' OR jenis = ?1) AND (?2 IS NULL OR proker_id = ?2) AND (?3 = '' OR kategori = ?3) AND (?4 = '' OR tanggal >= ?4) AND (?5 = '' OR tanggal <= ?5) AND (?6 = 'semua' OR status = ?6) ORDER BY tanggal DESC, id DESC LIMIT ?7 OFFSET ?8",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![jenis, filter.proker_id, filter.kategori.trim(), filter.dari.trim(), filter.sampai.trim(), status, filter.page.limit(), filter.page.offset()], kas_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_kas(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<KasOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE id = ?1",
            params![id],
            kas_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

#[derive(Debug, Serialize)]
pub struct SaldoOut {
    pub saldo: i64,
    pub total_masuk: i64,
    pub total_keluar: i64,
}

async fn kas_saldo(auth: AuthUser, State(state): State<AppState>) -> ApiResult<Json<SaldoOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let (masuk, keluar): (i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(CASE WHEN jenis = 'masuk' THEN jumlah ELSE 0 END), 0), COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN jumlah ELSE 0 END), 0) FROM kas_transaksi WHERE status = 'aktif'",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .map_err(db_err)?;
    Ok(Json(SaldoOut { saldo: masuk - keluar, total_masuk: masuk, total_keluar: keluar }))
}

#[derive(Debug, Deserialize, Default)]
pub struct BatalInput {
    #[serde(default)]
    pub alasan: String,
}

/// Cancel a transaction. The row stays in the table (status `batal`) so
/// the books remain auditable — corrections are made with a new entry.
async fn batal_kas(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<BatalInput>,
) -> ApiResult<Json<KasOut>> {
    finance_write(&auth)?;
    let alasan = clean(&input.alasan, 300);
    if alasan.chars().count() < 2 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Alasan pembatalan is required.", vec!["alasan".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        let status: String = conn
            .query_row("SELECT status FROM kas_transaksi WHERE id = ?1", params![id], |r| r.get(0))
            .map_err(db_err)?;
        if status != "aktif" {
            return Err(err_response(StatusCode::CONFLICT, "Transaction is already cancelled.", vec![]));
        }
        conn.execute(
            "UPDATE kas_transaksi SET status = 'batal', batal_alasan = ?1, updated_at = ?2 WHERE id = ?3",
            params![alasan, epoch_seconds() as i64, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE id = ?1",
            params![id],
            kas_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "kas.batal", "kas_transaksi", id, &alasan);
    Ok(Json(item))
}

// ---------------------------------------------------------------------------
// RAB
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct RabItemOut {
    pub id: i64,
    pub rab_id: i64,
    pub uraian: String,
    pub volume: f64,
    pub satuan: String,
    pub harga_satuan: i64,
    pub jumlah: i64,
    pub realisasi: i64,
    pub sisa: i64,
}

#[derive(Debug, Serialize)]
pub struct RabOut {
    pub id: i64,
    pub proker_id: i64,
    pub judul: String,
    pub status: String,
    pub catatan: String,
    pub total_anggaran: i64,
    pub total_realisasi: i64,
    pub dibuat_oleh: i64,
    pub disetujui_oleh: Option<i64>,
    pub items: Vec<RabItemOut>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn load_rab(conn: &rusqlite::Connection, rab_id: i64) -> Result<RabOut, rusqlite::Error> {
    let (id, proker_id, judul, status, catatan, dibuat_oleh, disetujui_oleh, created_at, updated_at): (i64, i64, String, String, String, i64, Option<i64>, i64, i64) = conn.query_row(
        "SELECT id, proker_id, judul, status, catatan, dibuat_oleh, disetujui_oleh, created_at, updated_at FROM rab WHERE id = ?1",
        params![rab_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?, r.get(6)?, r.get(7)?, r.get(8)?)),
    )?;
    let mut stmt = conn.prepare(
        "SELECT ri.id, ri.rab_id, ri.uraian, ri.volume, ri.satuan, ri.harga_satuan, ri.jumlah, COALESCE(SUM(CASE WHEN k.status = 'aktif' AND k.jenis = 'keluar' THEN k.jumlah ELSE 0 END), 0) AS realisasi FROM rab_item ri LEFT JOIN kas_transaksi k ON k.rab_item_id = ri.id WHERE ri.rab_id = ?1 GROUP BY ri.id ORDER BY ri.id",
    )?;
    let items = stmt
        .query_map(params![rab_id], |row| {
            let jumlah: i64 = row.get(6)?;
            let realisasi: i64 = row.get(7)?;
            Ok(RabItemOut {
                id: row.get(0)?,
                rab_id: row.get(1)?,
                uraian: row.get(2)?,
                volume: row.get(3)?,
                satuan: row.get(4)?,
                harga_satuan: row.get(5)?,
                jumlah,
                realisasi,
                sisa: jumlah - realisasi,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    let total_anggaran: i64 = items.iter().map(|i| i.jumlah).sum();
    let total_realisasi: i64 = items.iter().map(|i| i.realisasi).sum();
    Ok(RabOut {
        id,
        proker_id,
        judul,
        status,
        catatan,
        total_anggaran,
        total_realisasi,
        dibuat_oleh,
        disetujui_oleh,
        items,
        created_at,
        updated_at,
    })
}

fn rab_read_guard(user: &AuthUser) -> ApiResult<()> {
    if user.can_access_rab() {
        Ok(())
    } else {
        Err(err_response(StatusCode::FORBIDDEN, "RAB is restricted to bendum, admin, or ketua.", vec![]))
    }
}

#[derive(Debug, Deserialize, Default)]
pub struct RabInput {
    #[serde(default)]
    pub judul: String,
    #[serde(default)]
    pub catatan: String,
}

async fn create_rab(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(proker_id): Path<i64>,
    Json(input): Json<RabInput>,
) -> ApiResult<(StatusCode, Json<RabOut>)> {
    finance_write(&auth)?;
    let judul = clean(&input.judul, 200);
    if judul.chars().count() < 2 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Judul RAB is required.", vec!["judul".to_string()]));
    }
    let now = epoch_seconds() as i64;
    let rab = {
        let conn = state.db.lock();
        conn.query_row("SELECT id FROM proker WHERE id = ?1", params![proker_id], |r| r.get::<_, i64>(0)).map_err(db_err)?;
        conn.execute(
            "INSERT INTO rab (proker_id, judul, status, catatan, dibuat_oleh, disetujui_oleh, created_at, updated_at) VALUES (?1, ?2, 'draf', ?3, ?4, NULL, ?5, ?5)",
            params![proker_id, judul, clean(&input.catatan, 500), auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        load_rab(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.create", "rab", rab.id, &rab.judul);
    Ok((StatusCode::CREATED, Json(rab)))
}

async fn get_rab_by_proker(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(proker_id): Path<i64>,
) -> ApiResult<Json<RabOut>> {
    rab_read_guard(&auth)?;
    let conn = state.db.lock();
    let id: i64 = conn
        .query_row("SELECT id FROM rab WHERE proker_id = ?1", params![proker_id], |r| r.get(0))
        .map_err(db_err)?;
    let rab = load_rab(&conn, id).map_err(db_err)?;
    Ok(Json(rab))
}

async fn get_rab(auth: AuthUser, State(state): State<AppState>, Path(id): Path<i64>) -> ApiResult<Json<RabOut>> {
    rab_read_guard(&auth)?;
    let conn = state.db.lock();
    let rab = load_rab(&conn, id).map_err(db_err)?;
    Ok(Json(rab))
}

async fn patch_rab(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<RabInput>,
) -> ApiResult<Json<RabOut>> {
    finance_write(&auth)?;
    let rab = {
        let conn = state.db.lock();
        let status: String = conn
            .query_row("SELECT status FROM rab WHERE id = ?1", params![id], |r| r.get(0))
            .map_err(db_err)?;
        if !matches!(status.as_str(), "draf" | "revisi") {
            return Err(err_response(
                StatusCode::CONFLICT,
                "RAB can only be edited while status is draf or revisi.",
                vec![],
            ));
        }
        if !input.judul.trim().is_empty() {
            conn.execute("UPDATE rab SET judul = ?1 WHERE id = ?2", params![clean(&input.judul, 200), id]).map_err(db_err)?;
        }
        if !input.catatan.trim().is_empty() {
            conn.execute("UPDATE rab SET catatan = ?1 WHERE id = ?2", params![clean(&input.catatan, 500), id]).map_err(db_err)?;
        }
        conn.execute("UPDATE rab SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        load_rab(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.patch", "rab", id, &rab.judul);
    Ok(Json(rab))
}

#[derive(Debug, Deserialize, Default)]
pub struct RabItemInput {
    #[serde(default)]
    pub uraian: String,
    pub volume: Option<f64>,
    #[serde(default)]
    pub satuan: String,
    pub harga_satuan: Option<i64>,
}

async fn add_rab_item(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(rab_id): Path<i64>,
    Json(input): Json<RabItemInput>,
) -> ApiResult<(StatusCode, Json<RabOut>)> {
    finance_write(&auth)?;
    let uraian = clean(&input.uraian, 300);
    let volume = input.volume.unwrap_or(1.0);
    let harga = input.harga_satuan.unwrap_or(0);
    let mut invalid = Vec::new();
    if !(2..=300).contains(&uraian.chars().count()) {
        invalid.push("uraian".to_string());
    }
    if volume <= 0.0 {
        invalid.push("volume".to_string());
    }
    if harga <= 0 {
        invalid.push("harga_satuan".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid RAB item fields.", invalid));
    }
    let jumlah = (volume * harga as f64).round() as i64;
    let now = epoch_seconds() as i64;
    let rab = {
        let conn = state.db.lock();
        let status: String = conn
            .query_row("SELECT status FROM rab WHERE id = ?1", params![rab_id], |r| r.get(0))
            .map_err(db_err)?;
        if !matches!(status.as_str(), "draf" | "revisi") {
            return Err(err_response(StatusCode::CONFLICT, "Items can only be added while RAB status is draf or revisi.", vec![]));
        }
        conn.execute(
            "INSERT INTO rab_item (rab_id, uraian, volume, satuan, harga_satuan, jumlah, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
            params![rab_id, uraian, volume, clean(&input.satuan, 30), harga, jumlah, now],
        )
        .map_err(db_err)?;
        load_rab(&conn, rab_id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.item_add", "rab", rab_id, &uraian);
    Ok((StatusCode::CREATED, Json(rab)))
}

async fn patch_rab_item(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(item_id): Path<i64>,
    Json(input): Json<RabItemInput>,
) -> ApiResult<Json<RabOut>> {
    finance_write(&auth)?;
    let rab = {
        let conn = state.db.lock();
        let (rab_id, status): (i64, String) = conn
            .query_row(
                "SELECT r.id, r.status FROM rab_item ri JOIN rab r ON r.id = ri.rab_id WHERE ri.id = ?1",
                params![item_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(db_err)?;
        if !matches!(status.as_str(), "draf" | "revisi") {
            return Err(err_response(StatusCode::CONFLICT, "Items can only be edited while RAB status is draf or revisi.", vec![]));
        }
        if !input.uraian.trim().is_empty() {
            conn.execute("UPDATE rab_item SET uraian = ?1 WHERE id = ?2", params![clean(&input.uraian, 300), item_id]).map_err(db_err)?;
        }
        if let Some(volume) = input.volume {
            if volume <= 0.0 {
                return Err(err_response(StatusCode::BAD_REQUEST, "Volume must be positive.", vec!["volume".to_string()]));
            }
            conn.execute("UPDATE rab_item SET volume = ?1 WHERE id = ?2", params![volume, item_id]).map_err(db_err)?;
        }
        if let Some(harga) = input.harga_satuan {
            if harga <= 0 {
                return Err(err_response(StatusCode::BAD_REQUEST, "Harga satuan must be positive.", vec!["harga_satuan".to_string()]));
            }
            conn.execute("UPDATE rab_item SET harga_satuan = ?1 WHERE id = ?2", params![harga, item_id]).map_err(db_err)?;
        }
        if !input.satuan.trim().is_empty() {
            conn.execute("UPDATE rab_item SET satuan = ?1 WHERE id = ?2", params![clean(&input.satuan, 30), item_id]).map_err(db_err)?;
        }
        // Recompute jumlah from the (possibly updated) volume x harga.
        conn.execute(
            "UPDATE rab_item SET jumlah = CAST(ROUND(volume * harga_satuan) AS INTEGER), updated_at = ?1 WHERE id = ?2",
            params![epoch_seconds() as i64, item_id],
        )
        .map_err(db_err)?;
        load_rab(&conn, rab_id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.item_patch", "rab", rab.id, "");
    Ok(Json(rab))
}

async fn delete_rab_item(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(item_id): Path<i64>,
) -> ApiResult<Json<RabOut>> {
    finance_write(&auth)?;
    let rab = {
        let conn = state.db.lock();
        let (rab_id, status): (i64, String) = conn
            .query_row(
                "SELECT r.id, r.status FROM rab_item ri JOIN rab r ON r.id = ri.rab_id WHERE ri.id = ?1",
                params![item_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(db_err)?;
        if !matches!(status.as_str(), "draf" | "revisi") {
            return Err(err_response(StatusCode::CONFLICT, "Items can only be removed while RAB status is draf or revisi.", vec![]));
        }
        let linked: i64 = conn
            .query_row("SELECT COUNT(*) FROM kas_transaksi WHERE rab_item_id = ?1 AND status = 'aktif'", params![item_id], |r| r.get(0))
            .map_err(db_err)?;
        if linked > 0 {
            return Err(err_response(StatusCode::CONFLICT, "Item cannot be removed: it already has kas realisasi linked to it.", vec![]));
        }
        conn.execute("DELETE FROM rab_item WHERE id = ?1", params![item_id]).map_err(db_err)?;
        load_rab(&conn, rab_id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.item_delete", "rab", rab.id, "");
    Ok(Json(rab))
}

fn rab_set_status(
    conn: &rusqlite::Connection,
    id: i64,
    from: &[&str],
    to: &str,
    auth: &AuthUser,
    approver: bool,
) -> Result<(), (StatusCode, Json<crate::common::ApiError>)> {
    let status: String = conn
        .query_row("SELECT status FROM rab WHERE id = ?1", params![id], |r| r.get(0))
        .map_err(db_err)?;
    if !from.contains(&status.as_str()) {
        return Err(err_response(
            StatusCode::CONFLICT,
            format!("RAB status is '{status}'; this action requires one of: {}.", from.join(", ")),
            vec![],
        ));
    }
    if approver {
        conn.execute(
            "UPDATE rab SET status = ?1, disetujui_oleh = ?2, updated_at = ?3 WHERE id = ?4",
            params![to, auth.id, epoch_seconds() as i64, id],
        )
        .map_err(db_err)?;
    } else {
        conn.execute(
            "UPDATE rab SET status = ?1, updated_at = ?2 WHERE id = ?3",
            params![to, epoch_seconds() as i64, id],
        )
        .map_err(db_err)?;
    }
    Ok(())
}

async fn rab_ajukan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<RabOut>> {
    finance_write(&auth)?;
    let rab = {
        let conn = state.db.lock();
        rab_set_status(&conn, id, &["draf", "revisi"], "diajukan", &auth, false)?;
        load_rab(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.ajukan", "rab", id, "");
    Ok(Json(rab))
}

async fn rab_setujui(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<RabOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_KETUA])?;
    let rab = {
        let conn = state.db.lock();
        rab_set_status(&conn, id, &["diajukan"], "disetujui", &auth, true)?;
        load_rab(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.setujui", "rab", id, "");
    Ok(Json(rab))
}

async fn rab_tolak(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<RabInput>,
) -> ApiResult<Json<RabOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_KETUA])?;
    let rab = {
        let conn = state.db.lock();
        rab_set_status(&conn, id, &["diajukan"], "revisi", &auth, true)?;
        if !input.catatan.trim().is_empty() {
            conn.execute("UPDATE rab SET catatan = ?1 WHERE id = ?2", params![clean(&input.catatan, 500), id]).map_err(db_err)?;
        }
        load_rab(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "rab.tolak", "rab", id, "dikembalikan untuk revisi");
    Ok(Json(rab))
}

#[derive(Debug, Serialize)]
pub struct RabRealisasiOut {
    pub rab: RabOut,
    pub total_anggaran: i64,
    pub total_realisasi: i64,
    pub sisa: i64,
}

async fn rab_realisasi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<RabRealisasiOut>> {
    rab_read_guard(&auth)?;
    let conn = state.db.lock();
    let rab = load_rab(&conn, id).map_err(db_err)?;
    Ok(Json(RabRealisasiOut {
        total_anggaran: rab.total_anggaran,
        total_realisasi: rab.total_realisasi,
        sisa: rab.total_anggaran - rab.total_realisasi,
        rab,
    }))
}

// ---------------------------------------------------------------------------
// Arsip
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct ArsipOut {
    pub id: i64,
    pub judul: String,
    pub kategori: String,
    pub proker_id: Option<i64>,
    pub file_id: Option<i64>,
    pub diunggah_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn arsip_from_row(row: &Row) -> rusqlite::Result<ArsipOut> {
    Ok(ArsipOut {
        id: row.get("id")?,
        judul: row.get("judul")?,
        kategori: row.get("kategori")?,
        proker_id: row.get("proker_id")?,
        file_id: row.get("file_id")?,
        diunggah_oleh: row.get("diunggah_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct ArsipInput {
    #[serde(default)]
    pub judul: String,
    #[serde(default)]
    pub kategori: String,
    pub proker_id: Option<i64>,
    pub file_id: Option<i64>,
}

async fn create_arsip(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<ArsipInput>,
) -> ApiResult<(StatusCode, Json<ArsipOut>)> {
    finance_write(&auth)?;
    let judul = clean(&input.judul, 300);
    if judul.chars().count() < 2 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Judul arsip is required.", vec!["judul".to_string()]));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(pid) = input.proker_id {
            conn.query_row("SELECT id FROM proker WHERE id = ?1", params![pid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "proker_id does not exist.", vec!["proker_id".to_string()]))?;
        }
        if let Some(fid) = input.file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "file_id does not exist.", vec!["file_id".to_string()]))?;
        }
        conn.execute(
            "INSERT INTO arsip (judul, kategori, proker_id, file_id, diunggah_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![judul, clean(&input.kategori, 60), input.proker_id, input.file_id, auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, judul, kategori, proker_id, file_id, diunggah_oleh, created_at, updated_at FROM arsip WHERE id = ?1",
            params![id],
            arsip_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "arsip.create", "arsip", item.id, &item.judul);
    Ok((StatusCode::CREATED, Json(item)))
}

#[derive(Debug, Deserialize, Default)]
pub struct ArsipFilter {
    #[serde(default)]
    pub kategori: String,
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_arsip(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<ArsipFilter>,
) -> ApiResult<Json<Vec<ArsipOut>>> {
    finance_read(&auth)?;
    let q = filter.q.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, judul, kategori, proker_id, file_id, diunggah_oleh, created_at, updated_at FROM arsip WHERE (?1 = '' OR kategori = ?1) AND (?2 IS NULL OR proker_id = ?2) AND (?3 = '' OR lower(judul) LIKE '%' || ?3 || '%') ORDER BY id DESC LIMIT ?4 OFFSET ?5",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![filter.kategori.trim(), filter.proker_id, q, filter.page.limit(), filter.page.offset()], arsip_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_arsip(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<ArsipOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, judul, kategori, proker_id, file_id, diunggah_oleh, created_at, updated_at FROM arsip WHERE id = ?1",
            params![id],
            arsip_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

// ---------------------------------------------------------------------------
// OFA — One For All (dana kolektif)
// ---------------------------------------------------------------------------
// Model generik dan bisa dikonfigurasi: pemasukan dicatat per sumber,
// pembagian dicatat per penerima/proker dengan nominal ATAU persentase.
// Tidak ada aturan pembagian tetap yang diasumsikan — persentase/nominal
// ditentukan per record pembagian, dan rekap menunjukkan total masuk,
// total yang sudah dibagikan, dan sisanya.

#[derive(Debug, Serialize)]
pub struct OfaMasukOut {
    pub id: i64,
    pub tanggal: String,
    pub sumber: String,
    pub jumlah: i64,
    pub keterangan: String,
    pub dibuat_oleh: i64,
    pub created_at: i64,
}

fn ofa_masuk_from_row(row: &Row) -> rusqlite::Result<OfaMasukOut> {
    Ok(OfaMasukOut {
        id: row.get("id")?,
        tanggal: row.get("tanggal")?,
        sumber: row.get("sumber")?,
        jumlah: row.get("jumlah")?,
        keterangan: row.get("keterangan")?,
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
    })
}

#[derive(Debug, Serialize)]
pub struct OfaBagiOut {
    pub id: i64,
    pub tanggal: String,
    pub penerima: String,
    pub proker_id: Option<i64>,
    pub mode: String,
    pub persen: Option<f64>,
    pub jumlah: Option<i64>,
    pub status: String,
    pub keterangan: String,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn ofa_bagi_from_row(row: &Row) -> rusqlite::Result<OfaBagiOut> {
    Ok(OfaBagiOut {
        id: row.get("id")?,
        tanggal: row.get("tanggal")?,
        penerima: row.get("penerima")?,
        proker_id: row.get("proker_id")?,
        mode: row.get("mode")?,
        persen: row.get("persen")?,
        jumlah: row.get("jumlah")?,
        status: row.get("status")?,
        keterangan: row.get("keterangan")?,
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct OfaMasukInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub sumber: String,
    pub jumlah: i64,
    #[serde(default)]
    pub keterangan: String,
}

async fn create_ofa_masuk(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<OfaMasukInput>,
) -> ApiResult<(StatusCode, Json<OfaMasukOut>)> {
    finance_write(&auth)?;
    let sumber = clean(&input.sumber, 200);
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !(2..=200).contains(&sumber.chars().count()) {
        invalid.push("sumber".to_string());
    }
    if input.jumlah <= 0 {
        invalid.push("jumlah".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid OFA pemasukan fields.", invalid));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO ofa_pemasukan (tanggal, sumber, jumlah, keterangan, dibuat_oleh, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![input.tanggal.trim(), sumber, input.jumlah, clean(&input.keterangan, 500), auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, tanggal, sumber, jumlah, keterangan, dibuat_oleh, created_at FROM ofa_pemasukan WHERE id = ?1",
            params![id],
            ofa_masuk_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "ofa.masuk", "ofa_pemasukan", item.id, &format!("{} {}", item.sumber, item.jumlah));
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_ofa_masuk(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<OfaMasukOut>>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, tanggal, sumber, jumlah, keterangan, dibuat_oleh, created_at FROM ofa_pemasukan ORDER BY tanggal DESC, id DESC LIMIT ?1 OFFSET ?2")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![page.limit(), page.offset()], ofa_masuk_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct OfaBagiInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub penerima: String,
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub mode: String,
    pub persen: Option<f64>,
    pub jumlah: Option<i64>,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub keterangan: String,
}

async fn create_ofa_bagi(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<OfaBagiInput>,
) -> ApiResult<(StatusCode, Json<OfaBagiOut>)> {
    finance_write(&auth)?;
    let penerima = clean(&input.penerima, 200);
    let mode = if input.mode.trim().is_empty() { "nominal".to_string() } else { input.mode.trim().to_lowercase() };
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !(2..=200).contains(&penerima.chars().count()) {
        invalid.push("penerima".to_string());
    }
    if !matches!(mode.as_str(), "nominal" | "persen") {
        invalid.push("mode".to_string());
    }
    if mode == "nominal" && input.jumlah.is_none_or(|j| j <= 0) {
        invalid.push("jumlah".to_string());
    }
    if mode == "persen" {
        match input.persen {
            Some(p) if p > 0.0 && p <= 100.0 => {}
            _ => invalid.push("persen".to_string()),
        }
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid OFA pembagian fields. Mode 'nominal' needs jumlah > 0; mode 'persen' needs persen between 0 and 100.",
            invalid,
        ));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(pid) = input.proker_id {
            conn.query_row("SELECT id FROM proker WHERE id = ?1", params![pid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "proker_id does not exist.", vec!["proker_id".to_string()]))?;
        }
        conn.execute(
            "INSERT INTO ofa_pembagian (tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'rencana', ?7, ?8, ?9, ?9)",
            params![input.tanggal.trim(), penerima, input.proker_id, mode, input.persen, input.jumlah, clean(&input.keterangan, 500), auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at FROM ofa_pembagian WHERE id = ?1",
            params![id],
            ofa_bagi_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "ofa.bagi", "ofa_pembagian", item.id, &format!("{} mode={}", item.penerima, item.mode));
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_ofa_bagi(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<OfaBagiOut>>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at FROM ofa_pembagian ORDER BY tanggal DESC, id DESC LIMIT ?1 OFFSET ?2")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![page.limit(), page.offset()], ofa_bagi_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

/// Change a distribution's status. When a `persen` distribution is marked
/// `dibagikan`, its nominal amount is computed from the total OFA inflow
/// at that moment and frozen — later inflows do not change it.
async fn patch_ofa_bagi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<OfaBagiInput>,
) -> ApiResult<Json<OfaBagiOut>> {
    finance_write(&auth)?;
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !matches!(status.as_str(), "rencana" | "disetujui" | "dibagikan" | "batal") {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid status.", vec!["status".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        if status == "dibagikan" {
            let (mode, persen, jumlah): (String, Option<f64>, Option<i64>) = conn
                .query_row(
                    "SELECT mode, persen, jumlah FROM ofa_pembagian WHERE id = ?1",
                    params![id],
                    |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
                )
                .map_err(db_err)?;
            if mode == "persen" && jumlah.is_none() {
                let persen = persen.unwrap_or(0.0);
                let total_masuk: i64 = conn
                    .query_row("SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pemasukan", [], |r| r.get(0))
                    .map_err(db_err)?;
                let frozen = (persen / 100.0 * total_masuk as f64).round() as i64;
                conn.execute("UPDATE ofa_pembagian SET jumlah = ?1 WHERE id = ?2", params![frozen, id]).map_err(db_err)?;
            }
        }
        if !status.is_empty() {
            conn.execute(
                "UPDATE ofa_pembagian SET status = ?1, updated_at = ?2 WHERE id = ?3",
                params![status, epoch_seconds() as i64, id],
            )
            .map_err(db_err)?;
        }
        conn.query_row(
            "SELECT id, tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at FROM ofa_pembagian WHERE id = ?1",
            params![id],
            ofa_bagi_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "ofa.bagi_patch", "ofa_pembagian", id, &format!("status={}", item.status));
    Ok(Json(item))
}

#[derive(Debug, Serialize)]
pub struct OfaRekapOut {
    pub total_masuk: i64,
    pub total_dibagikan: i64,
    pub total_rencana: i64,
    pub sisa: i64,
    pub per_penerima: Vec<OfaPerPenerima>,
}

#[derive(Debug, Serialize)]
pub struct OfaPerPenerima {
    pub penerima: String,
    pub total: i64,
}

async fn ofa_rekap(auth: AuthUser, State(state): State<AppState>) -> ApiResult<Json<OfaRekapOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let (total_masuk, total_dibagikan, total_rencana): (i64, i64, i64) = conn
        .query_row(
            "SELECT (SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pemasukan), (SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pembagian WHERE status = 'dibagikan' AND jumlah IS NOT NULL), (SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pembagian WHERE status IN ('rencana', 'disetujui') AND jumlah IS NOT NULL)",
            [],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )
        .map_err(db_err)?;
    let mut stmt = conn
        .prepare("SELECT penerima, COALESCE(SUM(jumlah), 0) AS total FROM ofa_pembagian WHERE status = 'dibagikan' AND jumlah IS NOT NULL GROUP BY penerima ORDER BY total DESC")
        .map_err(db_err)?;
    let per_penerima = stmt
        .query_map([], |row| {
            Ok(OfaPerPenerima {
                penerima: row.get(0)?,
                total: row.get(1)?,
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(OfaRekapOut {
        total_masuk,
        total_dibagikan,
        total_rencana,
        sisa: total_masuk - total_dibagikan,
        per_penerima,
    }))
}

// ---------------------------------------------------------------------------
// OFA split-rule presets ("aturan")
// ---------------------------------------------------------------------------
//
// A preset is a named set of allocations (recipient/proker, mode
// nominal or persen) that can be applied to create draft distributions
// in one step, instead of re-typing the split every time. Presets start
// EMPTY — no fixed percentage split for RisTI is assumed. When any item
// uses mode `persen`, the persen values across the preset must sum to
// exactly 100 (validated server-side).

#[derive(Debug, Serialize)]
pub struct OfaAturanItemOut {
    pub id: i64,
    pub penerima: String,
    pub proker_id: Option<i64>,
    pub mode: String,
    pub persen: Option<f64>,
    pub jumlah: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct OfaAturanOut {
    pub id: i64,
    pub nama: String,
    pub keterangan: String,
    pub items: Vec<OfaAturanItemOut>,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Deserialize, Clone, Default)]
pub struct OfaAturanItemInput {
    #[serde(default)]
    pub penerima: String,
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub mode: String,
    pub persen: Option<f64>,
    pub jumlah: Option<i64>,
}

#[derive(Debug, Deserialize, Default)]
pub struct OfaAturanInput {
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub keterangan: String,
    #[serde(default)]
    pub items: Vec<OfaAturanItemInput>,
}

fn aturan_item_from_row(row: &Row) -> rusqlite::Result<OfaAturanItemOut> {
    Ok(OfaAturanItemOut {
        id: row.get("id")?,
        penerima: row.get("penerima")?,
        proker_id: row.get("proker_id")?,
        mode: row.get("mode")?,
        persen: row.get("persen")?,
        jumlah: row.get("jumlah")?,
    })
}

fn load_aturan(conn: &rusqlite::Connection, id: i64) -> Result<OfaAturanOut, rusqlite::Error> {
    let (nama, keterangan, dibuat_oleh, created_at, updated_at): (String, String, i64, i64, i64) =
        conn.query_row(
            "SELECT nama, keterangan, dibuat_oleh, created_at, updated_at FROM ofa_rule_presets WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        )?;
    let mut stmt = conn.prepare(
        "SELECT id, penerima, proker_id, mode, persen, jumlah FROM ofa_preset_items WHERE preset_id = ?1 ORDER BY id",
    )?;
    let items = stmt
        .query_map(params![id], aturan_item_from_row)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(OfaAturanOut {
        id,
        nama,
        keterangan,
        items,
        dibuat_oleh,
        created_at,
        updated_at,
    })
}

/// Validate preset items. Returns the list of invalid field names
/// (empty = valid). Persen items must sum to 100 across the preset.
fn validate_aturan_items(items: &[OfaAturanItemInput]) -> Vec<String> {
    let mut invalid = Vec::new();
    if items.is_empty() {
        invalid.push("items".to_string());
        return invalid;
    }
    let mut persen_total = 0.0f64;
    let mut has_persen = false;
    for (i, item) in items.iter().enumerate() {
        let penerima = item.penerima.trim();
        let mode = if item.mode.trim().is_empty() {
            "nominal".to_string()
        } else {
            item.mode.trim().to_lowercase()
        };
        if !(2..=200).contains(&penerima.chars().count()) {
            invalid.push(format!("items[{i}].penerima"));
        }
        if !matches!(mode.as_str(), "nominal" | "persen") {
            invalid.push(format!("items[{i}].mode"));
            continue;
        }
        if mode == "nominal" && item.jumlah.is_none_or(|j| j <= 0) {
            invalid.push(format!("items[{i}].jumlah"));
        }
        if mode == "persen" {
            match item.persen {
                Some(p) if p > 0.0 && p <= 100.0 => {
                    has_persen = true;
                    persen_total += p;
                }
                _ => invalid.push(format!("items[{i}].persen")),
            }
        }
    }
    if has_persen && (persen_total - 100.0).abs() > 0.01 {
        invalid.push("items.persen_total".to_string());
    }
    invalid
}

fn insert_aturan_items(
    conn: &rusqlite::Connection,
    preset_id: i64,
    items: &[OfaAturanItemInput],
) -> Result<(), (StatusCode, Json<crate::common::ApiError>)> {
    for item in items {
        if let Some(pid) = item.proker_id {
            conn.query_row(
                "SELECT id FROM proker WHERE id = ?1",
                params![pid],
                |r| r.get::<_, i64>(0),
            )
            .map_err(|_| {
                err_response(
                    StatusCode::BAD_REQUEST,
                    "proker_id does not exist.",
                    vec!["proker_id".to_string()],
                )
            })?;
        }
        let mode = if item.mode.trim().is_empty() {
            "nominal".to_string()
        } else {
            item.mode.trim().to_lowercase()
        };
        conn.execute(
            "INSERT INTO ofa_preset_items (preset_id, penerima, proker_id, mode, persen, jumlah) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![preset_id, clean(&item.penerima, 200), item.proker_id, mode, item.persen, item.jumlah],
        )
        .map_err(db_err)?;
    }
    Ok(())
}

async fn create_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<OfaAturanInput>,
) -> ApiResult<(StatusCode, Json<OfaAturanOut>)> {
    finance_write(&auth)?;
    let nama = clean(&input.nama, 100);
    let mut invalid = validate_aturan_items(&input.items);
    if !(2..=100).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid OFA aturan fields. Items need a recipient and jumlah > 0 (nominal) or persen 0-100; when any item uses persen, the persen values must sum to 100.",
            invalid,
        ));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO ofa_rule_presets (nama, keterangan, dibuat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
            params![nama, clean(&input.keterangan, 500), auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        insert_aturan_items(&conn, id, &input.items)?;
        load_aturan(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "ofa.aturan_create", "ofa_rule_presets", item.id, &item.nama);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<OfaAturanOut>>> {
    finance_read(&auth)?;
    let ids: Vec<i64> = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare("SELECT id FROM ofa_rule_presets ORDER BY id DESC LIMIT ?1 OFFSET ?2")
            .map_err(db_err)?;
        stmt.query_map(params![page.limit(), page.offset()], |r| r.get(0))
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?
    };
    let conn = state.db.lock();
    let mut out = Vec::new();
    for id in ids {
        out.push(load_aturan(&conn, id).map_err(db_err)?);
    }
    Ok(Json(out))
}

async fn get_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<OfaAturanOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    Ok(Json(load_aturan(&conn, id).map_err(db_err)?))
}

async fn patch_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<OfaAturanInput>,
) -> ApiResult<Json<OfaAturanOut>> {
    finance_write(&auth)?;
    let mut invalid = Vec::new();
    if !input.items.is_empty() {
        invalid = validate_aturan_items(&input.items);
    }
    if !input.nama.trim().is_empty() && !(2..=100).contains(&input.nama.trim().chars().count()) {
        invalid.push("nama".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid OFA aturan fields. Persen items must sum to 100.",
            invalid,
        ));
    }
    let item = {
        let conn = state.db.lock();
        // 404 when the preset does not exist.
        conn.query_row(
            "SELECT id FROM ofa_rule_presets WHERE id = ?1",
            params![id],
            |r| r.get::<_, i64>(0),
        )
        .map_err(db_err)?;
        if !input.nama.trim().is_empty() {
            conn.execute(
                "UPDATE ofa_rule_presets SET nama = ?1 WHERE id = ?2",
                params![clean(&input.nama, 100), id],
            )
            .map_err(db_err)?;
        }
        // Only overwrite keterangan when one is sent; an empty patch
        // must not wipe the existing text.
        if !input.keterangan.trim().is_empty() {
            conn.execute(
                "UPDATE ofa_rule_presets SET keterangan = ?1 WHERE id = ?2",
                params![clean(&input.keterangan, 500), id],
            )
            .map_err(db_err)?;
        }
        if !input.items.is_empty() {
            conn.execute(
                "DELETE FROM ofa_preset_items WHERE preset_id = ?1",
                params![id],
            )
            .map_err(db_err)?;
            insert_aturan_items(&conn, id, &input.items)?;
        }
        conn.execute(
            "UPDATE ofa_rule_presets SET updated_at = ?1 WHERE id = ?2",
            params![epoch_seconds() as i64, id],
        )
        .map_err(db_err)?;
        load_aturan(&conn, id).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "ofa.aturan_patch", "ofa_rule_presets", id, &item.nama);
    Ok(Json(item))
}

async fn delete_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    finance_write(&auth)?;
    {
        let conn = state.db.lock();
        let changed = conn
            .execute("DELETE FROM ofa_rule_presets WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "ofa.aturan_delete", "ofa_rule_presets", id, "");
    Ok(Json(serde_json::json!({ "deleted": true, "id": id })))
}

#[derive(Debug, Deserialize, Default)]
pub struct TerapkanAturanInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub keterangan: String,
}

/// Apply a preset: create one draft (`rencana`) distribution per preset
/// item, for the given date. Persen items keep `jumlah = null` until
/// they are marked `dibagikan`, exactly like hand-created distributions.
async fn terapkan_ofa_aturan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<TerapkanAturanInput>,
) -> ApiResult<(StatusCode, Json<Vec<OfaBagiOut>>)> {
    finance_write(&auth)?;
    if !valid_date(&input.tanggal) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid tanggal. Use YYYY-MM-DD.",
            vec!["tanggal".to_string()],
        ));
    }
    let now = epoch_seconds() as i64;
    let created = {
        let conn = state.db.lock();
        let preset = load_aturan(&conn, id).map_err(db_err)?;
        let mut out = Vec::new();
        for item in &preset.items {
            conn.execute(
                "INSERT INTO ofa_pembagian (tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'rencana', ?7, ?8, ?9, ?9)",
                params![input.tanggal.trim(), item.penerima, item.proker_id, item.mode, item.persen, item.jumlah, clean(&input.keterangan, 500), auth.id, now],
            )
            .map_err(db_err)?;
            let bid = conn.last_insert_rowid();
            let row = conn
                .query_row(
                    "SELECT id, tanggal, penerima, proker_id, mode, persen, jumlah, status, keterangan, dibuat_oleh, created_at, updated_at FROM ofa_pembagian WHERE id = ?1",
                    params![bid],
                    ofa_bagi_from_row,
                )
                .map_err(db_err)?;
            out.push(row);
        }
        out
    };
    state.db.audit(
        Some(auth.id),
        "ofa.aturan_terapkan",
        "ofa_rule_presets",
        id,
        &format!("{} distributions created", created.len()),
    );
    Ok((StatusCode::CREATED, Json(created)))
}

// ---------------------------------------------------------------------------
// SPJ (Surat Pertanggungjawaban)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct SpjOut {
    pub id: i64,
    pub proker_id: i64,
    pub periode: String,
    pub status: String,
    pub versi: i64,
    pub ringkasan: serde_json::Value,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn spj_from_row(row: &Row) -> rusqlite::Result<SpjOut> {
    let ringkasan_json: String = row.get("ringkasan_json")?;
    Ok(SpjOut {
        id: row.get("id")?,
        proker_id: row.get("proker_id")?,
        periode: row.get("periode")?,
        status: row.get("status")?,
        versi: row.get("versi")?,
        ringkasan: serde_json::from_str(&ringkasan_json).unwrap_or(serde_json::json!({})),
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct SpjInput {
    #[serde(default)]
    pub periode: String,
}

/// Build an SPJ snapshot for a proker from data already in the system:
/// RAB + items with realisasi, kas transactions for the proker, and
/// attendance recaps for the proker's kegiatan. PDF output is deferred
/// (see IMPLEMENTATION.md); JSON + CSV are available now.
async fn generate_spj(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(proker_id): Path<i64>,
    Json(input): Json<SpjInput>,
) -> ApiResult<(StatusCode, Json<SpjOut>)> {
    finance_write(&auth)?;
    let periode = clean(&input.periode, 60);
    if periode.chars().count() < 2 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Periode is required (e.g. 2026-12 or Semester Ganjil 2026).", vec!["periode".to_string()]));
    }
    let now = epoch_seconds() as i64;
    let spj = {
        let conn = state.db.lock();
        let proker_nama: String = conn
            .query_row("SELECT nama FROM proker WHERE id = ?1", params![proker_id], |r| r.get(0))
            .map_err(db_err)?;
        let rab_json = conn
            .query_row("SELECT id FROM rab WHERE proker_id = ?1", params![proker_id], |r| r.get::<_, i64>(0))
            .ok()
            .and_then(|rab_id| load_rab(&conn, rab_id).ok())
            .map(|rab| {
                serde_json::json!({
                    "id": rab.id,
                    "judul": rab.judul,
                    "status": rab.status,
                    "total_anggaran": rab.total_anggaran,
                    "total_realisasi": rab.total_realisasi,
                    "items": rab.items.iter().map(|i| serde_json::json!({
                        "uraian": i.uraian, "volume": i.volume, "satuan": i.satuan,
                        "harga_satuan": i.harga_satuan, "jumlah": i.jumlah,
                        "realisasi": i.realisasi, "sisa": i.sisa
                    })).collect::<Vec<_>>(),
                })
            })
            .unwrap_or(serde_json::json!(null));
        let mut stmt = conn
            .prepare(
                "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE proker_id = ?1 AND status = 'aktif' ORDER BY tanggal, id",
            )
            .map_err(db_err)?;
        let transaksi = stmt
            .query_map(params![proker_id], kas_from_row)
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        let total_masuk: i64 = transaksi.iter().filter(|t| t.jenis == "masuk").map(|t| t.jumlah).sum();
        let total_keluar: i64 = transaksi.iter().filter(|t| t.jenis == "keluar").map(|t| t.jumlah).sum();
        let mut stmt2 = conn
            .prepare(
                "SELECT k.id, k.nama, COUNT(a.id) AS total, COALESCE(SUM(CASE WHEN a.status = 'hadir' THEN 1 ELSE 0 END), 0) AS hadir FROM kegiatan k LEFT JOIN absensi a ON a.kegiatan_id = k.id WHERE k.proker_id = ?1 GROUP BY k.id ORDER BY k.tanggal",
            )
            .map_err(db_err)?;
        let absensi = stmt2
            .query_map(params![proker_id], |row| {
                Ok(serde_json::json!({
                    "kegiatan_id": row.get::<_, i64>(0)?,
                    "nama": row.get::<_, String>(1)?,
                    "total_peserta": row.get::<_, i64>(2)?,
                    "hadir": row.get::<_, i64>(3)?,
                }))
            })
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        let ringkasan = serde_json::json!({
            "proker_id": proker_id,
            "proker_nama": proker_nama,
            "periode": periode,
            "rab": rab_json,
            "total_masuk": total_masuk,
            "total_keluar": total_keluar,
            "saldo_proker": total_masuk - total_keluar,
            "transaksi": transaksi,
            "absensi_per_kegiatan": absensi,
        });
        let versi: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(versi), 0) + 1 FROM spj WHERE proker_id = ?1",
                params![proker_id],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        conn.execute(
            "INSERT INTO spj (proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at) VALUES (?1, ?2, 'draf', ?3, ?4, ?5, ?6, ?6)",
            params![proker_id, periode, versi, ringkasan.to_string(), auth.id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE id = ?1",
            params![id],
            spj_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "spj.create", "spj", spj.id, &format!("proker={} v{}", proker_id, spj.versi));
    Ok((StatusCode::CREATED, Json(spj)))
}

async fn list_spj(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<SpjFilter>,
) -> ApiResult<Json<Vec<SpjOut>>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE (?1 IS NULL OR proker_id = ?1) ORDER BY id DESC LIMIT ?2 OFFSET ?3",
        )
        .map_err(db_err)?;
    let rows = stmt
        .query_map(params![filter.proker_id, filter.page.limit(), filter.page.offset()], spj_from_row)
        .map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct SpjFilter {
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub proker_id: Option<i64>,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn get_spj(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<SpjOut>> {
    finance_read(&auth)?;
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE id = ?1",
            params![id],
            spj_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn spj_csv(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Query(format): Query<SpjFormat>,
) -> ApiResult<Response> {
    finance_read(&auth)?;
    let spj = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE id = ?1",
            params![id],
            spj_from_row,
        )
        .map_err(db_err)?
    };
    if format.format.trim().eq_ignore_ascii_case("pdf") {
        let bytes = crate::spj_pdf::render_spj_pdf(&spj)
            .map_err(|e| err_response(StatusCode::INTERNAL_SERVER_ERROR, format!("Failed to render SPJ PDF: {e}"), vec![]))?;
        let response = Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "application/pdf")
            .header(
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"spj-{}.pdf\"", spj.id),
            )
            .body(Body::from(bytes))
            .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build PDF response.", vec![]))?;
        return Ok(response);
    }
    let r = &spj.ringkasan;
    let mut csv = String::new();
    csv.push_str(&format!(
        "SPJ — {} — Periode {}\n",
        csv_escape(r["proker_nama"].as_str().unwrap_or("")),
        csv_escape(&spj.periode)
    ));
    csv.push_str(&format!("Status: {}, Versi: {}\n", spj.status, spj.versi));
    csv.push_str(&format!(
        "Total masuk: {}, Total keluar: {}, Saldo: {}\n",
        r["total_masuk"].as_i64().unwrap_or(0),
        r["total_keluar"].as_i64().unwrap_or(0),
        r["saldo_proker"].as_i64().unwrap_or(0)
    ));
    csv.push_str("\nTransaksi\ntanggal,jenis,jumlah,kategori,keterangan\n");
    if let Some(list) = r["transaksi"].as_array() {
        for t in list {
            csv.push_str(&format!(
                "{},{},{},{},{}\n",
                t["tanggal"].as_str().unwrap_or(""),
                t["jenis"].as_str().unwrap_or(""),
                t["jumlah"].as_i64().unwrap_or(0),
                csv_escape(t["kategori"].as_str().unwrap_or("")),
                csv_escape(t["keterangan"].as_str().unwrap_or(""))
            ));
        }
    }
    if let Some(items) = r
        .get("rab")
        .and_then(|rab| rab.get("items"))
        .and_then(|v| v.as_array())
    {
        csv.push_str("\nRAB\nuraian,volume,satuan,harga_satuan,jumlah,realisasi,sisa\n");
        for i in items {
            csv.push_str(&format!(
                "{},{},{},{},{},{},{}\n",
                csv_escape(i["uraian"].as_str().unwrap_or("")),
                i["volume"].as_f64().unwrap_or(0.0),
                csv_escape(i["satuan"].as_str().unwrap_or("")),
                i["harga_satuan"].as_i64().unwrap_or(0),
                i["jumlah"].as_i64().unwrap_or(0),
                i["realisasi"].as_i64().unwrap_or(0),
                i["sisa"].as_i64().unwrap_or(0)
            ));
        }
    }
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"spj-{}.csv\"", spj.id),
        )
        .body(Body::from(csv))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build CSV response.", vec![]))
}

#[derive(Debug, Deserialize, Default)]
pub struct SpjFormat {
    #[serde(default)]
    pub format: String,
}

async fn spj_setujui(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<SpjOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_KETUA])?;
    let item = {
        let conn = state.db.lock();
        let status: String = conn
            .query_row("SELECT status FROM spj WHERE id = ?1", params![id], |r| r.get(0))
            .map_err(db_err)?;
        if status != "diajukan" && status != "draf" {
            return Err(err_response(StatusCode::CONFLICT, format!("SPJ status is '{status}'; only draf or diajukan can be approved."), vec![]));
        }
        conn.execute(
            "UPDATE spj SET status = 'disetujui', updated_at = ?1 WHERE id = ?2",
            params![epoch_seconds() as i64, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE id = ?1",
            params![id],
            spj_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "spj.setujui", "spj", id, "");
    Ok(Json(item))
}

// ---------------------------------------------------------------------------
// Laporan keuangan
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct LaporanProkerOut {
    pub proker_id: i64,
    pub proker_nama: String,
    pub rab: Option<RabOut>,
    pub total_masuk: i64,
    pub total_keluar: i64,
    pub saldo: i64,
    pub transaksi: Vec<KasOut>,
    pub spj: Vec<SpjOut>,
}

async fn laporan_proker(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Query(format): Query<FormatQuery>,
) -> ApiResult<LaporanResponse> {
    finance_read(&auth)?;
    let report = build_laporan_proker(&state, id)?;
    if format.format.trim().eq_ignore_ascii_case("csv") {
        let mut csv = format!("Laporan Keuangan Proker — {}\n", csv_escape(&report.proker_nama));
        csv.push_str(&format!("Total masuk: {}, Total keluar: {}, Saldo: {}\n", report.total_masuk, report.total_keluar, report.saldo));
        if let Some(rab) = &report.rab {
            csv.push_str(&format!("RAB: {} ({}), Total anggaran: {}, Realisasi: {}\n", csv_escape(&rab.judul), rab.status, rab.total_anggaran, rab.total_realisasi));
        }
        csv.push_str("\nTransaksi\ntanggal,jenis,jumlah,kategori,keterangan\n");
        for t in &report.transaksi {
            csv.push_str(&format!("{},{},{},{},{}\n", t.tanggal, t.jenis, t.jumlah, csv_escape(&t.kategori), csv_escape(&t.keterangan)));
        }
        return Ok(LaporanResponse::Csv(csv));
    }
    Ok(LaporanResponse::JsonProker(report))
}

fn build_laporan_proker(state: &AppState, proker_id: i64) -> ApiResult<LaporanProkerOut> {
    let conn = state.db.lock();
    let proker_nama: String = conn
        .query_row("SELECT nama FROM proker WHERE id = ?1", params![proker_id], |r| r.get(0))
        .map_err(db_err)?;
    let rab = conn
        .query_row("SELECT id FROM rab WHERE proker_id = ?1", params![proker_id], |r| r.get::<_, i64>(0))
        .ok()
        .and_then(|rab_id| load_rab(&conn, rab_id).ok());
    let mut stmt = conn
        .prepare(
            "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE proker_id = ?1 AND status = 'aktif' ORDER BY tanggal, id",
        )
        .map_err(db_err)?;
    let transaksi = stmt
        .query_map(params![proker_id], kas_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    let total_masuk: i64 = transaksi.iter().filter(|t| t.jenis == "masuk").map(|t| t.jumlah).sum();
    let total_keluar: i64 = transaksi.iter().filter(|t| t.jenis == "keluar").map(|t| t.jumlah).sum();
    let mut stmt2 = conn
        .prepare("SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj WHERE proker_id = ?1 ORDER BY id DESC")
        .map_err(db_err)?;
    let spj = stmt2
        .query_map(params![proker_id], spj_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(LaporanProkerOut {
        proker_id,
        proker_nama,
        rab,
        total_masuk,
        total_keluar,
        saldo: total_masuk - total_keluar,
        transaksi,
        spj,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct FormatQuery {
    #[serde(default)]
    pub format: String,
}

pub enum LaporanResponse {
    JsonProker(LaporanProkerOut),
    JsonBendahara(LaporanBendaharaOut),
    Csv(String),
}

impl axum::response::IntoResponse for LaporanResponse {
    fn into_response(self) -> axum::response::Response {
        match self {
            LaporanResponse::JsonProker(r) => Json(r).into_response(),
            LaporanResponse::JsonBendahara(r) => Json(r).into_response(),
            LaporanResponse::Csv(csv) => (
                StatusCode::OK,
                [(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")],
                csv,
            )
                .into_response(),
        }
    }
}

#[derive(Debug, Serialize)]
pub struct LaporanBendaharaOut {
    pub dari: String,
    pub sampai: String,
    pub saldo_awal: i64,
    pub total_masuk: i64,
    pub total_keluar: i64,
    pub saldo_akhir: i64,
    pub per_proker: Vec<PerProkerRow>,
    pub per_kategori: Vec<PerKategoriRow>,
    pub spj: Vec<SpjOut>,
}

#[derive(Debug, Serialize)]
pub struct PerProkerRow {
    pub proker_id: Option<i64>,
    pub proker_nama: String,
    pub total_masuk: i64,
    pub total_keluar: i64,
}

#[derive(Debug, Serialize)]
pub struct PerKategoriRow {
    pub kategori: String,
    pub total_masuk: i64,
    pub total_keluar: i64,
}

#[derive(Debug, Deserialize, Default)]
pub struct LaporanBendaharaFilter {
    #[serde(default)]
    pub dari: String,
    #[serde(default)]
    pub sampai: String,
    #[serde(default)]
    pub format: String,
}

async fn laporan_bendahara(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<LaporanBendaharaFilter>,
) -> ApiResult<LaporanResponse> {
    finance_read(&auth)?;
    let dari = filter.dari.trim();
    let sampai = filter.sampai.trim();
    if !dari.is_empty() && !valid_date(dari) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Parameter dari must be YYYY-MM-DD.", vec!["dari".to_string()]));
    }
    if !sampai.is_empty() && !valid_date(sampai) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Parameter sampai must be YYYY-MM-DD.", vec!["sampai".to_string()]));
    }
    let report = {
        let conn = state.db.lock();
        let saldo_awal: i64 = conn
            .query_row(
                "SELECT COALESCE(SUM(CASE WHEN jenis = 'masuk' THEN jumlah WHEN jenis = 'keluar' THEN -jumlah ELSE 0 END), 0) FROM kas_transaksi WHERE status = 'aktif' AND (?1 = '' OR tanggal < ?1)",
                params![dari],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        let (total_masuk, total_keluar): (i64, i64) = conn
            .query_row(
                "SELECT COALESCE(SUM(CASE WHEN jenis = 'masuk' THEN jumlah ELSE 0 END), 0), COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN jumlah ELSE 0 END), 0) FROM kas_transaksi WHERE status = 'aktif' AND (?1 = '' OR tanggal >= ?1) AND (?2 = '' OR tanggal <= ?2)",
                params![dari, sampai],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_err)?;
        let mut stmt = conn
            .prepare(
                "SELECT k.proker_id, COALESCE(p.nama, '(tanpa proker)') AS nama, COALESCE(SUM(CASE WHEN k.jenis = 'masuk' THEN k.jumlah ELSE 0 END), 0), COALESCE(SUM(CASE WHEN k.jenis = 'keluar' THEN k.jumlah ELSE 0 END), 0) FROM kas_transaksi k LEFT JOIN proker p ON p.id = k.proker_id WHERE k.status = 'aktif' AND (?1 = '' OR k.tanggal >= ?1) AND (?2 = '' OR k.tanggal <= ?2) GROUP BY k.proker_id ORDER BY nama",
            )
            .map_err(db_err)?;
        let per_proker = stmt
            .query_map(params![dari, sampai], |row| {
                Ok(PerProkerRow {
                    proker_id: row.get(0)?,
                    proker_nama: row.get(1)?,
                    total_masuk: row.get(2)?,
                    total_keluar: row.get(3)?,
                })
            })
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        let mut stmt2 = conn
            .prepare(
                "SELECT kategori, COALESCE(SUM(CASE WHEN jenis = 'masuk' THEN jumlah ELSE 0 END), 0), COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN jumlah ELSE 0 END), 0) FROM kas_transaksi WHERE status = 'aktif' AND (?1 = '' OR tanggal >= ?1) AND (?2 = '' OR tanggal <= ?2) GROUP BY kategori ORDER BY kategori",
            )
            .map_err(db_err)?;
        let per_kategori = stmt2
            .query_map(params![dari, sampai], |row| {
                Ok(PerKategoriRow {
                    kategori: row.get(0)?,
                    total_masuk: row.get(1)?,
                    total_keluar: row.get(2)?,
                })
            })
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        let mut stmt3 = conn
            .prepare("SELECT id, proker_id, periode, status, versi, ringkasan_json, dibuat_oleh, created_at, updated_at FROM spj ORDER BY id DESC LIMIT 100")
            .map_err(db_err)?;
        let spj = stmt3
            .query_map([], spj_from_row)
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        LaporanBendaharaOut {
            dari: dari.to_string(),
            sampai: sampai.to_string(),
            saldo_awal,
            total_masuk,
            total_keluar,
            saldo_akhir: saldo_awal + total_masuk - total_keluar,
            per_proker,
            per_kategori,
            spj,
        }
    };
    if filter.format.trim().eq_ignore_ascii_case("csv") {
        let mut csv = String::new();
        csv.push_str(&format!("Laporan Keuangan Bendahara — {} s.d. {}\n", report.dari, report.sampai));
        csv.push_str(&format!("Saldo awal: {}, Total masuk: {}, Total keluar: {}, Saldo akhir: {}\n", report.saldo_awal, report.total_masuk, report.total_keluar, report.saldo_akhir));
        csv.push_str("\nPer proker\nproker,total_masuk,total_keluar\n");
        for r in &report.per_proker {
            csv.push_str(&format!("{},{},{}\n", csv_escape(&r.proker_nama), r.total_masuk, r.total_keluar));
        }
        csv.push_str("\nPer kategori\nkategori,total_masuk,total_keluar\n");
        for r in &report.per_kategori {
            csv.push_str(&format!("{},{},{}\n", csv_escape(&r.kategori), r.total_masuk, r.total_keluar));
        }
        return Ok(LaporanResponse::Csv(csv));
    }
    Ok(LaporanResponse::JsonBendahara(report))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{Body, to_bytes};
    use axum::http::Request;
    use serde_json::Value;
    use tower::ServiceExt;

    async fn read_json(res: axum::response::Response) -> (StatusCode, Value) {
        let status = res.status();
        let bytes = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
        let val: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, val)
    }

    fn authed(method: &str, uri: &str, token: &str, json: &str) -> Request<Body> {
        let mut builder = Request::builder().method(method).uri(uri).header("authorization", format!("Bearer {token}"));
        if !json.is_empty() {
            builder = builder.header("content-type", "application/json");
        }
        builder.body(Body::from(json.to_string())).unwrap()
    }

    async fn login_as(app: &axum::Router, email: &str, password: &str) -> String {
        let req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(format!(r#"{{"email":"{email}","password":"{password}"}}"#)))
            .unwrap();
        let (_, body) = read_json(app.clone().oneshot(req).await.unwrap()).await;
        body["token"].as_str().unwrap_or("").to_string()
    }

    async fn setup(app: &axum::Router) -> (String, String, i64) {
        let admin = login_as(app, "admin@risti.local", "RisTI-Admin-Temp-2026!").await;
        // Create a sekum user and a proker to work with.
        let (st, sekum_user) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/auth/register", &admin, r#"{"name":"Sekum","email":"sekum@risti.local","password":"sekum-pass-123","role":"sekum"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let _ = sekum_user;
        let sekum = login_as(app, "sekum@risti.local", "sekum-pass-123").await;
        let (_, proker) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/proker", &admin, r#"{"nama":"Festival Seni","periode":"2026","status":"berjalan"}"#))
                .await.unwrap(),
        )
        .await;
        (admin, sekum, proker["id"].as_i64().unwrap())
    }

    #[tokio::test]
    async fn kas_saldo_and_batal_flow() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, _, proker_id) = setup(&app).await;
        let (st, masuk) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kas", &admin, &format!(r#"{{"tanggal":"2026-12-01","jenis":"masuk","jumlah":5000000,"kategori":"donasi","proker_id":{proker_id}}}"#)))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let (st, keluar) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kas", &admin, &format!(r#"{{"tanggal":"2026-12-02","jenis":"keluar","jumlah":1500000,"kategori":"logistik","proker_id":{proker_id}}}"#)))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let (st, saldo) = read_json(app.clone().oneshot(authed("GET", "/api/admin/kas/saldo", &admin, "")).await.unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(saldo["saldo"], 3500000);
        let kid = keluar["id"].as_i64().unwrap();
        let (st_b, batal) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/kas/{kid}/batal"), &admin, r#"{"alasan":"Salah input nominal"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_b, StatusCode::OK);
        assert_eq!(batal["status"], "batal");
        let (_, saldo2) = read_json(app.clone().oneshot(authed("GET", "/api/admin/kas/saldo", &admin, "")).await.unwrap()).await;
        assert_eq!(saldo2["saldo"], 5000000);
        let _ = masuk;
    }

    #[tokio::test]
    async fn rab_forbidden_for_sekum_and_approval_flow() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, sekum, proker_id) = setup(&app).await;
        // Sekum cannot read RAB.
        let (st_f, _) = read_json(app.clone().oneshot(authed("GET", &format!("/api/admin/proker/{proker_id}/rab"), &sekum, "")).await.unwrap()).await;
        assert_eq!(st_f, StatusCode::FORBIDDEN);
        // Admin creates RAB + item, submits, ketua flow is covered by admin approval here.
        let (st_r, rab) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/proker/{proker_id}/rab"), &admin, r#"{"judul":"RAB Festival"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_r, StatusCode::CREATED);
        let rab_id = rab["id"].as_i64().unwrap();
        let (st_i, rab2) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/rab/{rab_id}/item"), &admin, r#"{"uraian":"Sewa panggung","volume":2,"satuan":"hari","harga_satuan":1500000}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_i, StatusCode::CREATED);
        assert_eq!(rab2["total_anggaran"], 3000000);
        let (st_a, rab3) = read_json(app.clone().oneshot(authed("POST", &format!("/api/admin/rab/{rab_id}/ajukan"), &admin, "")).await.unwrap()).await;
        assert_eq!(st_a, StatusCode::OK);
        assert_eq!(rab3["status"], "diajukan");
        // Items are locked once submitted.
        let (st_locked, _) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/rab/{rab_id}/item"), &admin, r#"{"uraian":"Tambahan","volume":1,"harga_satuan":100000}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_locked, StatusCode::CONFLICT);
        let (st_ok, rab4) = read_json(app.clone().oneshot(authed("POST", &format!("/api/admin/rab/{rab_id}/setujui"), &admin, "")).await.unwrap()).await;
        assert_eq!(st_ok, StatusCode::OK);
        assert_eq!(rab4["status"], "disetujui");
    }

    #[tokio::test]
    async fn ofa_inflow_distribution_and_rekap() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, _, proker_id) = setup(&app).await;
        let (st, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/ofa/pemasukan", &admin, r#"{"tanggal":"2026-12-01","sumber":"Iuran anggota","jumlah":2000000}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let (st, bagi) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/ofa/pembagian", &admin, &format!(r#"{{"tanggal":"2026-12-02","penerima":"Festival Seni","proker_id":{proker_id},"mode":"persen","persen":25}}"#)))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let bid = bagi["id"].as_i64().unwrap();
        // Distribute: 25% of 2.000.000 = 500.000 frozen at distribution time.
        let (st_d, done) = read_json(
            app.clone()
                .oneshot(authed("PATCH", &format!("/api/admin/ofa/pembagian/{bid}"), &admin, r#"{"status":"dibagikan"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_d, StatusCode::OK);
        assert_eq!(done["jumlah"], 500000);
        let (st_r, rekap) = read_json(app.clone().oneshot(authed("GET", "/api/admin/ofa/rekap", &admin, "")).await.unwrap()).await;
        assert_eq!(st_r, StatusCode::OK);
        assert_eq!(rekap["total_masuk"], 2000000);
        assert_eq!(rekap["total_dibagikan"], 500000);
        assert_eq!(rekap["sisa"], 1500000);
    }

    #[tokio::test]
    async fn spj_snapshot_from_system_data() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, _, proker_id) = setup(&app).await;
        let _ = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kas", &admin, &format!(r#"{{"tanggal":"2026-12-01","jenis":"masuk","jumlah":1000000,"kategori":"donasi","proker_id":{proker_id}}}"#)))
                .await.unwrap(),
        )
        .await;
        let (st, spj) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/proker/{proker_id}/spj"), &admin, r#"{"periode":"2026-12"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(spj["ringkasan"]["total_masuk"], 1000000);
        assert_eq!(spj["versi"], 1);
        let spj_id = spj["id"].as_i64().unwrap();
        let (st_c, csv) = read_json(app.clone().oneshot(authed("GET", &format!("/api/admin/spj/{spj_id}/unduh"), &admin, "")).await.unwrap()).await;
        assert_eq!(st_c, StatusCode::OK);
        let _ = csv;
    }

    #[tokio::test]
    async fn spj_pdf_download_returns_real_pdf() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, _, proker_id) = setup(&app).await;
        let _ = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kas", &admin, &format!(r#"{{"tanggal":"2026-12-01","jenis":"masuk","jumlah":1000000,"kategori":"donasi","proker_id":{proker_id}}}"#)))
                .await.unwrap(),
        )
        .await;
        let (_, spj) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/proker/{proker_id}/spj"), &admin, r#"{"periode":"2026-12"}"#))
                .await.unwrap(),
        )
        .await;
        let spj_id = spj["id"].as_i64().unwrap();
        let res = app
            .clone()
            .oneshot(authed("GET", &format!("/api/admin/spj/{spj_id}/unduh?format=pdf"), &admin, ""))
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get("content-type").unwrap().to_str().unwrap(),
            "application/pdf"
        );
        let bytes = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
        assert!(bytes.len() > 1000, "PDF should be non-trivial, got {} bytes", bytes.len());
        assert!(bytes.starts_with(b"%PDF-"), "response must start with the %PDF- magic");
        assert!(bytes.ends_with(b"%%EOF") || bytes.windows(5).any(|w| w == b"%%EOF"), "PDF must end with %%EOF");
        // The same data is still available as CSV (default format).
        let (st_c, _) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/admin/spj/{spj_id}/unduh"), &admin, ""))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_c, StatusCode::OK);
    }

    #[tokio::test]
    async fn ofa_aturan_validates_persen_sum_and_applies() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (admin, _, proker_id) = setup(&app).await;
        // Persen items summing to 90 must be rejected.
        let (st_bad, bad) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/ofa/aturan",
                    &admin,
                    r#"{"nama":"Bagi 90","items":[{"penerima":"A","mode":"persen","persen":60},{"penerima":"B","mode":"persen","persen":30}]}"#,
                ))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_bad, StatusCode::BAD_REQUEST);
        assert!(bad["fields"].as_array().unwrap().iter().any(|f| f == "items.persen_total"));
        // Persen items summing to 100 are accepted.
        let (st_ok, preset) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/ofa/aturan",
                    &admin,
                    &format!(r#"{{"nama":"Bagi 60-40","items":[{{"penerima":"Festival","proker_id":{proker_id},"mode":"persen","persen":60}},{{"penerima":"Kas Umum","mode":"persen","persen":40}}]}}"#),
                ))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_ok, StatusCode::CREATED);
        assert_eq!(preset["items"].as_array().unwrap().len(), 2);
        let pid = preset["id"].as_i64().unwrap();
        // Applying creates draft distributions; persen amounts stay null
        // until a distribution is marked dibagikan.
        let (st_app, applied) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/admin/ofa/aturan/{pid}/terapkan"),
                    &admin,
                    r#"{"tanggal":"2026-12-05"}"#,
                ))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_app, StatusCode::CREATED);
        let applied = applied.as_array().unwrap();
        assert_eq!(applied.len(), 2);
        assert!(applied.iter().all(|d| d["status"] == "rencana"));
        assert!(applied.iter().all(|d| d["jumlah"].is_null()));
        // The preset is listed afterwards.
        let (st_list, list) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/ofa/aturan", &admin, ""))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_list, StatusCode::OK);
        assert_eq!(list.as_array().unwrap().len(), 1);
    }
}
