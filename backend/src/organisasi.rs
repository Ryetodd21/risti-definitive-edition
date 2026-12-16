//! Organisasi & CMS Artikel (migrasi dari Risti-website):
//! - Profil organisasi (singleton) + jadwal buka/tutup pendaftaran
//! - Master jabatan & master divisi/bidang (slug unik + proteksi hapus)
//! - Manajemen pengurus + self-service `/api/admin/pengurus/me` + struktur publik
//! - Artikel CMS + media publik aman (`/api/media/{id}`) + ringkasan organisasi

use std::collections::HashMap;

use axum::body::{Body, Bytes};
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::Response;
use axum::routing::{get, patch};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::auth::{AuthUser, ROLE_ADMIN, ROLE_ANGGOTA, ROLE_PENDAFTAR, ROLE_SEKUM, ROLES, hash_password, require_roles};
use crate::common::{
    ApiResult, Pagination, clean, db_err, deserialize_nullable, epoch_seconds, err_response,
    is_valid_email, slugify, today_wita, valid_date,
};
use crate::routes::AppState;

const KATEGORI_DIVISI: [&str; 2] = ["bidang", "divisi"];

pub fn public_organisasi_router() -> Router<AppState> {
    Router::new()
        .route("/api/media/{id}", get(get_public_media))
        .route("/api/organisasi/profil", get(public_get_profil))
        .route("/api/organisasi/divisi", get(public_list_divisi))
        .route("/api/organisasi/divisi/{slug}", get(public_get_divisi_detail))
        .route("/api/organisasi/struktur", get(public_struktur_all))
        .route("/api/organisasi/struktur/{slug}", get(public_struktur_by_slug))
        .route("/api/artikel", get(public_list_artikel))
        .route("/api/artikel/{slug}", get(public_get_artikel))
}

