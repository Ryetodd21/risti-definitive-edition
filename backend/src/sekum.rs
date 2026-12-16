//! Sekum (Administrasi) — Fase 1: surat masuk & keluar (+ disposisi),
//! template surat, absensi kegiatan, inventaris, dan pedoman.
//!
//! Write access: admin + sekum. Read access: any authenticated user
//! (ketua/bendum read-only here; anggota reads kegiatan/pedoman only
//! through the shared endpoints in `admin.rs`).

use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::{Datelike, FixedOffset, NaiveDate, NaiveTime, TimeZone};
use qrcode::QrCode;
use qrcode::render::svg;
use rusqlite::{Row, params};
use serde::{Deserialize, Serialize};

use crate::auth::{AuthUser, ROLE_ADMIN, ROLE_SEKUM, require_roles};
use crate::common::{
    ApiResult, Pagination, clean, csv_escape, db_err, epoch_seconds, err_response, hex_token,
    valid_date,
};
use crate::routes::AppState;

pub fn sekum_router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/surat-masuk", get(list_surat_masuk).post(create_surat_masuk))
        .route("/api/admin/surat-masuk/{id}", get(get_surat_masuk).patch(patch_surat_masuk))
        .route("/api/admin/surat-masuk/{id}/disposisi", get(list_disposisi).post(create_disposisi))
        .route("/api/admin/surat-keluar", get(list_surat_keluar).post(create_surat_keluar))
        .route("/api/admin/surat-keluar/{id}", get(get_surat_keluar).patch(patch_surat_keluar))
        .route("/api/admin/surat/nomor-berikutnya", get(nomor_berikutnya))
        .route("/api/admin/template-surat", get(list_template).post(create_template))
        .route("/api/admin/template-surat/{id}", get(get_template).patch(patch_template))
        .route("/api/admin/template-surat/{id}/buat-surat", post(buat_surat_dari_template))
        .route("/api/admin/kegiatan/{id}/absen", get(list_absen).post(create_absen))
        .route("/api/admin/kegiatan/{id}/absen/rekap", get(rekap_absen))
        .route("/api/admin/kegiatan/{id}/absen.csv", get(absen_csv))
        .route("/api/admin/kegiatan/{id}/absen/qr", get(get_absen_qr).post(create_absen_qr))
        .route("/api/admin/kegiatan/{id}/absen/qr.svg", get(absen_qr_svg))
        .route("/api/admin/absen/{id}", axum::routing::patch(patch_absen))
        .route("/api/admin/inventaris", get(list_inventaris).post(create_inventaris))
        .route("/api/admin/inventaris/{id}", get(get_inventaris).patch(patch_inventaris))
        .route("/api/admin/inventaris/{id}/peminjaman", post(peminjaman))
        .route("/api/admin/inventaris/{id}/pengembalian", post(pengembalian))
        .route("/api/admin/inventaris/{id}/riwayat", get(riwayat_inventaris))
        .route("/api/admin/pedoman", get(list_pedoman).post(create_pedoman))
        .route("/api/admin/pedoman/{id}", get(get_pedoman).patch(patch_pedoman))
        .route("/api/admin/pedoman/{id}/versi-baru", post(pedoman_versi_baru))
}

/// Public (no login) self-service absen routes. These are merged into the
/// PUBLIC router in `routes.rs`, not the admin router — the whole point
/// is that participants can submit attendance from a QR link without an
/// account.
pub fn public_absen_router() -> Router<AppState> {
    Router::new().route("/api/absen/{token}", get(get_absen_link).post(submit_absen))
}

fn write_roles() -> [&'static str; 2] {
    [ROLE_ADMIN, ROLE_SEKUM]
}

/// Next sequence number for a counter kind, scoped to the current year.
/// The counter row is updated inside the same connection lock, so numbers
/// cannot be issued twice.
fn next_counter(conn: &rusqlite::Connection, kind: &str, year: i64) -> rusqlite::Result<i64> {
    let row = conn.query_row(
        "SELECT last_no, year FROM counters WHERE kind = ?1",
        params![kind],
        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
    );
    let next = match row {
        Ok((last, y)) if y == year => last + 1,
        _ => 1,
    };
    conn.execute(
        "INSERT INTO counters (kind, last_no, year) VALUES (?1, ?2, ?3) ON CONFLICT(kind) DO UPDATE SET last_no = ?2, year = ?3",
        params![kind, next, year],
    )?;
    Ok(next)
}