pub fn admin_organisasi_router() -> Router<AppState> {
    Router::new()
        .route(
            "/api/admin/organisasi/profil",
            get(admin_get_profil).patch(admin_patch_profil),
        )
        .route("/api/admin/organisasi/ringkasan", get(admin_ringkasan))
        .route("/api/admin/jabatan", get(list_jabatan).post(create_jabatan))
        .route(
            "/api/admin/jabatan/{id}",
            patch(patch_jabatan).delete(delete_jabatan),
        )
        .route("/api/admin/divisi", get(admin_list_divisi).post(create_divisi))
        .route(
            "/api/admin/divisi/{id}",
            patch(patch_divisi).delete(delete_divisi),
        )
        .route("/api/admin/pengurus", get(list_pengurus).post(create_pengurus))
        .route("/api/admin/pengurus/me", get(get_pengurus_me).patch(patch_pengurus_me))
        .route(
            "/api/admin/pengurus/{id}",
            get(get_pengurus).patch(patch_pengurus).delete(delete_pengurus),
        )
        .route("/api/admin/pengurus/{id}/promote", patch(promote_pengurus))
        .route("/api/admin/artikel", get(admin_list_artikel).post(create_artikel))
        .route(
            "/api/admin/artikel/{id}",
            get(admin_get_artikel).patch(patch_artikel).delete(delete_artikel),
        )
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

pub fn media_url(file_id: Option<i64>) -> Option<String> {
    file_id.map(|id| format!("/api/media/{id}"))
}

pub fn is_pendaftaran_buka(dibuka: &str, ditutup: &str) -> bool {
    if dibuka.is_empty() || ditutup.is_empty() {
        return false;
    }
    let today = today_wita();
    today.as_str() >= dibuka && today.as_str() <= ditutup
}

pub fn ensure_publik_file(conn: &Connection, file_id: i64, field: &str) -> ApiResult<()> {
    let vis: Option<String> = conn
        .query_row(
            "SELECT visibility FROM files WHERE id = ?1",
            params![file_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_err)?;
    match vis.as_deref() {
        Some("publik") => Ok(()),
        _ => Err(err_response(
            StatusCode::BAD_REQUEST,
            format!("{field} harus merujuk file yang diunggah dengan visibility 'publik'."),
            vec![field.to_string()],
        )),
    }
}

fn parse_json_list(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn clean_list(items: Vec<String>) -> Vec<String> {
    items
        .into_iter()
        .map(|s| clean(&s, 500))
        .filter(|s| !s.is_empty())
        .take(50)
        .collect()
}

// ---------------------------------------------------------------------------
// Public media (/api/media/{id})
// ---------------------------------------------------------------------------

async fn get_public_media(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Response> {
    let (stored_name, visibility): (String, String) = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT stored_name, visibility FROM files WHERE id = ?1",
            params![id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Media not found.", vec![]))?
    };
    if visibility != "publik" {
        return Err(err_response(StatusCode::NOT_FOUND, "Media not found.", vec![]));
    }
    let ext = stored_name.rsplit('.').next().unwrap_or("").to_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => return Err(err_response(StatusCode::NOT_FOUND, "Media not found.", vec![])),
    };
    let path = format!("{}/{}", state.upload_dir, stored_name);
    let bytes = std::fs::read(&path)
        .map_err(|_| err_response(StatusCode::NOT_FOUND, "Stored media file is missing.", vec![]))?;
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .body(Body::from(bytes))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build response.", vec![]))
}

// ---------------------------------------------------------------------------
// Profil Organisasi
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct ProfilOrganisasiOut {
    pub nama_organisasi: String,
    pub akronim: String,
    pub logo_file_id: Option<i64>,
    pub logo_url: Option<String>,
    pub visi: String,
    pub misi: Vec<String>,
    pub sejarah: String,
    pub visi_kepengurusan: String,
    pub misi_kepengurusan: Vec<String>,
    pub periode_sekarang: String,
    pub periode_kepengurusan: String,
    pub pendaftaran_dibuka: String,
    pub pendaftaran_ditutup: String,
    pub pendaftaran_buka: bool,
    pub updated_at: i64,
}

impl Default for ProfilOrganisasiOut {
    fn default() -> Self {
        Self {
            nama_organisasi: "RisTI UNG".to_string(),
            akronim: "RisTI".to_string(),
            logo_file_id: None,
            logo_url: None,
            visi: String::new(),
            misi: Vec::new(),
            sejarah: String::new(),
            visi_kepengurusan: String::new(),
            misi_kepengurusan: Vec::new(),
            periode_sekarang: String::new(),
            periode_kepengurusan: String::new(),
            pendaftaran_dibuka: String::new(),
            pendaftaran_ditutup: String::new(),
            pendaftaran_buka: false,
            updated_at: 0,
        }
    }
}

pub fn load_profil_organisasi(conn: &Connection) -> Result<ProfilOrganisasiOut, rusqlite::Error> {
    let row = conn
        .query_row(
            "SELECT nama_organisasi, akronim, logo_file_id, visi, misi_json, sejarah, visi_kepengurusan, misi_kepengurusan_json, periode_sekarang, periode_kepengurusan, pendaftaran_dibuka, pendaftaran_ditutup, updated_at FROM profil_organisasi WHERE id = 1",
            [],
            |r| {
                let logo_file_id: Option<i64> = r.get(2)?;
                let misi_raw: String = r.get(4)?;
                let misi_kep_raw: String = r.get(7)?;
                let dibuka: String = r.get(10)?;
                let ditutup: String = r.get(11)?;
                Ok(ProfilOrganisasiOut {
                    nama_organisasi: r.get(0)?,
                    akronim: r.get(1)?,
                    logo_file_id,
                    logo_url: media_url(logo_file_id),
                    visi: r.get(3)?,
                    misi: parse_json_list(&misi_raw),
                    sejarah: r.get(5)?,
                    visi_kepengurusan: r.get(6)?,
                    misi_kepengurusan: parse_json_list(&misi_kep_raw),
                    periode_sekarang: r.get(8)?,
                    periode_kepengurusan: r.get(9)?,
                    pendaftaran_buka: is_pendaftaran_buka(&dibuka, &ditutup),
                    pendaftaran_dibuka: dibuka,
                    pendaftaran_ditutup: ditutup,
                    updated_at: r.get(12)?,
                })
            },
        )
        .optional()?;
    Ok(row.unwrap_or_default())
}

async fn public_get_profil(State(state): State<AppState>) -> ApiResult<Json<ProfilOrganisasiOut>> {
    let conn = state.db.lock();
    let profil = load_profil_organisasi(&conn).map_err(db_err)?;
    Ok(Json(profil))
}

async fn admin_get_profil(
    _auth: AuthUser,
    State(state): State<AppState>,
) -> ApiResult<Json<ProfilOrganisasiOut>> {
    let conn = state.db.lock();
    let profil = load_profil_organisasi(&conn).map_err(db_err)?;
    Ok(Json(profil))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchProfilInput {
    pub nama_organisasi: Option<String>,
    pub akronim: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub logo_file_id: Option<Option<i64>>,
    pub visi: Option<String>,
    pub misi: Option<Vec<String>>,
    pub sejarah: Option<String>,
    pub visi_kepengurusan: Option<String>,
    pub misi_kepengurusan: Option<Vec<String>>,
    pub periode_sekarang: Option<String>,
    pub periode_kepengurusan: Option<String>,
    pub pendaftaran_dibuka: Option<String>,
    pub pendaftaran_ditutup: Option<String>,
}

async fn admin_patch_profil(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<PatchProfilInput>,
) -> ApiResult<Json<ProfilOrganisasiOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let mut current = {
        let conn = state.db.lock();
        load_profil_organisasi(&conn).map_err(db_err)?
    };
    let mut invalid = Vec::new();
    if let Some(nama) = input.nama_organisasi {
        let cleaned = clean(&nama, 200);
        if !(2..=200).contains(&cleaned.chars().count()) {
            invalid.push("nama_organisasi".to_string());
        } else {
            current.nama_organisasi = cleaned;
        }
    }
    if let Some(akronim) = input.akronim {
        let cleaned = clean(&akronim, 50);
        if !(1..=50).contains(&cleaned.chars().count()) {
            invalid.push("akronim".to_string());
        } else {
            current.akronim = cleaned;
        }
    }
    if let Some(visi) = input.visi {
        current.visi = clean(&visi, 5000);
    }
    if let Some(misi) = input.misi {
        current.misi = clean_list(misi);
    }
    if let Some(sejarah) = input.sejarah {
        current.sejarah = clean(&sejarah, 10000);
    }
    if let Some(vk) = input.visi_kepengurusan {
        current.visi_kepengurusan = clean(&vk, 5000);
    }
    if let Some(mk) = input.misi_kepengurusan {
        current.misi_kepengurusan = clean_list(mk);
    }
    if let Some(ps) = input.periode_sekarang {
        current.periode_sekarang = clean(&ps, 120);
    }
    if let Some(pk) = input.periode_kepengurusan {
        current.periode_kepengurusan = clean(&pk, 5000);
    }
    if let Some(dibuka) = input.pendaftaran_dibuka {
        let t = dibuka.trim().to_string();
        if !t.is_empty() && !valid_date(&t) {
            invalid.push("pendaftaran_dibuka".to_string());
        } else {
            current.pendaftaran_dibuka = t;
        }
    }
    if let Some(ditutup) = input.pendaftaran_ditutup {
        let t = ditutup.trim().to_string();
        if !t.is_empty() && !valid_date(&t) {
            invalid.push("pendaftaran_ditutup".to_string());
        } else {
            current.pendaftaran_ditutup = t;
        }
    }
    if !current.pendaftaran_dibuka.is_empty()
        && !current.pendaftaran_ditutup.is_empty()
        && current.pendaftaran_dibuka > current.pendaftaran_ditutup
    {
        invalid.push("pendaftaran_ditutup".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Data profil organisasi tidak valid.",
            invalid,
        ));
    }

    let now = epoch_seconds() as i64;
    let misi_json = serde_json::to_string(&current.misi).unwrap_or_else(|_| "[]".to_string());
    let misi_kep_json =
        serde_json::to_string(&current.misi_kepengurusan).unwrap_or_else(|_| "[]".to_string());

    let updated = {
        let conn = state.db.lock();
        if let Some(logo_opt) = input.logo_file_id {
            if let Some(fid) = logo_opt {
                ensure_publik_file(&conn, fid, "logo_file_id")?;
            }
            current.logo_file_id = logo_opt;
        }
        conn.execute(
            "INSERT INTO profil_organisasi (id, nama_organisasi, akronim, logo_file_id, visi, misi_json, sejarah, visi_kepengurusan, misi_kepengurusan_json, periode_sekarang, periode_kepengurusan, pendaftaran_dibuka, pendaftaran_ditutup, updated_at)
             VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET
               nama_organisasi = excluded.nama_organisasi,
               akronim = excluded.akronim,
               logo_file_id = excluded.logo_file_id,
               visi = excluded.visi,
               misi_json = excluded.misi_json,
               sejarah = excluded.sejarah,
               visi_kepengurusan = excluded.visi_kepengurusan,
               misi_kepengurusan_json = excluded.misi_kepengurusan_json,
               periode_sekarang = excluded.periode_sekarang,
               periode_kepengurusan = excluded.periode_kepengurusan,
               pendaftaran_dibuka = excluded.pendaftaran_dibuka,
               pendaftaran_ditutup = excluded.pendaftaran_ditutup,
               updated_at = excluded.updated_at",
            params![
                current.nama_organisasi,
                current.akronim,
                current.logo_file_id,
                current.visi,
                misi_json,
                current.sejarah,
                current.visi_kepengurusan,
                misi_kep_json,
                current.periode_sekarang,
                current.periode_kepengurusan,
                current.pendaftaran_dibuka,
                current.pendaftaran_ditutup,
                now
            ],
        )
        .map_err(db_err)?;
        load_profil_organisasi(&conn).map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "profil_organisasi.update", "profil_organisasi", 1, &updated.nama_organisasi);
    Ok(Json(updated))
}

// ---------------------------------------------------------------------------
// Ringkasan Statistik Organisasi
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct DivisiCountOut {
    pub id: i64,
    pub nama_divisi: String,
    pub slug: String,
    pub kategori: String,
    pub pengurus_count: i64,
}

#[derive(Debug, Serialize)]
pub struct RingkasanOrganisasiOut {
    pub total_pengurus: i64,
    pub total_artikel: i64,
    pub pendaftar_diproses: i64,
    pub pendaftar_diterima: i64,
    pub pendaftar_ditolak: i64,
    pub total_pendaftar: i64,
    pub pendaftaran_buka: bool,
    pub anggota_per_divisi: Vec<DivisiCountOut>,
}

async fn admin_ringkasan(
    _auth: AuthUser,
    State(state): State<AppState>,
) -> ApiResult<Json<RingkasanOrganisasiOut>> {
    let conn = state.db.lock();
    let total_pengurus: i64 = conn
        .query_row("SELECT COUNT(*) FROM pengurus", [], |r| r.get(0))
        .map_err(db_err)?;
    let total_artikel: i64 = conn
        .query_row("SELECT COUNT(*) FROM artikel", [], |r| r.get(0))
        .map_err(db_err)?;
    let (diproses, diterima, ditolak): (i64, i64, i64) = conn
        .query_row(
            "SELECT COALESCE(SUM(CASE WHEN status = 'diproses' THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'diterima' THEN 1 ELSE 0 END), 0), COALESCE(SUM(CASE WHEN status = 'ditolak' THEN 1 ELSE 0 END), 0) FROM pendaftar",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .map_err(db_err)?;
    let profil = load_profil_organisasi(&conn).map_err(db_err)?;
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.nama_divisi, d.slug, d.kategori, COUNT(p.id) AS pengurus_count
             FROM divisi d LEFT JOIN pengurus p ON p.divisi_id = d.id
             GROUP BY d.id ORDER BY d.kategori ASC, d.nama_divisi ASC",
        )
        .map_err(db_err)?;
    let anggota_per_divisi = stmt
        .query_map([], |r| {
            Ok(DivisiCountOut {
                id: r.get(0)?,
                nama_divisi: r.get(1)?,
                slug: r.get(2)?,
                kategori: r.get(3)?,
                pengurus_count: r.get(4)?,
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;

    Ok(Json(RingkasanOrganisasiOut {
        total_pengurus,
        total_artikel,
        pendaftar_diproses: diproses,
        pendaftar_diterima: diterima,
        pendaftar_ditolak: ditolak,
        total_pendaftar: diproses + diterima + ditolak,
        pendaftaran_buka: profil.pendaftaran_buka,
        anggota_per_divisi,
    }))
}

// ---------------------------------------------------------------------------
// Jabatan CRUD
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct JabatanOut {
    pub id: i64,
    pub nama_jabatan: String,
    pub urutan: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn jabatan_from_row(row: &Row) -> rusqlite::Result<JabatanOut> {
    Ok(JabatanOut {
        id: row.get("id")?,
        nama_jabatan: row.get("nama_jabatan")?,
        urutan: row.get("urutan")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct JabatanInput {
    pub nama_jabatan: Option<String>,
    pub urutan: Option<i64>,
}

async fn list_jabatan(_auth: AuthUser, State(state): State<AppState>) -> ApiResult<Json<Vec<JabatanOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare("SELECT id, nama_jabatan, urutan, created_at, updated_at FROM jabatan ORDER BY urutan ASC, id ASC")
        .map_err(db_err)?;
    let items = stmt
        .query_map([], jabatan_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn create_jabatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<JabatanInput>,
) -> ApiResult<(StatusCode, Json<JabatanOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let nama = clean(input.nama_jabatan.as_deref().unwrap_or(""), 120);
    if !(2..=120).contains(&nama.chars().count()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Nama jabatan harus 2-120 karakter.",
            vec!["nama_jabatan".to_string()],
        ));
    }
    let urutan = input.urutan.unwrap_or(0);
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO jabatan (nama_jabatan, urutan, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)",
            params![nama, urutan, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nama_jabatan, urutan, created_at, updated_at FROM jabatan WHERE id = ?1",
            params![id],
            jabatan_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "jabatan.create", "jabatan", item.id, &item.nama_jabatan);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn patch_jabatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<JabatanInput>,
) -> ApiResult<Json<JabatanOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let existing = conn
            .query_row(
                "SELECT id, nama_jabatan, urutan, created_at, updated_at FROM jabatan WHERE id = ?1",
                params![id],
                jabatan_from_row,
            )
            .map_err(db_err)?;
        let nama = match input.nama_jabatan {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Nama jabatan harus 2-120 karakter.",
                        vec!["nama_jabatan".to_string()],
                    ));
                }
                c
            }
            None => existing.nama_jabatan,
        };
        let urutan = input.urutan.unwrap_or(existing.urutan);
        conn.execute(
            "UPDATE jabatan SET nama_jabatan = ?1, urutan = ?2, updated_at = ?3 WHERE id = ?4",
            params![nama, urutan, now, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, nama_jabatan, urutan, created_at, updated_at FROM jabatan WHERE id = ?1",
            params![id],
            jabatan_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "jabatan.patch", "jabatan", id, &item.nama_jabatan);
    Ok(Json(item))
}

async fn delete_jabatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    {
        let conn = state.db.lock();
        let used: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pengurus WHERE jabatan_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        if used > 0 {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Jabatan ini tidak dapat dihapus karena masih digunakan oleh pengurus.",
                vec![],
            ));
        }
        let changed = conn
            .execute("DELETE FROM jabatan WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "jabatan.delete", "jabatan", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Divisi & Bidang CRUD + Public Endpoints
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct DivisiOut {
    pub id: i64,
    pub nama_divisi: String,
    pub slug: String,
    pub kategori: String,
    pub deskripsi: String,
    pub logo_file_id: Option<i64>,
    pub logo_url: Option<String>,
    pub pengurus_count: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn divisi_from_row(row: &Row) -> rusqlite::Result<DivisiOut> {
    let logo_file_id: Option<i64> = row.get("logo_file_id")?;
    Ok(DivisiOut {
        id: row.get("id")?,
        nama_divisi: row.get("nama_divisi")?,
        slug: row.get("slug")?,
        kategori: row.get("kategori")?,
        deskripsi: row.get("deskripsi")?,
        logo_file_id,
        logo_url: media_url(logo_file_id),
        pengurus_count: row.get("pengurus_count")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct DivisiFilter {
    #[serde(default)]
    pub kategori: String,
}

#[derive(Debug, Deserialize, Default)]
pub struct DivisiInput {
    pub nama_divisi: Option<String>,
    pub kategori: Option<String>,
    pub deskripsi: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub logo_file_id: Option<Option<i64>>,
}

fn validate_divisi_slug(nama: &str) -> ApiResult<String> {
    let slug = slugify(nama);
    if slug.is_empty() || slug == "ksb" {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Nama divisi menghasilkan slug tidak valid atau tercadang ('ksb').",
            vec!["nama_divisi".to_string()],
        ));
    }
    Ok(slug)
}

fn query_divisi_list(conn: &Connection, kategori: &str) -> ApiResult<Vec<DivisiOut>> {
    let kat = kategori.trim().to_lowercase();
    let filter_kat = if kat == "all" { String::new() } else { kat };
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, COUNT(p.id) AS pengurus_count, d.created_at, d.updated_at
             FROM divisi d LEFT JOIN pengurus p ON p.divisi_id = d.id
             WHERE (?1 = '' OR d.kategori = ?1)
             GROUP BY d.id ORDER BY d.kategori ASC, d.nama_divisi ASC",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(params![filter_kat], divisi_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(items)
}

async fn public_list_divisi(
    State(state): State<AppState>,
    Query(filter): Query<DivisiFilter>,
) -> ApiResult<Json<Vec<DivisiOut>>> {
    let conn = state.db.lock();
    Ok(Json(query_divisi_list(&conn, &filter.kategori)?))
}

async fn admin_list_divisi(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<DivisiFilter>,
) -> ApiResult<Json<Vec<DivisiOut>>> {
    let conn = state.db.lock();
    Ok(Json(query_divisi_list(&conn, &filter.kategori)?))
}

async fn create_divisi(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<DivisiInput>,
) -> ApiResult<(StatusCode, Json<DivisiOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let nama = clean(input.nama_divisi.as_deref().unwrap_or(""), 120);
    let kat = input.kategori.as_deref().unwrap_or("").trim().to_lowercase();
    let deskripsi = clean(input.deskripsi.as_deref().unwrap_or(""), 2000);
    let mut invalid = Vec::new();
    if !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama_divisi".to_string());
    }
    if !KATEGORI_DIVISI.contains(&kat.as_str()) {
        invalid.push("kategori".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Data divisi tidak valid. Kategori harus 'bidang' atau 'divisi'.",
            invalid,
        ));
    }
    let slug = validate_divisi_slug(&nama)?;
    let logo_id = input.logo_file_id.flatten();
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(fid) = logo_id {
            ensure_publik_file(&conn, fid, "logo_file_id")?;
        }
        conn.execute(
            "INSERT INTO divisi (nama_divisi, slug, kategori, deskripsi, logo_file_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![nama, slug, kat, deskripsi, logo_id, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, 0 AS pengurus_count, d.created_at, d.updated_at FROM divisi d WHERE d.id = ?1",
            params![id],
            divisi_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "divisi.create", "divisi", item.id, &item.nama_divisi);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn patch_divisi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<DivisiInput>,
) -> ApiResult<Json<DivisiOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let existing = conn
            .query_row(
                "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, (SELECT COUNT(*) FROM pengurus p WHERE p.divisi_id = d.id) AS pengurus_count, d.created_at, d.updated_at FROM divisi d WHERE d.id = ?1",
                params![id],
                divisi_from_row,
            )
            .map_err(db_err)?;
        let (nama, slug) = match input.nama_divisi {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Nama divisi harus 2-120 karakter.",
                        vec!["nama_divisi".to_string()],
                    ));
                }
                let s = validate_divisi_slug(&c)?;
                (c, s)
            }
            None => (existing.nama_divisi, existing.slug),
        };
        let kat = match input.kategori {
            Some(k) => {
                let kl = k.trim().to_lowercase();
                if !KATEGORI_DIVISI.contains(&kl.as_str()) {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Kategori harus 'bidang' atau 'divisi'.",
                        vec!["kategori".to_string()],
                    ));
                }
                kl
            }
            None => existing.kategori,
        };
        let deskripsi = input
            .deskripsi
            .map(|d| clean(&d, 2000))
            .unwrap_or(existing.deskripsi);
        let logo_id = match input.logo_file_id {
            Some(Some(fid)) => {
                ensure_publik_file(&conn, fid, "logo_file_id")?;
                Some(fid)
            }
            Some(None) => None,
            None => existing.logo_file_id,
        };
        conn.execute(
            "UPDATE divisi SET nama_divisi = ?1, slug = ?2, kategori = ?3, deskripsi = ?4, logo_file_id = ?5, updated_at = ?6 WHERE id = ?7",
            params![nama, slug, kat, deskripsi, logo_id, now, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, (SELECT COUNT(*) FROM pengurus p WHERE p.divisi_id = d.id) AS pengurus_count, d.created_at, d.updated_at FROM divisi d WHERE d.id = ?1",
            params![id],
            divisi_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "divisi.patch", "divisi", id, &item.nama_divisi);
    Ok(Json(item))
}

async fn delete_divisi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    {
        let conn = state.db.lock();
        let used: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pengurus WHERE divisi_id = ?1",
                params![id],
                |r| r.get(0),
            )
            .map_err(db_err)?;
        if used > 0 {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Divisi/Bidang ini tidak dapat dihapus karena masih memiliki pengurus.",
                vec![],
            ));
        }
        let changed = conn
            .execute("DELETE FROM divisi WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "divisi.delete", "divisi", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Pengurus & Struktur Organisasi Publik
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PengurusPublicOut {
    pub id: i64,
    pub nama_lengkap: String,
    pub nim: String,
    pub angkatan_akademik: i64,
    pub angkatan_risti: i64,
    pub jurusan: String,
    pub fakultas: String,
    pub jabatan_id: i64,
    pub nama_jabatan: String,
    pub divisi_id: Option<i64>,
    pub nama_divisi: Option<String>,
    pub divisi_slug: Option<String>,
    pub foto_file_id: Option<i64>,
    pub foto_url: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PengurusAdminOut {
    pub id: i64,
    pub user_id: Option<i64>,
    pub email: Option<String>,
    pub role: Option<String>,
    pub nama_lengkap: String,
    pub nim: String,
    pub angkatan_akademik: i64,
    pub angkatan_risti: i64,
    pub jurusan: String,
    pub fakultas: String,
    pub jabatan_id: i64,
    pub nama_jabatan: String,
    pub divisi_id: Option<i64>,
    pub nama_divisi: Option<String>,
    pub foto_file_id: Option<i64>,
    pub foto_url: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

const PENGURUS_PUBLIC_SQL: &str = "
SELECT p.id, p.nama_lengkap, p.nim, p.angkatan_akademik, p.angkatan_risti, p.jurusan, p.fakultas,
       p.jabatan_id, j.nama_jabatan, p.divisi_id, d.nama_divisi, d.slug AS divisi_slug, p.foto_file_id
FROM pengurus p
JOIN jabatan j ON j.id = p.jabatan_id
LEFT JOIN divisi d ON d.id = p.divisi_id
";

fn pengurus_public_from_row(row: &Row) -> rusqlite::Result<PengurusPublicOut> {
    let foto_file_id: Option<i64> = row.get("foto_file_id")?;
    Ok(PengurusPublicOut {
        id: row.get("id")?,
        nama_lengkap: row.get("nama_lengkap")?,
        nim: row.get("nim")?,
        angkatan_akademik: row.get("angkatan_akademik")?,
        angkatan_risti: row.get("angkatan_risti")?,
        jurusan: row.get("jurusan")?,
        fakultas: row.get("fakultas")?,
        jabatan_id: row.get("jabatan_id")?,
        nama_jabatan: row.get("nama_jabatan")?,
        divisi_id: row.get("divisi_id")?,
        nama_divisi: row.get("nama_divisi")?,
        divisi_slug: row.get("divisi_slug")?,
        foto_file_id,
        foto_url: media_url(foto_file_id),
    })
}

const PENGURUS_ADMIN_SQL: &str = "
SELECT p.id, p.user_id, u.email, u.role, p.nama_lengkap, p.nim, p.angkatan_akademik, p.angkatan_risti,
       p.jurusan, p.fakultas, p.jabatan_id, j.nama_jabatan, p.divisi_id, d.nama_divisi,
       p.foto_file_id, p.created_at, p.updated_at
FROM pengurus p
JOIN jabatan j ON j.id = p.jabatan_id
LEFT JOIN divisi d ON d.id = p.divisi_id
LEFT JOIN users u ON u.id = p.user_id
";

fn pengurus_admin_from_row(row: &Row) -> rusqlite::Result<PengurusAdminOut> {
    let foto_file_id: Option<i64> = row.get("foto_file_id")?;
    Ok(PengurusAdminOut {
        id: row.get("id")?,
        user_id: row.get("user_id")?,
        email: row.get("email")?,
        role: row.get("role")?,
        nama_lengkap: row.get("nama_lengkap")?,
        nim: row.get("nim")?,
        angkatan_akademik: row.get("angkatan_akademik")?,
        angkatan_risti: row.get("angkatan_risti")?,
        jurusan: row.get("jurusan")?,
        fakultas: row.get("fakultas")?,
        jabatan_id: row.get("jabatan_id")?,
        nama_jabatan: row.get("nama_jabatan")?,
        divisi_id: row.get("divisi_id")?,
        nama_divisi: row.get("nama_divisi")?,
        foto_file_id,
        foto_url: media_url(foto_file_id),
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Serialize)]
pub struct DivisiDetailOut {
    #[serde(flatten)]
    pub divisi: DivisiOut,
    pub pengurus: Vec<PengurusPublicOut>,
}

#[derive(Debug, Serialize)]
pub struct DivisiStrukturOut {
    pub id: i64,
    pub nama_divisi: String,
    pub slug: String,
    pub kategori: String,
    pub deskripsi: String,
    pub logo_file_id: Option<i64>,
    pub logo_url: Option<String>,
    pub pengurus: Vec<PengurusPublicOut>,
}

#[derive(Debug, Serialize)]
pub struct StrukturOrganisasiOut {
    pub filter: String,
    pub bph: Vec<PengurusPublicOut>,
    pub bidangs: Vec<DivisiStrukturOut>,
    pub divisis: Vec<DivisiStrukturOut>,
}

fn load_pengurus_for_divisi(conn: &Connection, divisi_id: i64) -> ApiResult<Vec<PengurusPublicOut>> {
    let sql = format!("{PENGURUS_PUBLIC_SQL} WHERE p.divisi_id = ?1 ORDER BY j.urutan ASC, j.id ASC, p.id ASC");
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let rows = stmt
        .query_map(params![divisi_id], pengurus_public_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(rows)
}

async fn public_get_divisi_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<DivisiDetailOut>> {
    let conn = state.db.lock();
    let divisi = conn
        .query_row(
            "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, (SELECT COUNT(*) FROM pengurus p WHERE p.divisi_id = d.id) AS pengurus_count, d.created_at, d.updated_at FROM divisi d WHERE d.slug = ?1",
            params![slug.trim().to_lowercase()],
            divisi_from_row,
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Divisi/Bidang tidak ditemukan.", vec![]))?;
    let pengurus = load_pengurus_for_divisi(&conn, divisi.id)?;
    Ok(Json(DivisiDetailOut { divisi, pengurus }))
}

fn build_struktur(conn: &Connection, slug: Option<&str>) -> ApiResult<StrukturOrganisasiOut> {
    match slug.map(|s| s.trim().to_lowercase()) {
        None => {
            let all_sql = format!("{PENGURUS_PUBLIC_SQL} ORDER BY j.urutan ASC, j.id ASC, p.id ASC");
            let mut stmt = conn.prepare(&all_sql).map_err(db_err)?;
            let all_pengurus = stmt
                .query_map([], pengurus_public_from_row)
                .map_err(db_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_err)?;
            let mut bph = Vec::new();
            let mut by_divisi: HashMap<i64, Vec<PengurusPublicOut>> = HashMap::new();
            for p in all_pengurus {
                match p.divisi_id {
                    None => bph.push(p),
                    Some(did) => by_divisi.entry(did).or_default().push(p),
                }
            }
            let mut d_stmt = conn
                .prepare(
                    "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, 0 AS pengurus_count, d.created_at, d.updated_at
                     FROM divisi d ORDER BY d.kategori ASC, d.nama_divisi ASC",
                )
                .map_err(db_err)?;
            let all_divisi = d_stmt
                .query_map([], divisi_from_row)
                .map_err(db_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_err)?;
            let mut bidangs = Vec::new();
            let mut divisis = Vec::new();
            for d in all_divisi {
                let anggota = by_divisi.remove(&d.id).unwrap_or_default();
                let item = DivisiStrukturOut {
                    id: d.id,
                    nama_divisi: d.nama_divisi,
                    slug: d.slug,
                    kategori: d.kategori.clone(),
                    deskripsi: d.deskripsi,
                    logo_file_id: d.logo_file_id,
                    logo_url: d.logo_url,
                    pengurus: anggota,
                };
                if item.kategori == "bidang" {
                    bidangs.push(item);
                } else {
                    divisis.push(item);
                }
            }
            Ok(StrukturOrganisasiOut {
                filter: "all".to_string(),
                bph,
                bidangs,
                divisis,
            })
        }
        Some(s) if s == "ksb" => {
            let bph_sql = format!("{PENGURUS_PUBLIC_SQL} WHERE p.divisi_id IS NULL ORDER BY j.urutan ASC, j.id ASC, p.id ASC");
            let mut stmt = conn.prepare(&bph_sql).map_err(db_err)?;
            let bph = stmt
                .query_map([], pengurus_public_from_row)
                .map_err(db_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_err)?;
            Ok(StrukturOrganisasiOut {
                filter: "ksb".to_string(),
                bph,
                bidangs: Vec::new(),
                divisis: Vec::new(),
            })
        }
        Some(s) => {
            let d = conn
                .query_row(
                    "SELECT d.id, d.nama_divisi, d.slug, d.kategori, d.deskripsi, d.logo_file_id, 0 AS pengurus_count, d.created_at, d.updated_at FROM divisi d WHERE d.slug = ?1",
                    params![s],
                    divisi_from_row,
                )
                .optional()
                .map_err(db_err)?
                .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Struktur divisi/bidang tidak ditemukan.", vec![]))?;
            let anggota = load_pengurus_for_divisi(conn, d.id)?;
            let filter = d.kategori.clone();
            let item = DivisiStrukturOut {
                id: d.id,
                nama_divisi: d.nama_divisi,
                slug: d.slug,
                kategori: d.kategori,
                deskripsi: d.deskripsi,
                logo_file_id: d.logo_file_id,
                logo_url: d.logo_url,
                pengurus: anggota,
            };
            let (bidangs, divisis) = if filter == "bidang" {
                (vec![item], Vec::new())
            } else {
                (Vec::new(), vec![item])
            };
            Ok(StrukturOrganisasiOut {
                filter,
                bph: Vec::new(),
                bidangs,
                divisis,
            })
        }
    }
}

async fn public_struktur_all(State(state): State<AppState>) -> ApiResult<Json<StrukturOrganisasiOut>> {
    let conn = state.db.lock();
    Ok(Json(build_struktur(&conn, None)?))
}

async fn public_struktur_by_slug(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<StrukturOrganisasiOut>> {
    let conn = state.db.lock();
    Ok(Json(build_struktur(&conn, Some(&slug))?))
}

#[derive(Debug, Deserialize, Default)]
pub struct PengurusFilter {
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub divisi_id: Option<i64>,
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub jabatan_id: Option<i64>,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_pengurus(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<PengurusFilter>,
) -> ApiResult<Json<Vec<PengurusAdminOut>>> {
    let q = filter.q.trim().to_lowercase();
    let sql = format!(
        "{PENGURUS_ADMIN_SQL}
         WHERE (?1 IS NULL OR p.divisi_id = ?1)
           AND (?2 IS NULL OR p.jabatan_id = ?2)
           AND (?3 = '' OR lower(p.nama_lengkap) LIKE '%' || ?3 || '%' OR lower(p.nim) LIKE '%' || ?3 || '%')
         ORDER BY j.urutan ASC, j.id ASC, p.id DESC LIMIT ?4 OFFSET ?5"
    );
    let conn = state.db.lock();
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let items = stmt
        .query_map(
            params![filter.divisi_id, filter.jabatan_id, q, filter.page.limit(), filter.page.offset()],
            pengurus_admin_from_row,
        )
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct CreatePengurusInput {
    pub user_id: Option<i64>,
    pub email: Option<String>,
    pub password: Option<String>,
    pub role: Option<String>,
    #[serde(default)]
    pub nama_lengkap: String,
    #[serde(default)]
    pub nim: String,
    pub angkatan_akademik: Option<i64>,
    pub angkatan_risti: Option<i64>,
    #[serde(default)]
    pub jurusan: String,
    #[serde(default)]
    pub fakultas: String,
    pub jabatan_id: Option<i64>,
    pub divisi_id: Option<i64>,
    pub foto_file_id: Option<i64>,
}

async fn create_pengurus(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<CreatePengurusInput>,
) -> ApiResult<(StatusCode, Json<PengurusAdminOut>)> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let nama = clean(&input.nama_lengkap, 120);
    let nim = clean(&input.nim, 30);
    let jurusan = clean(&input.jurusan, 120);
    let fakultas = clean(&input.fakultas, 120);
    let mut invalid = Vec::new();
    if !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama_lengkap".to_string());
    }
    if !(3..=30).contains(&nim.chars().count()) {
        invalid.push("nim".to_string());
    }
    let ang_ak = input.angkatan_akademik.unwrap_or(0);
    if !(1990..=2100).contains(&ang_ak) {
        invalid.push("angkatan_akademik".to_string());
    }
    let ang_ri = input.angkatan_risti.unwrap_or(0);
    if !(1..=200).contains(&ang_ri) {
        invalid.push("angkatan_risti".to_string());
    }
    let Some(jabatan_id) = input.jabatan_id else {
        invalid.push("jabatan_id".to_string());
        return Err(err_response(StatusCode::BAD_REQUEST, "Data pengurus tidak valid.", invalid));
    };

    let requested_role = input
        .role
        .as_deref()
        .map(|r| r.trim().to_lowercase())
        .filter(|r| !r.is_empty());
    if let Some(ref r) = requested_role {
        if !ROLES.contains(&r.as_str()) {
            invalid.push("role".to_string());
        } else if auth.role != ROLE_ADMIN && r != ROLE_ANGGOTA {
            return Err(err_response(
                StatusCode::FORBIDDEN,
                "Hanya admin yang dapat menetapkan role selain anggota.",
                vec!["role".to_string()],
            ));
        }
    }

    let email_opt = input.email.as_deref().map(|e| e.trim().to_lowercase());
    let password_hash = if input.user_id.is_none() {
        let email_ok = email_opt.as_deref().is_some_and(is_valid_email);
        if !email_ok {
            invalid.push("email".to_string());
        }
        let pass = input.password.as_deref().unwrap_or("");
        if !(8..=72).contains(&pass.len()) {
            invalid.push("password".to_string());
        }
        if !invalid.is_empty() {
            return Err(err_response(StatusCode::BAD_REQUEST, "Data pengurus tidak valid.", invalid));
        }
        Some(hash_password(pass).map_err(|_| {
            err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to hash password.", vec![])
        })?)
    } else {
        if !invalid.is_empty() {
            return Err(err_response(StatusCode::BAD_REQUEST, "Data pengurus tidak valid.", invalid));
        }
        None
    };

    let now = epoch_seconds() as i64;
    let role_to_create = requested_role.unwrap_or_else(|| ROLE_ANGGOTA.to_string());
    let created = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let jab_exists: Option<i64> = tx
            .query_row("SELECT id FROM jabatan WHERE id = ?1", params![jabatan_id], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        if jab_exists.is_none() {
            return Err(err_response(StatusCode::BAD_REQUEST, "jabatan_id tidak ditemukan.", vec!["jabatan_id".to_string()]));
        }
        if let Some(did) = input.divisi_id {
            let div_exists: Option<i64> = tx
                .query_row("SELECT id FROM divisi WHERE id = ?1", params![did], |r| r.get(0))
                .optional()
                .map_err(db_err)?;
            if div_exists.is_none() {
                return Err(err_response(StatusCode::BAD_REQUEST, "divisi_id tidak ditemukan.", vec!["divisi_id".to_string()]));
            }
        }
        if let Some(fid) = input.foto_file_id {
            ensure_publik_file(&tx, fid, "foto_file_id")?;
        }

        let user_id = if let Some(uid) = input.user_id {
            let role_existing: Option<String> = tx
                .query_row("SELECT role FROM users WHERE id = ?1", params![uid], |r| r.get(0))
                .optional()
                .map_err(db_err)?;
            let Some(u_role) = role_existing else {
                return Err(err_response(StatusCode::BAD_REQUEST, "user_id tidak ditemukan.", vec!["user_id".to_string()]));
            };
            if u_role == ROLE_PENDAFTAR {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "Akun pendaftar tidak dapat ditautkan sebagai pengurus.",
                    vec!["user_id".to_string()],
                ));
            }
            let already: i64 = tx
                .query_row("SELECT COUNT(*) FROM pengurus WHERE user_id = ?1", params![uid], |r| r.get(0))
                .map_err(db_err)?;
            if already > 0 {
                return Err(err_response(StatusCode::CONFLICT, "User ini sudah tertaut ke pengurus lain.", vec!["user_id".to_string()]));
            }
            uid
        } else {
            let email = email_opt.unwrap_or_default();
            let hash = password_hash.unwrap_or_default();
            tx.execute(
                "INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
                params![nama, email, hash, role_to_create, now],
            )
            .map_err(db_err)?;
            tx.last_insert_rowid()
        };

        tx.execute(
            "INSERT INTO pengurus (user_id, nama_lengkap, nim, angkatan_akademik, angkatan_risti, jurusan, fakultas, jabatan_id, divisi_id, foto_file_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11)",
            params![user_id, nama, nim, ang_ak, ang_ri, jurusan, fakultas, jabatan_id, input.divisi_id, input.foto_file_id, now],
        )
        .map_err(db_err)?;
        let pid = tx.last_insert_rowid();
        tx.commit().map_err(db_err)?;
        let sql = format!("{PENGURUS_ADMIN_SQL} WHERE p.id = ?1");
        conn.query_row(&sql, params![pid], pengurus_admin_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pengurus.create", "pengurus", created.id, &created.nama_lengkap);
    Ok((StatusCode::CREATED, Json(created)))
}

async fn get_pengurus(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<PengurusAdminOut>> {
    let conn = state.db.lock();
    let sql = format!("{PENGURUS_ADMIN_SQL} WHERE p.id = ?1");
    let item = conn
        .query_row(&sql, params![id], pengurus_admin_from_row)
        .map_err(db_err)?;
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchPengurusInput {
    pub nama_lengkap: Option<String>,
    pub nim: Option<String>,
    pub angkatan_akademik: Option<i64>,
    pub angkatan_risti: Option<i64>,
    pub jurusan: Option<String>,
    pub fakultas: Option<String>,
    pub jabatan_id: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub divisi_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub foto_file_id: Option<Option<i64>>,
    pub role: Option<String>,
}

async fn patch_pengurus(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PatchPengurusInput>,
) -> ApiResult<Json<PengurusAdminOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    if let Some(ref r) = input.role {
        if auth.role != ROLE_ADMIN {
            return Err(err_response(
                StatusCode::FORBIDDEN,
                "Hanya admin yang dapat mengubah role pengurus.",
                vec!["role".to_string()],
            ));
        }
        let rl = r.trim().to_lowercase();
        if !ROLES.contains(&rl.as_str()) {
            return Err(err_response(StatusCode::BAD_REQUEST, "Role tidak valid.", vec!["role".to_string()]));
        }
    }
    let now = epoch_seconds() as i64;
    let updated = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let sql_get = format!("{PENGURUS_ADMIN_SQL} WHERE p.id = ?1");
        let existing = tx
            .query_row(&sql_get, params![id], pengurus_admin_from_row)
            .map_err(db_err)?;

        let mut invalid = Vec::new();
        let nama = match input.nama_lengkap {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    invalid.push("nama_lengkap".to_string());
                }
                c
            }
            None => existing.nama_lengkap.clone(),
        };
        let nim = match input.nim {
            Some(n) => {
                let c = clean(&n, 30);
                if !(3..=30).contains(&c.chars().count()) {
                    invalid.push("nim".to_string());
                }
                c
            }
            None => existing.nim.clone(),
        };
        let ang_ak = input.angkatan_akademik.unwrap_or(existing.angkatan_akademik);
        if !(1990..=2100).contains(&ang_ak) {
            invalid.push("angkatan_akademik".to_string());
        }
        let ang_ri = input.angkatan_risti.unwrap_or(existing.angkatan_risti);
        if !(1..=200).contains(&ang_ri) {
            invalid.push("angkatan_risti".to_string());
        }
        if !invalid.is_empty() {
            return Err(err_response(StatusCode::BAD_REQUEST, "Data pengurus tidak valid.", invalid));
        }

        let jabatan_id = match input.jabatan_id {
            Some(jid) => {
                let ok: Option<i64> = tx
                    .query_row("SELECT id FROM jabatan WHERE id = ?1", params![jid], |r| r.get(0))
                    .optional()
                    .map_err(db_err)?;
                if ok.is_none() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "jabatan_id tidak ditemukan.", vec!["jabatan_id".to_string()]));
                }
                jid
            }
            None => existing.jabatan_id,
        };
        let divisi_id = match input.divisi_id {
            Some(Some(did)) => {
                let ok: Option<i64> = tx
                    .query_row("SELECT id FROM divisi WHERE id = ?1", params![did], |r| r.get(0))
                    .optional()
                    .map_err(db_err)?;
                if ok.is_none() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "divisi_id tidak ditemukan.", vec!["divisi_id".to_string()]));
                }
                Some(did)
            }
            Some(None) => None,
            None => existing.divisi_id,
        };
        let foto_file_id = match input.foto_file_id {
            Some(Some(fid)) => {
                ensure_publik_file(&tx, fid, "foto_file_id")?;
                Some(fid)
            }
            Some(None) => None,
            None => existing.foto_file_id,
        };
        let jurusan = input.jurusan.map(|j| clean(&j, 120)).unwrap_or(existing.jurusan);
        let fakultas = input.fakultas.map(|f| clean(&f, 120)).unwrap_or(existing.fakultas);

        tx.execute(
            "UPDATE pengurus SET nama_lengkap = ?1, nim = ?2, angkatan_akademik = ?3, angkatan_risti = ?4, jurusan = ?5, fakultas = ?6, jabatan_id = ?7, divisi_id = ?8, foto_file_id = ?9, updated_at = ?10 WHERE id = ?11",
            params![nama, nim, ang_ak, ang_ri, jurusan, fakultas, jabatan_id, divisi_id, foto_file_id, now, id],
        )
        .map_err(db_err)?;

        if let Some(uid) = existing.user_id {
            if nama != existing.nama_lengkap {
                tx.execute(
                    "UPDATE users SET name = ?1, updated_at = ?2 WHERE id = ?3",
                    params![nama, now, uid],
                )
                .map_err(db_err)?;
            }
            if let Some(ref r) = input.role {
                if uid == auth.id {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Anda tidak dapat mengubah role akun Anda sendiri.",
                        vec!["role".to_string()],
                    ));
                }
                tx.execute(
                    "UPDATE users SET role = ?1, updated_at = ?2 WHERE id = ?3",
                    params![r.trim().to_lowercase(), now, uid],
                )
                .map_err(db_err)?;
            }
        } else if input.role.is_some() {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Pengurus ini tidak memiliki akun user tertaut.",
                vec!["role".to_string()],
            ));
        }

        tx.commit().map_err(db_err)?;
        conn.query_row(&sql_get, params![id], pengurus_admin_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pengurus.patch", "pengurus", id, &updated.nama_lengkap);
    Ok(Json(updated))
}