// ---------------------------------------------------------------------------
// Surat masuk & keluar
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct SuratMasukOut {
    pub id: i64,
    pub nomor: String,
    pub tanggal_terima: String,
    pub tanggal_surat: String,
    pub pengirim: String,
    pub perihal: String,
    pub klasifikasi: String,
    pub isi: String,
    pub file_id: Option<i64>,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn surat_masuk_from_row(row: &Row) -> rusqlite::Result<SuratMasukOut> {
    Ok(SuratMasukOut {
        id: row.get("id")?,
        nomor: row.get("nomor")?,
        tanggal_terima: row.get("tanggal_terima")?,
        tanggal_surat: row.get("tanggal_surat")?,
        pengirim: row.get("pengirim")?,
        perihal: row.get("perihal")?,
        klasifikasi: row.get("klasifikasi")?,
        isi: row.get("isi")?,
        file_id: row.get("file_id")?,
        status: row.get("status")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Serialize)]
pub struct SuratKeluarOut {
    pub id: i64,
    pub nomor: String,
    pub tanggal: String,
    pub tujuan: String,
    pub perihal: String,
    pub isi: String,
    pub penandatangan: String,
    pub template_id: Option<i64>,
    pub file_id: Option<i64>,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn surat_keluar_from_row(row: &Row) -> rusqlite::Result<SuratKeluarOut> {
    Ok(SuratKeluarOut {
        id: row.get("id")?,
        nomor: row.get("nomor")?,
        tanggal: row.get("tanggal")?,
        tujuan: row.get("tujuan")?,
        perihal: row.get("perihal")?,
        isi: row.get("isi")?,
        penandatangan: row.get("penandatangan")?,
        template_id: row.get("template_id")?,
        file_id: row.get("file_id")?,
        status: row.get("status")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

const SURAT_MASUK_STATUSES: [&str; 4] = ["baru", "diproses", "selesai", "diarsipkan"];
const SURAT_KELUAR_STATUSES: [&str; 3] = ["draf", "terkirim", "diarsipkan"];

#[derive(Debug, Deserialize, Default)]
pub struct SuratMasukInput {
    #[serde(default)]
    pub tanggal_terima: String,
    #[serde(default)]
    pub tanggal_surat: String,
    #[serde(default)]
    pub pengirim: String,
    #[serde(default)]
    pub perihal: String,
    #[serde(default)]
    pub klasifikasi: String,
    #[serde(default)]
    pub isi: String,
    pub file_id: Option<i64>,
    #[serde(default)]
    pub status: String,
}

async fn create_surat_masuk(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<SuratMasukInput>,
) -> ApiResult<(StatusCode, Json<SuratMasukOut>)> {
    require_roles(&auth, &write_roles())?;
    let pengirim = clean(&input.pengirim, 200);
    let perihal = clean(&input.perihal, 300);
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal_terima) {
        invalid.push("tanggal_terima".to_string());
    }
    if !input.tanggal_surat.is_empty() && !valid_date(&input.tanggal_surat) {
        invalid.push("tanggal_surat".to_string());
    }
    if !(2..=200).contains(&pengirim.chars().count()) {
        invalid.push("pengirim".to_string());
    }
    if !(2..=300).contains(&perihal.chars().count()) {
        invalid.push("perihal".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid surat masuk fields. Dates must be YYYY-MM-DD.", invalid));
    }
    let year: i64 = input.tanggal_terima[0..4].parse().unwrap_or(2026);
    let now = epoch_seconds() as i64;
    let surat = {
        let conn = state.db.lock();
        if let Some(fid) = input.file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "file_id does not exist.", vec!["file_id".to_string()]))?;
        }
        let seq = next_counter(&conn, "surat_masuk", year).map_err(db_err)?;
        let nomor = format!("AG-{year}-{seq:04}");
        conn.execute(
            "INSERT INTO surat_masuk (nomor, tanggal_terima, tanggal_surat, pengirim, perihal, klasifikasi, isi, file_id, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'baru', ?9, ?9)",
            params![nomor, input.tanggal_terima.trim(), input.tanggal_surat.trim(), pengirim, perihal, clean(&input.klasifikasi, 60), clean(&input.isi, 5000), input.file_id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nomor, tanggal_terima, tanggal_surat, pengirim, perihal, klasifikasi, isi, file_id, status, created_at, updated_at FROM surat_masuk WHERE id = ?1",
            params![id],
            surat_masuk_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "surat_masuk.create", "surat_masuk", surat.id, &surat.nomor);
    Ok((StatusCode::CREATED, Json(surat)))
}

#[derive(Debug, Deserialize, Default)]
pub struct SuratFilter {
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub q: String,
    #[serde(default)]
    pub dari: String,
    #[serde(default)]
    pub sampai: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_surat_masuk(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<SuratFilter>,
) -> ApiResult<Json<Vec<SuratMasukOut>>> {
    let q = filter.q.trim().to_lowercase();
    let status = filter.status.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, nomor, tanggal_terima, tanggal_surat, pengirim, perihal, klasifikasi, isi, file_id, status, created_at, updated_at FROM surat_masuk WHERE (?1 = '' OR status = ?1) AND (?2 = '' OR tanggal_terima >= ?2) AND (?3 = '' OR tanggal_terima <= ?3) AND (?4 = '' OR lower(nomor) LIKE '%' || ?4 || '%' OR lower(pengirim) LIKE '%' || ?4 || '%' OR lower(perihal) LIKE '%' || ?4 || '%') ORDER BY id DESC LIMIT ?5 OFFSET ?6",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![status, filter.dari.trim(), filter.sampai.trim(), q, filter.page.limit(), filter.page.offset()], surat_masuk_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_surat_masuk(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<SuratMasukOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, nomor, tanggal_terima, tanggal_surat, pengirim, perihal, klasifikasi, isi, file_id, status, created_at, updated_at FROM surat_masuk WHERE id = ?1",
            params![id],
            surat_masuk_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_surat_masuk(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<SuratMasukInput>,
) -> ApiResult<Json<SuratMasukOut>> {
    require_roles(&auth, &write_roles())?;
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !SURAT_MASUK_STATUSES.contains(&status.as_str()) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid status.", vec!["status".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        if !input.pengirim.trim().is_empty() {
            conn.execute("UPDATE surat_masuk SET pengirim = ?1 WHERE id = ?2", params![clean(&input.pengirim, 200), id]).map_err(db_err)?;
        }
        if !input.perihal.trim().is_empty() {
            conn.execute("UPDATE surat_masuk SET perihal = ?1 WHERE id = ?2", params![clean(&input.perihal, 300), id]).map_err(db_err)?;
        }
        if !input.klasifikasi.trim().is_empty() {
            conn.execute("UPDATE surat_masuk SET klasifikasi = ?1 WHERE id = ?2", params![clean(&input.klasifikasi, 60), id]).map_err(db_err)?;
        }
        if !input.isi.trim().is_empty() {
            conn.execute("UPDATE surat_masuk SET isi = ?1 WHERE id = ?2", params![clean(&input.isi, 5000), id]).map_err(db_err)?;
        }
        if let Some(fid) = input.file_id {
            conn.execute("UPDATE surat_masuk SET file_id = ?1 WHERE id = ?2", params![fid, id]).map_err(db_err)?;
        }
        if !status.is_empty() {
            conn.execute("UPDATE surat_masuk SET status = ?1 WHERE id = ?2", params![status, id]).map_err(db_err)?;
        }
        conn.execute("UPDATE surat_masuk SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, nomor, tanggal_terima, tanggal_surat, pengirim, perihal, klasifikasi, isi, file_id, status, created_at, updated_at FROM surat_masuk WHERE id = ?1",
            params![id],
            surat_masuk_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "surat_masuk.patch", "surat_masuk", id, &item.nomor);
    Ok(Json(item))
}

#[derive(Debug, Serialize)]
pub struct DisposisiOut {
    pub id: i64,
    pub surat_masuk_id: i64,
    pub tujuan: String,
    pub instruksi: String,
    pub batas_waktu: String,
    pub status: String,
    pub dibuat_oleh: i64,
    pub created_at: i64,
}

fn disposisi_from_row(row: &Row) -> rusqlite::Result<DisposisiOut> {
    Ok(DisposisiOut {
        id: row.get("id")?,
        surat_masuk_id: row.get("surat_masuk_id")?,
        tujuan: row.get("tujuan")?,
        instruksi: row.get("instruksi")?,
        batas_waktu: row.get("batas_waktu")?,
        status: row.get("status")?,
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct DisposisiInput {
    #[serde(default)]
    pub tujuan: String,
    #[serde(default)]
    pub instruksi: String,
    #[serde(default)]
    pub batas_waktu: String,
}

async fn create_disposisi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<DisposisiInput>,
) -> ApiResult<(StatusCode, Json<DisposisiOut>)> {
    require_roles(&auth, &write_roles())?;
    let tujuan = clean(&input.tujuan, 120);
    let mut invalid = Vec::new();
    if !(2..=120).contains(&tujuan.chars().count()) {
        invalid.push("tujuan".to_string());
    }
    if !input.batas_waktu.is_empty() && !valid_date(&input.batas_waktu) {
        invalid.push("batas_waktu".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid disposisi fields.", invalid));
    }
    let item = {
        let conn = state.db.lock();
        conn.query_row("SELECT id FROM surat_masuk WHERE id = ?1", params![id], |r| r.get::<_, i64>(0)).map_err(db_err)?;
        conn.execute(
            "INSERT INTO disposisi (surat_masuk_id, tujuan, instruksi, batas_waktu, status, dibuat_oleh, created_at) VALUES (?1, ?2, ?3, ?4, 'baru', ?5, ?6)",
            params![id, tujuan, clean(&input.instruksi, 1000), input.batas_waktu.trim(), auth.id, epoch_seconds() as i64],
        )
        .map_err(db_err)?;
        let did = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, surat_masuk_id, tujuan, instruksi, batas_waktu, status, dibuat_oleh, created_at FROM disposisi WHERE id = ?1",
            params![did],
            disposisi_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "disposisi.create", "surat_masuk", id, &format!("tujuan={}", item.tujuan));
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_disposisi(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Vec<DisposisiOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, surat_masuk_id, tujuan, instruksi, batas_waktu, status, dibuat_oleh, created_at FROM disposisi WHERE surat_masuk_id = ?1 ORDER BY id")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![id], disposisi_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct SuratKeluarInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub tujuan: String,
    #[serde(default)]
    pub perihal: String,
    #[serde(default)]
    pub isi: String,
    #[serde(default)]
    pub penandatangan: String,
    pub template_id: Option<i64>,
    pub file_id: Option<i64>,
    #[serde(default)]
    pub status: String,
}

async fn create_surat_keluar(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<SuratKeluarInput>,
) -> ApiResult<(StatusCode, Json<SuratKeluarOut>)> {
    require_roles(&auth, &write_roles())?;
    let tujuan = clean(&input.tujuan, 200);
    let perihal = clean(&input.perihal, 300);
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !(2..=200).contains(&tujuan.chars().count()) {
        invalid.push("tujuan".to_string());
    }
    if !(2..=300).contains(&perihal.chars().count()) {
        invalid.push("perihal".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid surat keluar fields. Tanggal must be YYYY-MM-DD.", invalid));
    }
    let year: i64 = input.tanggal[0..4].parse().unwrap_or(2026);
    let month: u32 = input.tanggal[5..7].parse().unwrap_or(1);
    let now = epoch_seconds() as i64;
    let surat = {
        let conn = state.db.lock();
        if let Some(tid) = input.template_id {
            conn.query_row("SELECT id FROM template_surat WHERE id = ?1", params![tid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "template_id does not exist.", vec!["template_id".to_string()]))?;
        }
        if let Some(fid) = input.file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "file_id does not exist.", vec!["file_id".to_string()]))?;
        }
        let seq = next_counter(&conn, "surat_keluar", year).map_err(db_err)?;
        let nomor = format!("{seq:03}/RisTI/{month:02}/{year}");
        conn.execute(
            "INSERT INTO surat_keluar (nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'draf', ?9, ?9)",
            params![nomor, input.tanggal.trim(), tujuan, perihal, clean(&input.isi, 5000), clean(&input.penandatangan, 120), input.template_id, input.file_id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at FROM surat_keluar WHERE id = ?1",
            params![id],
            surat_keluar_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "surat_keluar.create", "surat_keluar", surat.id, &surat.nomor);
    Ok((StatusCode::CREATED, Json(surat)))
}

async fn list_surat_keluar(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<SuratFilter>,
) -> ApiResult<Json<Vec<SuratKeluarOut>>> {
    let q = filter.q.trim().to_lowercase();
    let status = filter.status.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at FROM surat_keluar WHERE (?1 = '' OR status = ?1) AND (?2 = '' OR tanggal >= ?2) AND (?3 = '' OR tanggal <= ?3) AND (?4 = '' OR lower(nomor) LIKE '%' || ?4 || '%' OR lower(tujuan) LIKE '%' || ?4 || '%' OR lower(perihal) LIKE '%' || ?4 || '%') ORDER BY id DESC LIMIT ?5 OFFSET ?6",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![status, filter.dari.trim(), filter.sampai.trim(), q, filter.page.limit(), filter.page.offset()], surat_keluar_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_surat_keluar(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<SuratKeluarOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at FROM surat_keluar WHERE id = ?1",
            params![id],
            surat_keluar_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_surat_keluar(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<SuratKeluarInput>,
) -> ApiResult<Json<SuratKeluarOut>> {
    require_roles(&auth, &write_roles())?;
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !SURAT_KELUAR_STATUSES.contains(&status.as_str()) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid status.", vec!["status".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        if !input.tujuan.trim().is_empty() {
            conn.execute("UPDATE surat_keluar SET tujuan = ?1 WHERE id = ?2", params![clean(&input.tujuan, 200), id]).map_err(db_err)?;
        }
        if !input.perihal.trim().is_empty() {
            conn.execute("UPDATE surat_keluar SET perihal = ?1 WHERE id = ?2", params![clean(&input.perihal, 300), id]).map_err(db_err)?;
        }
        if !input.isi.trim().is_empty() {
            conn.execute("UPDATE surat_keluar SET isi = ?1 WHERE id = ?2", params![clean(&input.isi, 5000), id]).map_err(db_err)?;
        }
        if !input.penandatangan.trim().is_empty() {
            conn.execute("UPDATE surat_keluar SET penandatangan = ?1 WHERE id = ?2", params![clean(&input.penandatangan, 120), id]).map_err(db_err)?;
        }
        if let Some(fid) = input.file_id {
            conn.execute("UPDATE surat_keluar SET file_id = ?1 WHERE id = ?2", params![fid, id]).map_err(db_err)?;
        }
        if !status.is_empty() {
            conn.execute("UPDATE surat_keluar SET status = ?1 WHERE id = ?2", params![status, id]).map_err(db_err)?;
        }
        conn.execute("UPDATE surat_keluar SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at FROM surat_keluar WHERE id = ?1",
            params![id],
            surat_keluar_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "surat_keluar.patch", "surat_keluar", id, &item.nomor);
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct NomorQuery {
    #[serde(default)]
    pub jenis: String,
    #[serde(default)]
    pub tanggal: String,
}

/// Peek at the next letter number without issuing it (for form previews).
async fn nomor_berikutnya(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<NomorQuery>,
) -> ApiResult<Json<serde_json::Value>> {
    let jenis = query.jenis.trim().to_lowercase();
    if !matches!(jenis.as_str(), "masuk" | "keluar") {
        return Err(err_response(StatusCode::BAD_REQUEST, "jenis must be 'masuk' or 'keluar'.", vec!["jenis".to_string()]));
    }
    let year: i64 = query.tanggal.get(0..4).and_then(|y| y.parse().ok()).unwrap_or_else(|| chrono::Utc::now().year() as i64);
    let month: u32 = query.tanggal.get(5..7).and_then(|m| m.parse().ok()).unwrap_or(1);
    let kind = if jenis == "masuk" { "surat_masuk" } else { "surat_keluar" };
    let next: i64 = {
        let conn = state.db.lock();
        let row = conn.query_row(
            "SELECT last_no, year FROM counters WHERE kind = ?1",
            params![kind],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        );
        match row {
            Ok((last, y)) if y == year => last + 1,
            _ => 1,
        }
    };
    let nomor = if jenis == "masuk" {
        format!("AG-{year}-{next:04}")
    } else {
        format!("{next:03}/RisTI/{month:02}/{year}")
    };
    Ok(Json(serde_json::json!({ "jenis": jenis, "nomor_berikutnya": nomor })))
}

// ---------------------------------------------------------------------------
// Template surat
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct TemplateOut {
    pub id: i64,
    pub nama: String,
    pub jenis: String,
    pub isi: String,
    pub variabel: Vec<String>,
    pub versi: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn template_from_row(row: &Row) -> rusqlite::Result<TemplateOut> {
    let variabel_json: String = row.get("variabel")?;
    let variabel: Vec<String> = serde_json::from_str(&variabel_json).unwrap_or_default();
    Ok(TemplateOut {
        id: row.get("id")?,
        nama: row.get("nama")?,
        jenis: row.get("jenis")?,
        isi: row.get("isi")?,
        variabel,
        versi: row.get("versi")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

/// Extract `{{variable}}` names from a template body.
fn extract_variables(isi: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut rest = isi;
    while let Some(start) = rest.find("{{") {
        let after = &rest[start + 2..];
        if let Some(end) = after.find("}}") {
            let name = after[..end].trim().to_string();
            if !name.is_empty() && !out.contains(&name) {
                out.push(name);
            }
            rest = &after[end + 2..];
        } else {
            break;
        }
    }
    out
}

#[derive(Debug, Deserialize, Default)]
pub struct TemplateInput {
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub jenis: String,
    #[serde(default)]
    pub isi: String,
}

async fn create_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<(StatusCode, Json<TemplateOut>)> {
    require_roles(&auth, &write_roles())?;
    let nama = clean(&input.nama, 200);
    let jenis = clean(&input.jenis, 60);
    let isi = input.isi.trim().to_string();
    let mut invalid = Vec::new();
    if !(2..=200).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if jenis.is_empty() {
        invalid.push("jenis".to_string());
    }
    if isi.is_empty() || isi.chars().count() > 10000 {
        invalid.push("isi".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid template fields.", invalid));
    }
    let variabel = extract_variables(&isi);
    let now = epoch_seconds() as i64;
    let template = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO template_surat (nama, jenis, isi, variabel, versi, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
            params![nama, jenis, isi, serde_json::to_string(&variabel).unwrap_or_default(), now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nama, jenis, isi, variabel, versi, created_at, updated_at FROM template_surat WHERE id = ?1",
            params![id],
            template_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "template.create", "template_surat", template.id, &template.nama);
    Ok((StatusCode::CREATED, Json(template)))
}

async fn list_template(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<TemplateOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, nama, jenis, isi, variabel, versi, created_at, updated_at FROM template_surat ORDER BY id DESC LIMIT ?1 OFFSET ?2")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![page.limit(), page.offset()], template_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

async fn get_template(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<TemplateOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, nama, jenis, isi, variabel, versi, created_at, updated_at FROM template_surat WHERE id = ?1",
            params![id],
            template_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<Json<TemplateOut>> {
    require_roles(&auth, &write_roles())?;
    let item = {
        let conn = state.db.lock();
        let (old_versi,): (i64,) = conn
            .query_row("SELECT versi FROM template_surat WHERE id = ?1", params![id], |r| Ok((r.get(0)?,)))
            .map_err(db_err)?;
        if !input.nama.trim().is_empty() {
            conn.execute("UPDATE template_surat SET nama = ?1 WHERE id = ?2", params![clean(&input.nama, 200), id]).map_err(db_err)?;
        }
        if !input.jenis.trim().is_empty() {
            conn.execute("UPDATE template_surat SET jenis = ?1 WHERE id = ?2", params![clean(&input.jenis, 60), id]).map_err(db_err)?;
        }
        if !input.isi.trim().is_empty() {
            let isi = input.isi.trim().to_string();
            let variabel = extract_variables(&isi);
            conn.execute(
                "UPDATE template_surat SET isi = ?1, variabel = ?2, versi = ?3 WHERE id = ?4",
                params![isi, serde_json::to_string(&variabel).unwrap_or_default(), old_versi + 1, id],
            )
            .map_err(db_err)?;
        }
        conn.execute("UPDATE template_surat SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, nama, jenis, isi, variabel, versi, created_at, updated_at FROM template_surat WHERE id = ?1",
            params![id],
            template_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "template.patch", "template_surat", id, &item.nama);
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct BuatSuratInput {
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub tujuan: String,
    #[serde(default)]
    pub perihal: String,
    #[serde(default)]
    pub penandatangan: String,
    #[serde(default)]
    pub variabel: serde_json::Value,
}

/// Render a template with the given variables and save the result as a
/// draft surat keluar. Editing the template later does not change letters
/// already created from it.
async fn buat_surat_dari_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<BuatSuratInput>,
) -> ApiResult<(StatusCode, Json<SuratKeluarOut>)> {
    require_roles(&auth, &write_roles())?;
    let mut invalid = Vec::new();
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if input.tujuan.trim().chars().count() < 2 {
        invalid.push("tujuan".to_string());
    }
    if input.perihal.trim().chars().count() < 2 {
        invalid.push("perihal".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid fields.", invalid));
    }
    let year: i64 = input.tanggal[0..4].parse().unwrap_or(2026);
    let month: u32 = input.tanggal[5..7].parse().unwrap_or(1);
    let now = epoch_seconds() as i64;
    let surat = {
        let conn = state.db.lock();
        let (isi,): (String,) = conn
            .query_row("SELECT isi FROM template_surat WHERE id = ?1", params![id], |r| Ok((r.get(0)?,)))
            .map_err(db_err)?;
        let mut rendered = isi;
        if let Some(vars) = input.variabel.as_object() {
            for (key, value) in vars {
                let replacement = match value {
                    serde_json::Value::String(s) => s.clone(),
                    other => other.to_string().trim_matches('"').to_string(),
                };
                rendered = rendered.replace(&format!("{{{{{key}}}}}"), &replacement);
            }
        }
        let seq = next_counter(&conn, "surat_keluar", year).map_err(db_err)?;
        let nomor = format!("{seq:03}/RisTI/{month:02}/{year}");
        conn.execute(
            "INSERT INTO surat_keluar (nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, 'draf', ?8, ?8)",
            params![nomor, input.tanggal.trim(), clean(&input.tujuan, 200), clean(&input.perihal, 300), rendered, clean(&input.penandatangan, 120), id, now],
        )
        .map_err(db_err)?;
        let sid = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nomor, tanggal, tujuan, perihal, isi, penandatangan, template_id, file_id, status, created_at, updated_at FROM surat_keluar WHERE id = ?1",
            params![sid],
            surat_keluar_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "surat_keluar.create_from_template", "surat_keluar", surat.id, &surat.nomor);
    Ok((StatusCode::CREATED, Json(surat)))
}

// ---------------------------------------------------------------------------
// Absensi kegiatan
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct AbsenOut {
    pub id: i64,
    pub kegiatan_id: i64,
    pub nama: String,
    pub status: String,
    pub waktu: String,
    pub dicatat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn absen_from_row(row: &Row) -> rusqlite::Result<AbsenOut> {
    Ok(AbsenOut {
        id: row.get("id")?,
        kegiatan_id: row.get("kegiatan_id")?,
        nama: row.get("nama")?,
        status: row.get("status")?,
        waktu: row.get("waktu")?,
        dicatat_oleh: row.get("dicatat_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

const ABSEN_STATUSES: [&str; 4] = ["hadir", "izin", "sakit", "alpa"];

#[derive(Debug, Deserialize, Default)]
pub struct AbsenInput {
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub waktu: String,
}

async fn create_absen(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
    Json(input): Json<AbsenInput>,
) -> ApiResult<(StatusCode, Json<AbsenOut>)> {
    require_roles(&auth, &write_roles())?;
    let nama = clean(&input.nama, 120);
    let status = input.status.trim().to_lowercase();
    let mut invalid = Vec::new();
    if !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if !ABSEN_STATUSES.contains(&status.as_str()) {
        invalid.push("status".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid absen fields. Status must be hadir, izin, sakit, or alpa.", invalid));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        conn.query_row("SELECT id FROM kegiatan WHERE id = ?1", params![kegiatan_id], |r| r.get::<_, i64>(0)).map_err(db_err)?;
        conn.execute(
            "INSERT INTO absensi (kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6) ON CONFLICT(kegiatan_id, nama) DO UPDATE SET status = excluded.status, waktu = excluded.waktu, dicatat_oleh = excluded.dicatat_oleh, updated_at = excluded.updated_at",
            params![kegiatan_id, nama, status, input.waktu.trim(), auth.id, now],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at FROM absensi WHERE kegiatan_id = ?1 AND nama = ?2",
            params![kegiatan_id, nama],
            absen_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "absen.upsert", "kegiatan", kegiatan_id, &format!("{nama}={status}"));
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_absen(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
) -> ApiResult<Json<Vec<AbsenOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at FROM absensi WHERE kegiatan_id = ?1 ORDER BY nama")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![kegiatan_id], absen_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

async fn patch_absen(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<AbsenInput>,
) -> ApiResult<Json<AbsenOut>> {
    require_roles(&auth, &write_roles())?;
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !ABSEN_STATUSES.contains(&status.as_str()) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid status.", vec!["status".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        if !status.is_empty() {
            conn.execute("UPDATE absensi SET status = ?1 WHERE id = ?2", params![status, id]).map_err(db_err)?;
        }
        if !input.waktu.trim().is_empty() {
            conn.execute("UPDATE absensi SET waktu = ?1 WHERE id = ?2", params![input.waktu.trim(), id]).map_err(db_err)?;
        }
        conn.execute("UPDATE absensi SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at FROM absensi WHERE id = ?1",
            params![id],
            absen_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "absen.patch", "absensi", id, &item.nama);
    Ok(Json(item))
}

#[derive(Debug, Serialize)]
pub struct RekapAbsenOut {
    pub kegiatan_id: i64,
    pub total: i64,
    pub hadir: i64,
    pub izin: i64,
    pub sakit: i64,
    pub alpa: i64,
}

async fn rekap_absen(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
) -> ApiResult<Json<RekapAbsenOut>> {
    let conn = state.db.lock();
    let rekap = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN status = 'hadir' THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'izin' THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'sakit' THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'alpa' THEN 1 ELSE 0 END), 0) FROM absensi WHERE kegiatan_id = ?1",
            params![kegiatan_id],
            |row| {
                Ok(RekapAbsenOut {
                    kegiatan_id,
                    total: row.get(0)?,
                    hadir: row.get(1)?,
                    izin: row.get(2)?,
                    sakit: row.get(3)?,
                    alpa: row.get(4)?,
                })
            },
        )
        .map_err(db_err)?;
    Ok(Json(rekap))
}

async fn absen_csv(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
) -> ApiResult<(StatusCode, [(axum::http::header::HeaderName, &'static str); 1], String)> {
    let (nama_kegiatan, rows) = {
        let conn = state.db.lock();
        let nama: String = conn
            .query_row("SELECT nama FROM kegiatan WHERE id = ?1", params![kegiatan_id], |r| r.get(0))
            .map_err(db_err)?;
        let mut stmt = conn
            .prepare("SELECT id, kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at FROM absensi WHERE kegiatan_id = ?1 ORDER BY nama")
            .map_err(db_err)?;
        let items = stmt
            .query_map(params![kegiatan_id], absen_from_row)
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        (nama, items)
    };
    let mut csv = format!("Daftar Hadir — {}\n", csv_escape(&nama_kegiatan));
    csv.push_str("nama,status,waktu\n");
    for r in rows {
        csv.push_str(&format!("{},{},{}\n", csv_escape(&r.nama), r.status, csv_escape(&r.waktu)));
    }
    Ok((StatusCode::OK, [(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")], csv))
}

// ---------------------------------------------------------------------------
// QR / self-service absen
// ---------------------------------------------------------------------------
//
// A sekum/admin generates one tokenised link per kegiatan. The link is
// encoded as a real QR code (SVG) and can be opened without a login.
// Times are interpreted as WIB (Asia/Jakarta, UTC+7): the absen window
// opens at the kegiatan's start and closes `tutup_setelah_jam` hours
// after it ends (default 2 hours, configurable per link).
// A name can only be submitted once per kegiatan through the public
// link — a duplicate is 409 (sekum can still correct it via the admin
// absen endpoints). Every self-service submission is audit-logged with
// no user id (`dicatat_oleh = 0` on the row).

/// Kegiatan times are WIB.
const WIB_OFFSET_SECS: i64 = 7 * 3600;

/// (opens_at, ends_at) as epoch seconds for a kegiatan row.
fn kegiatan_window(tanggal: &str, jam_mulai: &str, jam_selesai: &str) -> Option<(i64, i64)> {
    let date = NaiveDate::parse_from_str(tanggal, "%Y-%m-%d").ok()?;
    let tz = FixedOffset::east_opt(WIB_OFFSET_SECS as i32)?;
    let start_time = if jam_mulai.trim().is_empty() {
        NaiveTime::from_hms_opt(0, 0, 0)?
    } else {
        NaiveTime::parse_from_str(jam_mulai.trim(), "%H:%M").ok()?
    };
    let start = tz
        .from_local_datetime(&date.and_time(start_time))
        .single()?
        .timestamp();
    let end = if jam_selesai.trim().is_empty() {
        start + 2 * 3600
    } else {
        let end_time = NaiveTime::parse_from_str(jam_selesai.trim(), "%H:%M").ok()?;
        let e = tz
            .from_local_datetime(&date.and_time(end_time))
            .single()?
            .timestamp();
        if e <= start {
            start + 2 * 3600
        } else {
            e
        }
    };
    Some((start, end))
}

/// Current time as "HH:MM" in WIB.
fn wib_hhmm(epoch: i64) -> String {
    let mins = (epoch + WIB_OFFSET_SECS).div_euclid(60).rem_euclid(24 * 60);
    format!("{:02}:{:02}", mins / 60, mins % 60)
}

/// Base URL baked into QR codes. Override with `PUBLIC_BASE_URL`
/// (the origin participants actually open, e.g. the frontend URL).
fn public_base_url() -> String {
    std::env::var("PUBLIC_BASE_URL")
        .unwrap_or_else(|_| "http://localhost:3005".to_string())
        .trim_end_matches('/')
        .to_string()
}

fn absen_url_for(token: &str) -> String {
    format!("{}/api/absen/{token}", public_base_url())
}

fn qr_svg_for(url: &str) -> Result<String, String> {
    let code = QrCode::new(url.as_bytes()).map_err(|e| e.to_string())?;
    Ok(code
        .render::<svg::Color>()
        .min_dimensions(240, 240)
        .dark_color(svg::Color("#000000"))
        .light_color(svg::Color("#ffffff"))
        .build())
}

#[derive(Debug, Serialize)]
pub struct AbsenLinkOut {
    pub id: i64,
    pub kegiatan_id: i64,
    pub kegiatan_nama: String,
    pub token: String,
    pub absen_url: String,
    pub qr_svg: String,
    pub dibuka_pada_epoch: i64,
    pub berlaku_sampai_epoch: i64,
    pub dibuat_oleh: i64,
    pub created_at: i64,
}

fn absen_link_out(
    conn: &rusqlite::Connection,
    link_id: i64,
    kegiatan_nama: &str,
    dibuka_pada_epoch: i64,
) -> Result<AbsenLinkOut, rusqlite::Error> {
    let (kegiatan_id, token, berlaku_sampai_epoch, dibuat_oleh, created_at): (
        i64,
        String,
        i64,
        i64,
        i64,
    ) = conn.query_row(
        "SELECT kegiatan_id, token, berlaku_sampai_epoch, dibuat_oleh, created_at FROM absen_links WHERE id = ?1",
        params![link_id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
    )?;
    let absen_url = absen_url_for(&token);
    let qr_svg = qr_svg_for(&absen_url).unwrap_or_default();
    Ok(AbsenLinkOut {
        id: link_id,
        kegiatan_id,
        kegiatan_nama: kegiatan_nama.to_string(),
        token,
        absen_url,
        qr_svg,
        dibuka_pada_epoch,
        berlaku_sampai_epoch,
        dibuat_oleh,
        created_at,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct AbsenQrInput {
    /// Hours after the kegiatan ends until the link closes (default 2).
    pub tutup_setelah_jam: Option<f64>,
    /// When true, always create a fresh token instead of reusing the
    /// still-valid one.
    #[serde(default)]
    pub regenerate: bool,
}

async fn create_absen_qr(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
    Json(input): Json<AbsenQrInput>,
) -> ApiResult<(StatusCode, Json<AbsenLinkOut>)> {
    require_roles(&auth, &write_roles())?;
    let tutup_setelah_jam = input.tutup_setelah_jam.unwrap_or(2.0).clamp(0.0, 72.0);
    let now = epoch_seconds() as i64;
    let (out, created) = {
        let conn = state.db.lock();
        let (nama, tanggal, jam_mulai, jam_selesai, status): (String, String, String, String, String) =
            conn.query_row(
                "SELECT nama, tanggal, jam_mulai, jam_selesai, status FROM kegiatan WHERE id = ?1",
                params![kegiatan_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(db_err)?;
        if status == "batal" {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Kegiatan is cancelled; no absen link can be created.",
                vec![],
            ));
        }
        let (buka, selesai) = kegiatan_window(&tanggal, &jam_mulai, &jam_selesai).ok_or_else(|| {
            err_response(
                StatusCode::BAD_REQUEST,
                "Kegiatan has an invalid tanggal or jam.",
                vec!["tanggal".to_string()],
            )
        })?;
        let tutup = selesai + (tutup_setelah_jam * 3600.0) as i64;
        if !input.regenerate {
            let existing: Option<i64> = conn
                .query_row(
                    "SELECT id FROM absen_links WHERE kegiatan_id = ?1 AND berlaku_sampai_epoch > ?2 ORDER BY id DESC LIMIT 1",
                    params![kegiatan_id, now],
                    |r| r.get(0),
                )
                .ok();
            if let Some(link_id) = existing {
                let out = absen_link_out(&conn, link_id, &nama, buka).map_err(db_err)?;
                return Ok((StatusCode::OK, Json(out)));
            }
        }
        let token = format!("abs_{}", hex_token(24));
        conn.execute(
            "INSERT INTO absen_links (kegiatan_id, token, berlaku_sampai_epoch, dibuat_oleh, created_at) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![kegiatan_id, token, tutup, auth.id, now],
        )
        .map_err(db_err)?;
        let link_id = conn.last_insert_rowid();
        let out = absen_link_out(&conn, link_id, &nama, buka).map_err(db_err)?;
        (out, true)
    };
    state.db.audit(
        Some(auth.id),
        "absen.qr_create",
        "kegiatan",
        kegiatan_id,
        &format!("token={}", out.token),
    );
    Ok((
        if created { StatusCode::CREATED } else { StatusCode::OK },
        Json(out),
    ))
}

async fn get_absen_qr(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
) -> ApiResult<Json<AbsenLinkOut>> {
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let (nama, tanggal, jam_mulai, jam_selesai): (String, String, String, String) = conn
            .query_row(
                "SELECT nama, tanggal, jam_mulai, jam_selesai FROM kegiatan WHERE id = ?1",
                params![kegiatan_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(db_err)?;
        let (buka, _selesai) =
            kegiatan_window(&tanggal, &jam_mulai, &jam_selesai).unwrap_or((0, 0));
        let link_id: i64 = conn
            .query_row(
                "SELECT id FROM absen_links WHERE kegiatan_id = ?1 AND berlaku_sampai_epoch > ?2 ORDER BY id DESC LIMIT 1",
                params![kegiatan_id, now],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        absen_link_out(&conn, link_id, &nama, buka).map_err(db_err)?
    };
    Ok(Json(out))
}

async fn absen_qr_svg(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(kegiatan_id): Path<i64>,
) -> ApiResult<Response> {
    let now = epoch_seconds() as i64;
    let token: String = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT token FROM absen_links WHERE kegiatan_id = ?1 AND berlaku_sampai_epoch > ?2 ORDER BY id DESC LIMIT 1",
            params![kegiatan_id, now],
            |r| r.get(0),
        )
        .map_err(db_err)?
    };
    let svg = qr_svg_for(&absen_url_for(&token))
        .map_err(|e| err_response(StatusCode::INTERNAL_SERVER_ERROR, format!("Failed to render QR code: {e}"), vec![]))?;
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "image/svg+xml")
        .body(Body::from(svg))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build QR response.", vec![]))
}

#[derive(Debug, Serialize)]
pub struct AbsenLinkInfo {
    pub token: String,
    pub kegiatan_id: i64,
    pub kegiatan_nama: String,
    pub tanggal: String,
    pub jam_mulai: String,
    pub jam_selesai: String,
    pub terbuka: bool,
    pub dibuka_pada_epoch: i64,
    pub berlaku_sampai_epoch: i64,
    pub sekarang_epoch: i64,
}

async fn get_absen_link(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> ApiResult<Json<AbsenLinkInfo>> {
    let now = epoch_seconds() as i64;
    let info = {
        let conn = state.db.lock();
        let (kegiatan_id, berlaku_sampai_epoch): (i64, i64) = conn
            .query_row(
                "SELECT kegiatan_id, berlaku_sampai_epoch FROM absen_links WHERE token = ?1",
                params![token],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| {
                err_response(StatusCode::NOT_FOUND, "Absen link not found.", vec![])
            })?;
        let (nama, tanggal, jam_mulai, jam_selesai, status): (String, String, String, String, String) =
            conn.query_row(
                "SELECT nama, tanggal, jam_mulai, jam_selesai, status FROM kegiatan WHERE id = ?1",
                params![kegiatan_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .map_err(db_err)?;
        let (buka, _selesai) =
            kegiatan_window(&tanggal, &jam_mulai, &jam_selesai).unwrap_or((0, 0));
        AbsenLinkInfo {
            token,
            kegiatan_id,
            kegiatan_nama: nama,
            tanggal,
            jam_mulai,
            jam_selesai,
            terbuka: status != "batal" && now >= buka && now <= berlaku_sampai_epoch,
            dibuka_pada_epoch: buka,
            berlaku_sampai_epoch,
            sekarang_epoch: now,
        }
    };
    Ok(Json(info))
}

#[derive(Debug, Deserialize, Default)]
pub struct SelfAbsenInput {
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub status: String,
}

async fn submit_absen(
    State(state): State<AppState>,
    Path(token): Path<String>,
    Json(input): Json<SelfAbsenInput>,
) -> ApiResult<(StatusCode, Json<AbsenOut>)> {
    let nama = clean(&input.nama, 120);
    let status = if input.status.trim().is_empty() {
        "hadir".to_string()
    } else {
        input.status.trim().to_lowercase()
    };
    let mut invalid = Vec::new();
    if !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if !ABSEN_STATUSES.contains(&status.as_str()) {
        invalid.push("status".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid absen fields. Nama 2-120 chars; status must be hadir, izin, sakit, or alpa.",
            invalid,
        ));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let (kegiatan_id, berlaku_sampai_epoch): (i64, i64) = conn
            .query_row(
                "SELECT kegiatan_id, berlaku_sampai_epoch FROM absen_links WHERE token = ?1",
                params![token],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| {
                err_response(StatusCode::NOT_FOUND, "Absen link not found.", vec![])
            })?;
        let (tanggal, jam_mulai, jam_selesai, kstatus): (String, String, String, String) = conn
            .query_row(
                "SELECT tanggal, jam_mulai, jam_selesai, status FROM kegiatan WHERE id = ?1",
                params![kegiatan_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .map_err(db_err)?;
        if kstatus == "batal" {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Kegiatan is cancelled; absen is closed.",
                vec![],
            ));
        }
        let (buka, _selesai) =
            kegiatan_window(&tanggal, &jam_mulai, &jam_selesai).unwrap_or((0, 0));
        if now < buka {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Absen belum dibuka.",
                vec![],
            ));
        }
        if now > berlaku_sampai_epoch {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Absen sudah ditutup.",
                vec![],
            ));
        }
        let already: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM absensi WHERE kegiatan_id = ?1 AND nama = ?2",
                params![kegiatan_id, nama],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        if already > 0 {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Nama sudah tercatat untuk kegiatan ini. Hubungi sekum untuk mengubah.",
                vec!["nama".to_string()],
            ));
        }
        conn.execute(
            "INSERT INTO absensi (kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?5)",
            params![kegiatan_id, nama, status, wib_hhmm(now), now],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kegiatan_id, nama, status, waktu, dicatat_oleh, created_at, updated_at FROM absensi WHERE kegiatan_id = ?1 AND nama = ?2",
            params![kegiatan_id, nama],
            absen_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(
        None,
        "absen.self_service",
        "absensi",
        item.id,
        &format!("{}={} via token", nama, status),
    );
    Ok((StatusCode::CREATED, Json(item)))
}

// ---------------------------------------------------------------------------
// Inventaris
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct InventarisOut {
    pub id: i64,
    pub kode: String,
    pub nama: String,
    pub kategori: String,
    pub jumlah: i64,
    pub dipinjam: i64,
    pub tersedia: i64,
    pub kondisi: String,
    pub lokasi: String,
    pub tanggal_perolehan: String,
    pub sumber_dana: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn inventaris_from_row(row: &Row) -> rusqlite::Result<InventarisOut> {
    let jumlah: i64 = row.get("jumlah")?;
    let dipinjam: i64 = row.get("dipinjam")?;
    Ok(InventarisOut {
        id: row.get("id")?,
        kode: row.get("kode")?,
        nama: row.get("nama")?,
        kategori: row.get("kategori")?,
        jumlah,
        dipinjam,
        tersedia: jumlah - dipinjam,
        kondisi: row.get("kondisi")?,
        lokasi: row.get("lokasi")?,
        tanggal_perolehan: row.get("tanggal_perolehan")?,
        sumber_dana: row.get("sumber_dana")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

const KONDISI_BARANG: [&str; 3] = ["baik", "rusak", "hilang"];

#[derive(Debug, Deserialize, Default)]
pub struct InventarisInput {
    #[serde(default)]
    pub kode: String,
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub kategori: String,
    pub jumlah: Option<i64>,
    #[serde(default)]
    pub kondisi: String,
    #[serde(default)]
    pub lokasi: String,
    #[serde(default)]
    pub tanggal_perolehan: String,
    #[serde(default)]
    pub sumber_dana: String,
}

async fn create_inventaris(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<InventarisInput>,
) -> ApiResult<(StatusCode, Json<InventarisOut>)> {
    require_roles(&auth, &write_roles())?;
    let kode = clean(&input.kode, 60);
    let nama = clean(&input.nama, 200);
    let jumlah = input.jumlah.unwrap_or(0);
    let kondisi = input.kondisi.trim().to_lowercase();
    let mut invalid = Vec::new();
    if !(2..=60).contains(&kode.chars().count()) {
        invalid.push("kode".to_string());
    }
    if !(2..=200).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if jumlah < 0 {
        invalid.push("jumlah".to_string());
    }
    if !kondisi.is_empty() && !KONDISI_BARANG.contains(&kondisi.as_str()) {
        invalid.push("kondisi".to_string());
    }
    if !input.tanggal_perolehan.is_empty() && !valid_date(&input.tanggal_perolehan) {
        invalid.push("tanggal_perolehan".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid inventaris fields.", invalid));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO inventaris (kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, ?6, ?7, ?8, ?9, ?9)",
            params![kode, nama, clean(&input.kategori, 60), jumlah, if kondisi.is_empty() { "baik".to_string() } else { kondisi }, clean(&input.lokasi, 200), input.tanggal_perolehan.trim(), clean(&input.sumber_dana, 120), now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO inventaris_riwayat (inventaris_id, jenis, jumlah, keterangan, dibuat_oleh, created_at) VALUES (?1, 'tambah', ?2, 'Barang baru', ?3, ?4)",
            params![id, jumlah, auth.id, now],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE id = ?1",
            params![id],
            inventaris_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "inventaris.create", "inventaris", item.id, &format!("{} ({})", item.nama, item.kode));
    Ok((StatusCode::CREATED, Json(item)))
}

#[derive(Debug, Deserialize, Default)]
pub struct InventarisFilter {
    #[serde(default)]
    pub kategori: String,
    #[serde(default)]
    pub kondisi: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_inventaris(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<InventarisFilter>,
) -> ApiResult<Json<Vec<InventarisOut>>> {
    let q = filter.q.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE (?1 = '' OR kategori = ?1) AND (?2 = '' OR kondisi = ?2) AND (?3 = '' OR lower(kode) LIKE '%' || ?3 || '%' OR lower(nama) LIKE '%' || ?3 || '%') ORDER BY nama LIMIT ?4 OFFSET ?5",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![filter.kategori.trim(), filter.kondisi.trim(), q, filter.page.limit(), filter.page.offset()], inventaris_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_inventaris(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<InventarisOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE id = ?1",
            params![id],
            inventaris_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_inventaris(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<InventarisInput>,
) -> ApiResult<Json<InventarisOut>> {
    require_roles(&auth, &write_roles())?;
    let kondisi = input.kondisi.trim().to_lowercase();
    if !kondisi.is_empty() && !KONDISI_BARANG.contains(&kondisi.as_str()) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid kondisi.", vec!["kondisi".to_string()]));
    }
    if let Some(jumlah) = input.jumlah
        && jumlah < 0
    {
        return Err(err_response(StatusCode::BAD_REQUEST, "Jumlah cannot be negative.", vec!["jumlah".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        if let Some(jumlah) = input.jumlah {
            let dipinjam: i64 = conn
                .query_row("SELECT dipinjam FROM inventaris WHERE id = ?1", params![id], |r| r.get(0))
                .map_err(db_err)?;
            if jumlah < dipinjam {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "Jumlah cannot be less than the number currently borrowed.",
                    vec!["jumlah".to_string()],
                ));
            }
            conn.execute("UPDATE inventaris SET jumlah = ?1 WHERE id = ?2", params![jumlah, id]).map_err(db_err)?;
        }
        if !input.nama.trim().is_empty() {
            conn.execute("UPDATE inventaris SET nama = ?1 WHERE id = ?2", params![clean(&input.nama, 200), id]).map_err(db_err)?;
        }
        if !input.kategori.trim().is_empty() {
            conn.execute("UPDATE inventaris SET kategori = ?1 WHERE id = ?2", params![clean(&input.kategori, 60), id]).map_err(db_err)?;
        }
        if !kondisi.is_empty() {
            conn.execute("UPDATE inventaris SET kondisi = ?1 WHERE id = ?2", params![kondisi, id]).map_err(db_err)?;
            conn.execute(
                "INSERT INTO inventaris_riwayat (inventaris_id, jenis, jumlah, keterangan, dibuat_oleh, created_at) VALUES (?1, 'ubah_kondisi', 0, ?2, ?3, ?4)",
                params![id, format!("Kondisi diubah menjadi {kondisi}"), auth.id, epoch_seconds() as i64],
            )
            .map_err(db_err)?;
        }
        if !input.lokasi.trim().is_empty() {
            conn.execute("UPDATE inventaris SET lokasi = ?1 WHERE id = ?2", params![clean(&input.lokasi, 200), id]).map_err(db_err)?;
        }
        conn.execute("UPDATE inventaris SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE id = ?1",
            params![id],
            inventaris_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "inventaris.patch", "inventaris", id, &item.nama);
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct PinjamInput {
    pub jumlah: i64,
    #[serde(default)]
    pub keterangan: String,
}

async fn peminjaman(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PinjamInput>,
) -> ApiResult<Json<InventarisOut>> {
    require_roles(&auth, &write_roles())?;
    if input.jumlah <= 0 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Jumlah must be positive.", vec!["jumlah".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        let (jumlah, dipinjam): (i64, i64) = conn
            .query_row("SELECT jumlah, dipinjam FROM inventaris WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(db_err)?;
        if jumlah - dipinjam < input.jumlah {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Not enough items available to borrow.",
                vec!["jumlah".to_string()],
            ));
        }
        conn.execute("UPDATE inventaris SET dipinjam = dipinjam + ?1, updated_at = ?2 WHERE id = ?3", params![input.jumlah, epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.execute(
            "INSERT INTO inventaris_riwayat (inventaris_id, jenis, jumlah, keterangan, dibuat_oleh, created_at) VALUES (?1, 'pinjam', ?2, ?3, ?4, ?5)",
            params![id, input.jumlah, clean(&input.keterangan, 300), auth.id, epoch_seconds() as i64],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE id = ?1",
            params![id],
            inventaris_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "inventaris.pinjam", "inventaris", id, &format!("{} unit", input.jumlah));
    Ok(Json(item))
}

async fn pengembalian(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PinjamInput>,
) -> ApiResult<Json<InventarisOut>> {
    require_roles(&auth, &write_roles())?;
    if input.jumlah <= 0 {
        return Err(err_response(StatusCode::BAD_REQUEST, "Jumlah must be positive.", vec!["jumlah".to_string()]));
    }
    let item = {
        let conn = state.db.lock();
        let dipinjam: i64 = conn
            .query_row("SELECT dipinjam FROM inventaris WHERE id = ?1", params![id], |r| r.get(0))
            .map_err(db_err)?;
        if dipinjam < input.jumlah {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Returned amount exceeds the borrowed amount.",
                vec!["jumlah".to_string()],
            ));
        }
        conn.execute("UPDATE inventaris SET dipinjam = dipinjam - ?1, updated_at = ?2 WHERE id = ?3", params![input.jumlah, epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.execute(
            "INSERT INTO inventaris_riwayat (inventaris_id, jenis, jumlah, keterangan, dibuat_oleh, created_at) VALUES (?1, 'kembali', ?2, ?3, ?4, ?5)",
            params![id, input.jumlah, clean(&input.keterangan, 300), auth.id, epoch_seconds() as i64],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kode, nama, kategori, jumlah, dipinjam, kondisi, lokasi, tanggal_perolehan, sumber_dana, created_at, updated_at FROM inventaris WHERE id = ?1",
            params![id],
            inventaris_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "inventaris.kembali", "inventaris", id, &format!("{} unit", input.jumlah));
    Ok(Json(item))
}

#[derive(Debug, Serialize)]
pub struct RiwayatOut {
    pub id: i64,
    pub inventaris_id: i64,
    pub jenis: String,
    pub jumlah: i64,
    pub keterangan: String,
    pub dibuat_oleh: i64,
    pub created_at: i64,
}

async fn riwayat_inventaris(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Vec<RiwayatOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, inventaris_id, jenis, jumlah, keterangan, dibuat_oleh, created_at FROM inventaris_riwayat WHERE inventaris_id = ?1 ORDER BY id DESC LIMIT 100")
        .map_err(db_err)?;
    let rows = stmt
        .query_map(params![id], |row| {
            Ok(RiwayatOut {
                id: row.get("id")?,
                inventaris_id: row.get("inventaris_id")?,
                jenis: row.get("jenis")?,
                jumlah: row.get("jumlah")?,
                keterangan: row.get("keterangan")?,
                dibuat_oleh: row.get("dibuat_oleh")?,
                created_at: row.get("created_at")?,
            })
        })
        .map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

// ---------------------------------------------------------------------------
// Pedoman
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct PedomanOut {
    pub id: i64,
    pub judul: String,
    pub kategori: String,
    pub versi: i64,
    pub file_id: Option<i64>,
    pub berlaku: bool,
    pub status: String,
    pub tanggal_berlaku: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn pedoman_from_row(row: &Row) -> rusqlite::Result<PedomanOut> {
    Ok(PedomanOut {
        id: row.get("id")?,
        judul: row.get("judul")?,
        kategori: row.get("kategori")?,
        versi: row.get("versi")?,
        file_id: row.get("file_id")?,
        berlaku: row.get::<_, i64>("berlaku")? == 1,
        status: row.get("status")?,
        tanggal_berlaku: row.get("tanggal_berlaku")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct PedomanInput {
    #[serde(default)]
    pub judul: String,
    #[serde(default)]
    pub kategori: String,
    pub file_id: Option<i64>,
    #[serde(default)]
    pub tanggal_berlaku: String,
}

async fn create_pedoman(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<PedomanInput>,
) -> ApiResult<(StatusCode, Json<PedomanOut>)> {
    require_roles(&auth, &write_roles())?;
    let judul = clean(&input.judul, 300);
    let mut invalid = Vec::new();
    if !(2..=300).contains(&judul.chars().count()) {
        invalid.push("judul".to_string());
    }
    if !input.tanggal_berlaku.is_empty() && !valid_date(&input.tanggal_berlaku) {
        invalid.push("tanggal_berlaku".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid pedoman fields.", invalid));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(fid) = input.file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "file_id does not exist.", vec!["file_id".to_string()]))?;
        }
        conn.execute(
            "INSERT INTO pedoman (judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at) VALUES (?1, ?2, 1, ?3, 1, 'berlaku', ?4, ?5, ?5)",
            params![judul, clean(&input.kategori, 60), input.file_id, input.tanggal_berlaku.trim(), now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at FROM pedoman WHERE id = ?1",
            params![id],
            pedoman_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pedoman.create", "pedoman", item.id, &item.judul);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn list_pedoman(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<PedomanOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at FROM pedoman ORDER BY judul, versi DESC LIMIT ?1 OFFSET ?2")
        .map_err(db_err)?;
    let rows = stmt.query_map(params![page.limit(), page.offset()], pedoman_from_row).map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

async fn get_pedoman(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<PedomanOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at FROM pedoman WHERE id = ?1",
            params![id],
            pedoman_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_pedoman(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PedomanInput>,
) -> ApiResult<Json<PedomanOut>> {
    require_roles(&auth, &write_roles())?;
    let item = {
        let conn = state.db.lock();
        if !input.judul.trim().is_empty() {
            conn.execute("UPDATE pedoman SET judul = ?1 WHERE id = ?2", params![clean(&input.judul, 300), id]).map_err(db_err)?;
        }
        if !input.kategori.trim().is_empty() {
            conn.execute("UPDATE pedoman SET kategori = ?1 WHERE id = ?2", params![clean(&input.kategori, 60), id]).map_err(db_err)?;
        }
        if let Some(fid) = input.file_id {
            conn.execute("UPDATE pedoman SET file_id = ?1 WHERE id = ?2", params![fid, id]).map_err(db_err)?;
        }
        if !input.tanggal_berlaku.is_empty() {
            if !valid_date(&input.tanggal_berlaku) {
                return Err(err_response(StatusCode::BAD_REQUEST, "Invalid tanggal_berlaku.", vec!["tanggal_berlaku".to_string()]));
            }
            conn.execute("UPDATE pedoman SET tanggal_berlaku = ?1 WHERE id = ?2", params![input.tanggal_berlaku.trim(), id]).map_err(db_err)?;
        }
        conn.execute("UPDATE pedoman SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at FROM pedoman WHERE id = ?1",
            params![id],
            pedoman_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pedoman.patch", "pedoman", id, &item.judul);
    Ok(Json(item))
}

/// Add a new version of a pedoman: the old version is archived, the new
/// one becomes the one in force.
async fn pedoman_versi_baru(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PedomanInput>,
) -> ApiResult<(StatusCode, Json<PedomanOut>)> {
    require_roles(&auth, &write_roles())?;
    if !input.tanggal_berlaku.is_empty() && !valid_date(&input.tanggal_berlaku) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid tanggal_berlaku.", vec!["tanggal_berlaku".to_string()]));
    }
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let (judul, kategori, versi): (String, String, i64) = conn
            .query_row(
                "SELECT judul, kategori, versi FROM pedoman WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(db_err)?;
        let judul = if input.judul.trim().is_empty() { judul } else { clean(&input.judul, 300) };
        let kategori = if input.kategori.trim().is_empty() { kategori } else { clean(&input.kategori, 60) };
        if let Some(fid) = input.file_id {
            conn.query_row("SELECT id FROM files WHERE id = ?1", params![fid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "file_id does not exist.", vec!["file_id".to_string()]))?;
        }
        conn.execute(
            "UPDATE pedoman SET berlaku = 0, status = 'arsip' WHERE judul = ?1 AND kategori = ?2 AND berlaku = 1",
            params![judul, kategori],
        )
        .map_err(db_err)?;
        conn.execute(
            "INSERT INTO pedoman (judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, 'berlaku', ?5, ?6, ?6)",
            params![judul, kategori, versi + 1, input.file_id, input.tanggal_berlaku.trim(), now],
        )
        .map_err(db_err)?;
        let nid = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, judul, kategori, versi, file_id, berlaku, status, tanggal_berlaku, created_at, updated_at FROM pedoman WHERE id = ?1",
            params![nid],
            pedoman_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pedoman.versi_baru", "pedoman", item.id, &format!("{} v{}", item.judul, item.versi));
    Ok((StatusCode::CREATED, Json(item)))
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

    async fn login_admin(app: &axum::Router) -> String {
        let req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}"#))
            .unwrap();
        let (_, body) = read_json(app.clone().oneshot(req).await.unwrap()).await;
        body["token"].as_str().unwrap().to_string()
    }

    #[tokio::test]
    async fn surat_masuk_gets_auto_number_and_disposisi() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let (st, created) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/surat-masuk", &token, r#"{"tanggal_terima":"2026-12-03","pengirim":"Fakultas Seni","perihal":"Undangan pameran"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(created["nomor"], "AG-2026-0001");
        let id = created["id"].as_i64().unwrap();
        let (st_d, disp) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/surat-masuk/{id}/disposisi"), &token, r#"{"tujuan":"ketua","instruksi":"Mohon ditindaklanjuti"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_d, StatusCode::CREATED);
        assert_eq!(disp["tujuan"], "ketua");
    }

    #[tokio::test]
    async fn template_renders_variables_into_draft_letter() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let (st, template) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/template-surat", &token, r#"{"nama":"Undangan","jenis":"undangan","isi":"Kepada {{nama}}, kami mengundang Anda pada {{tanggal}}."}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        assert_eq!(template["variabel"], serde_json::json!(["nama", "tanggal"]));
        let tid = template["id"].as_i64().unwrap();
        let (st_s, surat) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/template-surat/{tid}/buat-surat"), &token, r#"{"tanggal":"2026-12-10","tujuan":"Tamu","perihal":"Undangan","variabel":{"nama":"Sora","tanggal":"10 Desember 2026"}}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_s, StatusCode::CREATED);
        assert!(surat["isi"].as_str().unwrap().contains("Sora"));
        assert!(!surat["isi"].as_str().unwrap().contains("{{"));
        assert_eq!(surat["status"], "draf");
    }

    #[tokio::test]
    async fn absen_upsert_and_rekap() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let (_, keg) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kegiatan", &token, r#"{"nama":"Rapat Pleno","tanggal":"2026-12-05"}"#))
                .await.unwrap(),
        )
        .await;
        let kid = keg["id"].as_i64().unwrap();
        for (nama, status) in [("Ayu", "hadir"), ("Bima", "izin"), ("Citra", "hadir")] {
            let (st, _) = read_json(
                app.clone()
                    .oneshot(authed("POST", &format!("/api/admin/kegiatan/{kid}/absen"), &token, &format!(r#"{{"nama":"{nama}","status":"{status}"}}"#)))
                    .await.unwrap(),
            )
            .await;
            assert_eq!(st, StatusCode::CREATED);
        }
        let (st_r, rekap) = read_json(app.clone().oneshot(authed("GET", &format!("/api/admin/kegiatan/{kid}/absen/rekap"), &token, "")).await.unwrap()).await;
        assert_eq!(st_r, StatusCode::OK);
        assert_eq!(rekap["total"], 3);
        assert_eq!(rekap["hadir"], 2);
        assert_eq!(rekap["izin"], 1);
    }

    #[tokio::test]
    async fn absen_qr_self_service_flow() {
        use chrono::{Duration, Utc};
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let today = (Utc::now() + Duration::hours(7)).format("%Y-%m-%d").to_string();
        let (_, keg) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/kegiatan",
                    &token,
                    &format!(r#"{{"nama":"Rapat QR","tanggal":"{today}","jam_mulai":"00:00","jam_selesai":"23:59"}}"#),
                ))
                .await.unwrap(),
        )
        .await;
        let kid = keg["id"].as_i64().unwrap();
        let (st_q, qr) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/kegiatan/{kid}/absen/qr"), &token, r#"{}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_q, StatusCode::CREATED);
        let link_token = qr["token"].as_str().unwrap().to_string();
        assert!(link_token.starts_with("abs_"));
        assert!(qr["absen_url"].as_str().unwrap().contains(&format!("/api/absen/{link_token}")));
        assert!(qr["qr_svg"].as_str().unwrap().contains("<svg"));
        // Public link info works without a token.
        let info_req = Request::get(format!("/api/absen/{link_token}"))
            .body(Body::empty())
            .unwrap();
        let (st_i, info) = read_json(app.clone().oneshot(info_req).await.unwrap()).await;
        assert_eq!(st_i, StatusCode::OK);
        assert_eq!(info["terbuka"], true);
        // Self-service submit appears in the admin rekap.
        let submit_req = Request::post(format!("/api/absen/{link_token}"))
            .header("content-type", "application/json")
            .body(Body::from(r#"{"nama":"Dewi"}"#))
            .unwrap();
        let (st_s, submitted) = read_json(app.clone().oneshot(submit_req).await.unwrap()).await;
        assert_eq!(st_s, StatusCode::CREATED);
        assert_eq!(submitted["nama"], "Dewi");
        assert_eq!(submitted["status"], "hadir");
        assert_eq!(submitted["dicatat_oleh"], 0);
        // Duplicate name via the public link is rejected.
        let dup_req = Request::post(format!("/api/absen/{link_token}"))
            .header("content-type", "application/json")
            .body(Body::from(r#"{"nama":"Dewi"}"#))
            .unwrap();
        let (st_d, _) = read_json(app.clone().oneshot(dup_req).await.unwrap()).await;
        assert_eq!(st_d, StatusCode::CONFLICT);
        let (st_r, rekap) = read_json(app.clone().oneshot(authed("GET", &format!("/api/admin/kegiatan/{kid}/absen/rekap"), &token, "")).await.unwrap()).await;
        assert_eq!(st_r, StatusCode::OK);
        assert_eq!(rekap["total"], 1);
        assert_eq!(rekap["hadir"], 1);
        // QR image endpoint returns real SVG.
        let svg_res = app
            .clone()
            .oneshot(authed("GET", &format!("/api/admin/kegiatan/{kid}/absen/qr.svg"), &token, ""))
            .await
            .unwrap();
        assert_eq!(svg_res.status(), StatusCode::OK);
        assert_eq!(
            svg_res.headers().get("content-type").unwrap().to_str().unwrap(),
            "image/svg+xml"
        );
        let svg_bytes = to_bytes(svg_res.into_body(), 1024 * 1024).await.unwrap();
        assert!(svg_bytes.starts_with(b"<?xml"));
        assert!(std::str::from_utf8(&svg_bytes).unwrap().contains("<svg"));
    }

    #[tokio::test]
    async fn absen_qr_closed_window_rejects_submission() {
        use chrono::{Duration, Utc};
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let yesterday = (Utc::now() + Duration::hours(7) - Duration::days(1))
            .format("%Y-%m-%d")
            .to_string();
        let (_, keg) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/kegiatan",
                    &token,
                    &format!(r#"{{"nama":"Rapat Kemarin","tanggal":"{yesterday}","jam_mulai":"09:00","jam_selesai":"10:00"}}"#),
                ))
                .await.unwrap(),
        )
        .await;
        let kid = keg["id"].as_i64().unwrap();
        let (st_q, qr) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/admin/kegiatan/{kid}/absen/qr"), &token, r#"{}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_q, StatusCode::CREATED);
        let link_token = qr["token"].as_str().unwrap().to_string();
        let info_req = Request::get(format!("/api/absen/{link_token}"))
            .body(Body::empty())
            .unwrap();
        let (st_i, info) = read_json(app.clone().oneshot(info_req).await.unwrap()).await;
        assert_eq!(st_i, StatusCode::OK);
        assert_eq!(info["terbuka"], false);
        let submit_req = Request::post(format!("/api/absen/{link_token}"))
            .header("content-type", "application/json")
            .body(Body::from(r#"{"nama":"Eko"}"#))
            .unwrap();
        let (st_s, _) = read_json(app.clone().oneshot(submit_req).await.unwrap()).await;
        assert_eq!(st_s, StatusCode::CONFLICT);
        // Unknown token is 404.
        let bad_req = Request::post("/api/absen/abs_doesnotexist")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"nama":"Eko"}"#))
            .unwrap();
        let (st_404, _) = read_json(app.oneshot(bad_req).await.unwrap()).await;
        assert_eq!(st_404, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn flattened_pagination_and_id_queries_accept_numeric_query_strings() {
        let state = AppState::new(crate::data::build_catalog());
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;

        let endpoints = [
            "/api/admin/proker?limit=100&offset=0",
            "/api/admin/kegiatan?limit=100&proker_id=1&status=rencana",
            "/api/admin/surat-masuk?limit=100&status=baru",
            "/api/admin/surat-keluar?limit=100",
            "/api/admin/template-surat?limit=100",
            "/api/admin/inventaris?limit=100",
            "/api/admin/pedoman?limit=100",
            "/api/admin/kas?limit=100&proker_id=1",
            "/api/admin/arsip?limit=100&proker_id=1",
            "/api/admin/spj?limit=100&proker_id=1",
            "/api/admin/pengurus?limit=100&divisi_id=1&jabatan_id=1",
            "/api/admin/artikel?limit=100&published=true",
            "/api/admin/pendaftar?limit=100",
        ];

        for path in endpoints {
            let (st, body) = read_json(
                app.clone()
                    .oneshot(authed("GET", path, &token, ""))
                    .await
                    .unwrap(),
            )
            .await;
            assert_eq!(st, StatusCode::OK, "expected 200 OK for {path}, got {st}: {body}");
        }
    }
}