#[derive(Debug, Deserialize, Default)]
pub struct PromoteInput {
    #[serde(default)]
    pub role: String,
}

async fn promote_pengurus(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    bytes: Bytes,
) -> ApiResult<Json<PengurusAdminOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let input: PromoteInput = if bytes.is_empty() {
        PromoteInput::default()
    } else {
        serde_json::from_slice(&bytes).map_err(|_| {
            err_response(StatusCode::BAD_REQUEST, "Payload JSON tidak valid.", vec![])
        })?
    };
    let target_role = {
        let r = input.role.trim().to_lowercase();
        if r.is_empty() {
            ROLE_SEKUM.to_string()
        } else {
            r
        }
    };
    if !ROLES.contains(&target_role.as_str()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Role promosi tidak valid.",
            vec!["role".to_string()],
        ));
    }
    let now = epoch_seconds() as i64;
    let updated = {
        let conn = state.db.lock();
        let sql_get = format!("{PENGURUS_ADMIN_SQL} WHERE p.id = ?1");
        let existing = conn
            .query_row(&sql_get, params![id], pengurus_admin_from_row)
            .map_err(db_err)?;
        let Some(uid) = existing.user_id else {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "User untuk pengurus ini tidak ditemukan.",
                vec![],
            ));
        };
        if uid == auth.id {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Anda tidak dapat mempromosikan akun Anda sendiri.",
                vec![],
            ));
        }
        conn.execute(
            "UPDATE users SET role = ?1, updated_at = ?2 WHERE id = ?3",
            params![target_role, now, uid],
        )
        .map_err(db_err)?;
        conn.query_row(&sql_get, params![id], pengurus_admin_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pengurus.promote", "pengurus", id, &format!("role={target_role}"));
    Ok(Json(updated))
}

async fn delete_pengurus(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    {
        let conn = state.db.lock();
        let changed = conn
            .execute("DELETE FROM pengurus WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "pengurus.delete", "pengurus", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn get_pengurus_me(
    auth: AuthUser,
    State(state): State<AppState>,
) -> ApiResult<Json<PengurusAdminOut>> {
    let conn = state.db.lock();
    let sql = format!("{PENGURUS_ADMIN_SQL} WHERE p.user_id = ?1");
    let item = conn
        .query_row(&sql, params![auth.id], pengurus_admin_from_row)
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Profil pengurus untuk akun Anda belum tersedia.", vec![]))?;
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchPengurusMeInput {
    pub nama_lengkap: Option<String>,
    pub nim: Option<String>,
    pub angkatan_akademik: Option<i64>,
    pub angkatan_risti: Option<i64>,
    pub jurusan: Option<String>,
    pub fakultas: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub foto_file_id: Option<Option<i64>>,
}

async fn patch_pengurus_me(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<PatchPengurusMeInput>,
) -> ApiResult<Json<PengurusAdminOut>> {
    let now = epoch_seconds() as i64;
    let updated = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let sql = format!("{PENGURUS_ADMIN_SQL} WHERE p.user_id = ?1");
        let existing = tx
            .query_row(&sql, params![auth.id], pengurus_admin_from_row)
            .optional()
            .map_err(db_err)?
            .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Profil pengurus untuk akun Anda belum tersedia.", vec![]))?;

        let mut invalid = Vec::new();
        let nama = match input.nama_lengkap {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    invalid.push("nama_lengkap".to_string());
                }
                c
            }
            None => existing.nama_lengkap.clone(),
        };
        let nim = match input.nim {
            Some(n) => {
                let c = clean(&n, 30);
                if !(3..=30).contains(&c.chars().count()) {
                    invalid.push("nim".to_string());
                }
                c
            }
            None => existing.nim.clone(),
        };
        let ang_ak = input.angkatan_akademik.unwrap_or(existing.angkatan_akademik);
        if !(1990..=2100).contains(&ang_ak) {
            invalid.push("angkatan_akademik".to_string());
        }
        let ang_ri = input.angkatan_risti.unwrap_or(existing.angkatan_risti);
        if !(1..=200).contains(&ang_ri) {
            invalid.push("angkatan_risti".to_string());
        }
        if !invalid.is_empty() {
            return Err(err_response(StatusCode::BAD_REQUEST, "Data profil pengurus tidak valid.", invalid));
        }

        let foto_file_id = match input.foto_file_id {
            Some(Some(fid)) => {
                ensure_publik_file(&tx, fid, "foto_file_id")?;
                Some(fid)
            }
            Some(None) => None,
            None => existing.foto_file_id,
        };
        let jurusan = input.jurusan.map(|j| clean(&j, 120)).unwrap_or(existing.jurusan);
        let fakultas = input.fakultas.map(|f| clean(&f, 120)).unwrap_or(existing.fakultas);

        tx.execute(
            "UPDATE pengurus SET nama_lengkap = ?1, nim = ?2, angkatan_akademik = ?3, angkatan_risti = ?4, jurusan = ?5, fakultas = ?6, foto_file_id = ?7, updated_at = ?8 WHERE id = ?9",
            params![nama, nim, ang_ak, ang_ri, jurusan, fakultas, foto_file_id, now, existing.id],
        )
        .map_err(db_err)?;
        if nama != existing.nama_lengkap {
            tx.execute(
                "UPDATE users SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![nama, now, auth.id],
            )
            .map_err(db_err)?;
        }
        tx.commit().map_err(db_err)?;
        conn.query_row(&sql, params![auth.id], pengurus_admin_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pengurus.update_me", "pengurus", updated.id, &updated.nama_lengkap);
    Ok(Json(updated))
}

// ---------------------------------------------------------------------------
// Artikel CMS
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct ArtikelSummaryOut {
    pub id: i64,
    pub judul: String,
    pub slug: String,
    pub ringkasan: String,
    pub tanggal_pelaksanaan: String,
    pub thumbnail_file_id: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub author_id: i64,
    pub author_name: String,
    pub published: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Serialize)]
pub struct ArtikelOut {
    pub id: i64,
    pub judul: String,
    pub slug: String,
    pub konten: String,
    pub tanggal_pelaksanaan: String,
    pub thumbnail_file_id: Option<i64>,
    pub thumbnail_url: Option<String>,
    pub author_id: i64,
    pub author_name: String,
    pub published: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

fn summarize_konten(konten: &str) -> String {
    let normalized: String = konten.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().count() <= 180 {
        normalized
    } else {
        let mut s: String = normalized.chars().take(180).collect();
        s.push_str("...");
        s
    }
}

fn artikel_summary_from_row(row: &Row) -> rusqlite::Result<ArtikelSummaryOut> {
    let thumbnail_file_id: Option<i64> = row.get("thumbnail_file_id")?;
    let konten: String = row.get("konten")?;
    Ok(ArtikelSummaryOut {
        id: row.get("id")?,
        judul: row.get("judul")?,
        slug: row.get("slug")?,
        ringkasan: summarize_konten(&konten),
        tanggal_pelaksanaan: row.get("tanggal_pelaksanaan")?,
        thumbnail_file_id,
        thumbnail_url: media_url(thumbnail_file_id),
        author_id: row.get("author_id")?,
        author_name: row.get("author_name")?,
        published: row.get::<_, i64>("published")? == 1,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

fn artikel_from_row(row: &Row) -> rusqlite::Result<ArtikelOut> {
    let thumbnail_file_id: Option<i64> = row.get("thumbnail_file_id")?;
    Ok(ArtikelOut {
        id: row.get("id")?,
        judul: row.get("judul")?,
        slug: row.get("slug")?,
        konten: row.get("konten")?,
        tanggal_pelaksanaan: row.get("tanggal_pelaksanaan")?,
        thumbnail_file_id,
        thumbnail_url: media_url(thumbnail_file_id),
        author_id: row.get("author_id")?,
        author_name: row.get("author_name")?,
        published: row.get::<_, i64>("published")? == 1,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct PublicArtikelFilter {
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

#[derive(Debug, Deserialize, Default)]
pub struct AdminArtikelFilter {
    #[serde(default)]
    pub q: String,
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_bool")]
    pub published: Option<bool>,
    #[serde(flatten)]
    pub page: Pagination,
}

const ARTIKEL_SQL: &str = "
SELECT a.id, a.judul, a.slug, a.konten, a.tanggal_pelaksanaan, a.thumbnail_file_id,
       a.author_id, u.name AS author_name, a.published, a.created_at, a.updated_at
FROM artikel a
JOIN users u ON u.id = a.author_id
";

async fn public_list_artikel(
    State(state): State<AppState>,
    Query(filter): Query<PublicArtikelFilter>,
) -> ApiResult<Json<Vec<ArtikelSummaryOut>>> {
    let q = filter.q.trim().to_lowercase();
    if q.chars().count() > 120 {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Query exceeds maximum length of 120 characters.",
            vec!["q".to_string()],
        ));
    }
    let conn = state.db.lock();
    let sql = format!(
        "{ARTIKEL_SQL}
         WHERE a.published = 1
           AND (?1 = '' OR lower(a.judul) LIKE '%' || ?1 || '%' OR lower(a.konten) LIKE '%' || ?1 || '%')
         ORDER BY a.tanggal_pelaksanaan DESC, a.id DESC LIMIT ?2 OFFSET ?3"
    );
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let items = stmt
        .query_map(params![q, filter.page.limit(), filter.page.offset()], artikel_summary_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn public_get_artikel(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<ArtikelOut>> {
    let conn = state.db.lock();
    let sql = format!("{ARTIKEL_SQL} WHERE a.slug = ?1 AND a.published = 1");
    let item = conn
        .query_row(&sql, params![slug.trim().to_lowercase()], artikel_from_row)
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Artikel tidak ditemukan.", vec![]))?;
    Ok(Json(item))
}

async fn admin_list_artikel(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<AdminArtikelFilter>,
) -> ApiResult<Json<Vec<ArtikelSummaryOut>>> {
    let q = filter.q.trim().to_lowercase();
    let pub_filter = filter.published.map(|b| if b { 1i64 } else { 0i64 });
    let conn = state.db.lock();
    let sql = format!(
        "{ARTIKEL_SQL}
         WHERE (?1 IS NULL OR a.published = ?1)
           AND (?2 = '' OR lower(a.judul) LIKE '%' || ?2 || '%' OR lower(a.konten) LIKE '%' || ?2 || '%')
         ORDER BY a.tanggal_pelaksanaan DESC, a.id DESC LIMIT ?3 OFFSET ?4"
    );
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let items = stmt
        .query_map(
            params![pub_filter, q, filter.page.limit(), filter.page.offset()],
            artikel_summary_from_row,
        )
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn admin_get_artikel(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<ArtikelOut>> {
    let conn = state.db.lock();
    let sql = format!("{ARTIKEL_SQL} WHERE a.id = ?1");
    let item = conn
        .query_row(&sql, params![id], artikel_from_row)
        .map_err(db_err)?;
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct ArtikelInput {
    pub judul: Option<String>,
    pub konten: Option<String>,
    pub tanggal_pelaksanaan: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub thumbnail_file_id: Option<Option<i64>>,
    pub published: Option<bool>,
}

async fn create_artikel(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<ArtikelInput>,
) -> ApiResult<(StatusCode, Json<ArtikelOut>)> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let judul = clean(input.judul.as_deref().unwrap_or(""), 255);
    let konten = clean(input.konten.as_deref().unwrap_or(""), 100_000);
    let tanggal = input.tanggal_pelaksanaan.as_deref().unwrap_or("").trim().to_string();
    let mut invalid = Vec::new();
    if !(3..=255).contains(&judul.chars().count()) {
        invalid.push("judul".to_string());
    }
    if konten.is_empty() {
        invalid.push("konten".to_string());
    }
    if !valid_date(&tanggal) {
        invalid.push("tanggal_pelaksanaan".to_string());
    }
    let slug = slugify(&judul);
    if slug.is_empty() {
        invalid.push("judul".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Data artikel tidak valid. Tanggal harus YYYY-MM-DD.",
            invalid,
        ));
    }
    let thumb_id = input.thumbnail_file_id.flatten();
    let published = if input.published.unwrap_or(true) { 1i64 } else { 0i64 };
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        if let Some(fid) = thumb_id {
            ensure_publik_file(&conn, fid, "thumbnail_file_id")?;
        }
        conn.execute(
            "INSERT INTO artikel (judul, slug, konten, tanggal_pelaksanaan, thumbnail_file_id, author_id, published, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)",
            params![judul, slug, konten, tanggal, thumb_id, auth.id, published, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        let sql = format!("{ARTIKEL_SQL} WHERE a.id = ?1");
        conn.query_row(&sql, params![id], artikel_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "artikel.create", "artikel", item.id, &item.judul);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn patch_artikel(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<ArtikelInput>,
) -> ApiResult<Json<ArtikelOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let sql_get = format!("{ARTIKEL_SQL} WHERE a.id = ?1");
        let existing = conn
            .query_row(&sql_get, params![id], artikel_from_row)
            .map_err(db_err)?;
        let (judul, slug) = match input.judul {
            Some(j) => {
                let c = clean(&j, 255);
                let s = slugify(&c);
                if !(3..=255).contains(&c.chars().count()) || s.is_empty() {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Judul artikel harus 3-255 karakter alfanumerik.",
                        vec!["judul".to_string()],
                    ));
                }
                (c, s)
            }
            None => (existing.judul, existing.slug),
        };
        let konten = match input.konten {
            Some(k) => {
                let c = clean(&k, 100_000);
                if c.is_empty() {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Konten artikel tidak boleh kosong.",
                        vec!["konten".to_string()],
                    ));
                }
                c
            }
            None => existing.konten,
        };
        let tanggal = match input.tanggal_pelaksanaan {
            Some(t) => {
                let tr = t.trim().to_string();
                if !valid_date(&tr) {
                    return Err(err_response(
                        StatusCode::BAD_REQUEST,
                        "Tanggal pelaksanaan harus YYYY-MM-DD.",
                        vec!["tanggal_pelaksanaan".to_string()],
                    ));
                }
                tr
            }
            None => existing.tanggal_pelaksanaan,
        };
        let thumb_id = match input.thumbnail_file_id {
            Some(Some(fid)) => {
                ensure_publik_file(&conn, fid, "thumbnail_file_id")?;
                Some(fid)
            }
            Some(None) => None,
            None => existing.thumbnail_file_id,
        };
        let published = input.published.unwrap_or(existing.published);
        conn.execute(
            "UPDATE artikel SET judul = ?1, slug = ?2, konten = ?3, tanggal_pelaksanaan = ?4, thumbnail_file_id = ?5, published = ?6, updated_at = ?7 WHERE id = ?8",
            params![judul, slug, konten, tanggal, thumb_id, if published { 1 } else { 0 }, now, id],
        )
        .map_err(db_err)?;
        conn.query_row(&sql_get, params![id], artikel_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "artikel.patch", "artikel", id, &item.judul);
    Ok(Json(item))
}

async fn delete_artikel(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    {
        let conn = state.db.lock();
        let changed = conn
            .execute("DELETE FROM artikel WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "artikel.delete", "artikel", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::http::Request;
    use serde_json::Value;
    use tower::ServiceExt;

    fn test_state_with_dir(dir: &std::path::Path) -> AppState {
        let db = crate::db::Db::open_in_memory().expect("in-memory db");
        db.migrate().expect("migrations");
        crate::db::seed_admin(&db);
        AppState::new_with_db(
            crate::data::build_catalog(),
            db,
            dir.to_string_lossy().to_string(),
        )
    }

    async fn read_json(res: axum::response::Response) -> (StatusCode, Value) {
        let status = res.status();
        let bytes = to_bytes(res.into_body(), 16 * 1024 * 1024).await.unwrap();
        let val: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, val)
    }

    async fn login_as(app: &Router, email: &str, password: &str) -> String {
        let req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::json!({ "email": email, "password": password }).to_string(),
            ))
            .unwrap();
        let (st, body) = read_json(app.clone().oneshot(req).await.unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        body["token"].as_str().unwrap().to_string()
    }

    fn authed(method: &str, uri: &str, token: &str, json: &str) -> Request<Body> {
        let mut builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("authorization", format!("Bearer {token}"));
        if !json.is_empty() {
            builder = builder.header("content-type", "application/json");
        }
        builder.body(Body::from(json.to_string())).unwrap()
    }

    #[tokio::test]
    async fn profil_organisasi_default_update_and_validation() {
        let tmp = std::env::temp_dir().join(format!("risti-org-test-1-{}", epoch_seconds()));
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);

        let (st_pub, pub_def) = read_json(
            app.clone()
                .oneshot(Request::get("/api/organisasi/profil").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_pub, StatusCode::OK);
        assert_eq!(pub_def["pendaftaran_buka"], false);

        let token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;
        // Register a sekum user -> should get 403 on profil PATCH
        let (st_reg, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/auth/register",
                    &token,
                    r#"{"name":"Sekum","email":"sekum@risti.local","password":"password123","role":"sekum"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_reg, StatusCode::CREATED);
        let sekum_token = login_as(&app, "sekum@risti.local", "password123").await;
        let (st_forbid, _) = read_json(
            app.clone()
                .oneshot(authed("PATCH", "/api/admin/organisasi/profil", &sekum_token, r#"{"akronim":"X"}"#))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_forbid, StatusCode::FORBIDDEN);

        // Invalid date window (dibuka > ditutup) -> 400
        let (st_bad, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    "/api/admin/organisasi/profil",
                    &token,
                    r#"{"pendaftaran_dibuka":"2026-12-31","pendaftaran_ditutup":"2026-12-01"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bad, StatusCode::BAD_REQUEST);

        // Valid open window
        let (st_ok, updated) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    "/api/admin/organisasi/profil",
                    &token,
                    r#"{"nama_organisasi":"UKM RISTI UNG","akronim":"RISTI UNG","visi":"Unggul","misi":["Misi 1"," ","Misi 2"],"pendaftaran_dibuka":"2020-01-01","pendaftaran_ditutup":"2099-12-31"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ok, StatusCode::OK);
        assert_eq!(updated["pendaftaran_buka"], true);
        assert_eq!(updated["misi"].as_array().unwrap().len(), 2);
    }

    #[tokio::test]
    async fn jabatan_divisi_pengurus_struktur_promote_and_self_service() {
        let tmp = std::env::temp_dir().join(format!("risti-org-test-2-{}", epoch_seconds()));
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        // Create Jabatan
        let (st_j, jab) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/jabatan", &token, r#"{"nama_jabatan":"Ketua Umum","urutan":1}"#))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_j, StatusCode::CREATED);
        let jab_id = jab["id"].as_i64().unwrap();

        // Reserved slug 'ksb' rejected
        let (st_ksb, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/divisi", &token, r#"{"nama_divisi":"KSB","kategori":"divisi"}"#))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ksb, StatusCode::BAD_REQUEST);

        // Create Divisi
        let (st_d, div) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/divisi", &token, r#"{"nama_divisi":"Programming & AI","kategori":"Divisi","deskripsi":"Divisi koding"}"#))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_d, StatusCode::CREATED);
        assert_eq!(div["slug"], "programming-ai");
        let div_id = div["id"].as_i64().unwrap();

        // Create BPH pengurus (no divisi) + auto user
        let (st_p1, p1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/pengurus",
                    &token,
                    &format!(
                        r#"{{"nama_lengkap":"Haikal Bahri","nim":"531421001","angkatan_akademik":2022,"angkatan_risti":5,"jabatan_id":{jab_id},"email":"haikal@risti.local","password":"password123"}}"#
                    ),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_p1, StatusCode::CREATED);
        let p1_id = p1["id"].as_i64().unwrap();
        assert_eq!(p1["role"], "anggota");

        // Create divisi pengurus
        let (st_p2, _p2) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/pengurus",
                    &token,
                    &format!(
                        r#"{{"nama_lengkap":"Diva Dev","nim":"531423012","angkatan_akademik":2023,"angkatan_risti":6,"jabatan_id":{jab_id},"divisi_id":{div_id},"email":"diva@risti.local","password":"password123"}}"#
                    ),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_p2, StatusCode::CREATED);

        // Delete divisi/jabatan while in use -> 409 Conflict
        let (st_del_div, _) = read_json(
            app.clone()
                .oneshot(authed("DELETE", &format!("/api/admin/divisi/{div_id}"), &token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_del_div, StatusCode::CONFLICT);
        let (st_del_jab, _) = read_json(
            app.clone()
                .oneshot(authed("DELETE", &format!("/api/admin/jabatan/{jab_id}"), &token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_del_jab, StatusCode::CONFLICT);

        // Public struktur checks: all, ksb, divisi slug
        let (st_s_all, s_all) = read_json(
            app.clone()
                .oneshot(Request::get("/api/organisasi/struktur").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s_all, StatusCode::OK);
        assert_eq!(s_all["bph"].as_array().unwrap().len(), 1);
        assert_eq!(s_all["divisis"][0]["pengurus"].as_array().unwrap().len(), 1);

        let (st_s_ksb, s_ksb) = read_json(
            app.clone()
                .oneshot(Request::get("/api/organisasi/struktur/ksb").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s_ksb, StatusCode::OK);
        assert_eq!(s_ksb["filter"], "ksb");
        assert!(s_ksb["divisis"].as_array().unwrap().is_empty());

        let (st_s_slug, s_slug) = read_json(
            app.clone()
                .oneshot(Request::get("/api/organisasi/struktur/programming-ai").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s_slug, StatusCode::OK);
        assert_eq!(s_slug["divisis"].as_array().unwrap().len(), 1);

        // Self-service pengurus profile update syncs users.name
        let p1_token = login_as(&app, "haikal@risti.local", "password123").await;
        let (st_me, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    "/api/admin/pengurus/me",
                    &p1_token,
                    r#"{"nama_lengkap":"Haikal Updated","jurusan":"Sistem Informasi"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_me, StatusCode::OK);
        let (_, user_me) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/auth/me", &p1_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(user_me["name"], "Haikal Updated");

        // Promote p1 to sekum (admin only)
        let (st_prom_forbid, _) = read_json(
            app.clone()
                .oneshot(authed("PATCH", &format!("/api/admin/pengurus/{p1_id}/promote"), &p1_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_prom_forbid, StatusCode::FORBIDDEN);

        let (st_prom_ok, prom_body) = read_json(
            app.clone()
                .oneshot(authed("PATCH", &format!("/api/admin/pengurus/{p1_id}/promote"), &token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_prom_ok, StatusCode::OK);
        assert_eq!(prom_body["role"], "sekum");
    }

    #[tokio::test]
    async fn artikel_crud_public_media_and_ringkasan() {
        let tmp = std::env::temp_dir().join(format!("risti-org-test-3-{}", epoch_seconds()));
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        // Upload a public image via multipart
        let boundary = "----RistiMediaTestBoundary";
        let mut body = Vec::new();
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"visibility\"\r\n\r\npublik\r\n").as_bytes());
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"logo.png\"\r\nContent-Type: image/png\r\n\r\n").as_bytes());
        body.extend_from_slice(&[0x89, b'P', b'N', b'G', 1, 2, 3, 4]);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let req_up = Request::post("/api/admin/files")
            .header("authorization", format!("Bearer {token}"))
            .header("content-type", format!("multipart/form-data; boundary={boundary}"))
            .body(Body::from(body))
            .unwrap();
        let (st_up, up_body) = read_json(app.clone().oneshot(req_up).await.unwrap()).await;
        assert_eq!(st_up, StatusCode::CREATED);
        let pub_file_id = up_body["id"].as_i64().unwrap();

        // Public media works for visibility=publik
        let res_media = app
            .clone()
            .oneshot(Request::get(format!("/api/media/{pub_file_id}")).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res_media.status(), StatusCode::OK);

        // Create published and unpublished artikel
        let (st_a1, a1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/artikel",
                    &token,
                    &format!(
                        r#"{{"judul":"Pelantikan Pengurus RisTI 2026","konten":"Kegiatan pelantikan berjalan lancar.","tanggal_pelaksanaan":"2026-12-01","thumbnail_file_id":{pub_file_id},"published":true}}"#
                    ),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_a1, StatusCode::CREATED);
        assert_eq!(a1["slug"], "pelantikan-pengurus-risti-2026");

        let (st_a2, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/artikel",
                    &token,
                    r#"{"judul":"Draft Internal","konten":"Belum terbit.","tanggal_pelaksanaan":"2026-12-02","published":false}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_a2, StatusCode::CREATED);

        // Public list sees only published
        let (st_list, list) = read_json(
            app.clone()
                .oneshot(Request::get("/api/artikel").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_list, StatusCode::OK);
        assert_eq!(list.as_array().unwrap().len(), 1);

        let (st_draft_404, _) = read_json(
            app.clone()
                .oneshot(Request::get("/api/artikel/draft-internal").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_draft_404, StatusCode::NOT_FOUND);

        // Ringkasan counts artikel
        let (st_ring, ring) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/organisasi/ringkasan", &token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ring, StatusCode::OK);
        assert_eq!(ring["total_artikel"], 2);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
