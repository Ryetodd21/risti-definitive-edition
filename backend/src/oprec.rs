//! Open Recruitment & Portal Pendaftar (migrasi dari Risti-website):
//! - Cek jadwal pendaftaran publik + registrasi pendaftar baru (auto-login)
//! - Portal mandiri pendaftar (`/api/pendaftar/*`): status, kelengkapan 7 field,
//!   edit profil, unggah/unduh foto & CV (maks 2 MB), ganti password, logout
//! - Manajemen pendaftar untuk admin & sekum (`/api/admin/pendaftar*`)

use axum::body::Body;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::Response;
use axum::routing::{get, patch, post};
use axum::{Json, Router};
use rusqlite::{OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};

use crate::admin::{FileOut, UserOut};
use crate::auth::{
    AuthUser, PendaftarAuth, ROLE_ADMIN, ROLE_PENDAFTAR, ROLE_SEKUM, SESSION_TTL_SECS,
    hash_password, new_session_token, require_roles, verify_password,
};
use crate::common::{
    ApiResult, Pagination, clean, db_err, epoch_seconds, err_response, hex_token, is_valid_email,
};
use crate::organisasi::load_profil_organisasi;
use crate::routes::AppState;

const MAX_BERKAS_BYTES: usize = 2 * 1024 * 1024;
const PENDAFTAR_STATUSES: [&str; 3] = ["diproses", "diterima", "ditolak"];

pub fn public_oprec_router() -> Router<AppState> {
    Router::new()
        .route("/api/pendaftaran/status", get(get_pendaftaran_status))
        .route("/api/pendaftaran", post(register_pendaftar))
}

pub fn pendaftar_portal_router() -> Router<AppState> {
    Router::new()
        .route("/api/pendaftar/dashboard", get(pendaftar_dashboard))
        .route(
            "/api/pendaftar/profile",
            get(pendaftar_get_profile).patch(pendaftar_patch_profile),
        )
        .route("/api/pendaftar/berkas", post(pendaftar_upload_berkas))
        .route("/api/pendaftar/berkas/{jenis}", get(pendaftar_download_berkas))
        .route("/api/pendaftar/change-password", post(pendaftar_change_password))
        .route("/api/pendaftar/logout", post(pendaftar_logout))
}

pub fn admin_oprec_router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/pendaftar", get(admin_list_pendaftar))
        .route(
            "/api/admin/pendaftar/{id}",
            get(admin_get_pendaftar).delete(admin_delete_pendaftar),
        )
        .route(
            "/api/admin/pendaftar/{id}/status",
            patch(admin_update_pendaftar_status),
        )
        .route(
            "/api/admin/pendaftar/{id}/berkas/{jenis}",
            get(admin_download_pendaftar_berkas),
        )
}

// ---------------------------------------------------------------------------
// Data models & helpers
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
pub struct PendaftarOut {
    pub id: i64,
    pub user_id: i64,
    pub nama_lengkap: String,
    pub nim: String,
    pub jurusan: String,
    pub email: String,
    pub no_hp: String,
    pub alasan_bergabung: String,
    pub foto_file_id: Option<i64>,
    pub cv_file_id: Option<i64>,
    pub status: String,
    pub kelengkapan_persen: i64,
    pub belum_lengkap: Vec<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

fn compute_kelengkapan(
    nama_lengkap: &str,
    nim: &str,
    jurusan: &str,
    no_hp: &str,
    alasan_bergabung: &str,
    has_foto: bool,
    has_cv: bool,
) -> (i64, Vec<String>) {
    let checks: [(&str, bool); 7] = [
        ("Nama Lengkap", !nama_lengkap.trim().is_empty()),
        ("NIM", !nim.trim().is_empty()),
        ("Jurusan", !jurusan.trim().is_empty()),
        ("Nomor HP", !no_hp.trim().is_empty()),
        ("Alasan Bergabung", !alasan_bergabung.trim().is_empty()),
        ("Foto", has_foto),
        ("CV", has_cv),
    ];
    let mut filled = 0usize;
    let mut missing = Vec::new();
    for (label, ok) in checks {
        if ok {
            filled += 1;
        } else {
            missing.push(label.to_string());
        }
    }
    let pct = ((filled as f64 / 7.0) * 100.0).round() as i64;
    (pct, missing)
}

fn pendaftar_from_row(row: &Row) -> rusqlite::Result<PendaftarOut> {
    let nama_lengkap: String = row.get("nama_lengkap")?;
    let nim: String = row.get("nim")?;
    let jurusan: String = row.get("jurusan")?;
    let no_hp: String = row.get("no_hp")?;
    let alasan_bergabung: String = row.get("alasan_bergabung")?;
    let foto_file_id: Option<i64> = row.get("foto_file_id")?;
    let cv_file_id: Option<i64> = row.get("cv_file_id")?;
    let (kelengkapan_persen, belum_lengkap) = compute_kelengkapan(
        &nama_lengkap,
        &nim,
        &jurusan,
        &no_hp,
        &alasan_bergabung,
        foto_file_id.is_some(),
        cv_file_id.is_some(),
    );
    Ok(PendaftarOut {
        id: row.get("id")?,
        user_id: row.get("user_id")?,
        nama_lengkap,
        nim,
        jurusan,
        email: row.get("email")?,
        no_hp,
        alasan_bergabung,
        foto_file_id,
        cv_file_id,
        status: row.get("status")?,
        kelengkapan_persen,
        belum_lengkap,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

const PENDAFTAR_SQL: &str = "
SELECT id, user_id, nama_lengkap, nim, jurusan, email, no_hp, alasan_bergabung,
       foto_file_id, cv_file_id, status, created_at, updated_at
FROM pendaftar
";

fn load_pendaftar_by_user(conn: &rusqlite::Connection, user_id: i64) -> ApiResult<PendaftarOut> {
    let sql = format!("{PENDAFTAR_SQL} WHERE user_id = ?1");
    conn.query_row(&sql, params![user_id], pendaftar_from_row)
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| {
            err_response(
                StatusCode::NOT_FOUND,
                "Profil pendaftaran Anda tidak ditemukan.",
                vec![],
            )
        })
}

fn sanitize_upload_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or(name);
    base.chars()
        .filter(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '))
        .collect::<String>()
        .trim()
        .to_string()
}

fn serve_berkas(
    state: &AppState,
    file_id: Option<i64>,
    jenis: &str,
) -> ApiResult<Response> {
    let (disposition_kind, allowed_mimes): (&str, &[&str]) = match jenis {
        "foto" => ("inline", &["png", "jpg", "jpeg"]),
        "cv" => ("attachment", &["pdf"]),
        _ => return Err(err_response(StatusCode::BAD_REQUEST, "Jenis berkas harus 'foto' atau 'cv'.", vec![])),
    };
    let Some(fid) = file_id else {
        return Err(err_response(StatusCode::NOT_FOUND, "Berkas belum diunggah.", vec![]));
    };
    let (original_name, stored_name): (String, String) = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT original_name, stored_name FROM files WHERE id = ?1",
            params![fid],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Metadata berkas tidak ditemukan.", vec![]))?
    };
    let ext = stored_name.rsplit('.').next().unwrap_or("").to_lowercase();
    if !allowed_mimes.contains(&ext.as_str()) {
        return Err(err_response(StatusCode::NOT_FOUND, "Berkas tidak valid.", vec![]));
    }
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    };
    let path = format!("{}/{}", state.upload_dir, stored_name);
    let bytes = std::fs::read(&path)
        .map_err(|_| err_response(StatusCode::NOT_FOUND, "File fisik tidak ditemukan di server.", vec![]))?;
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_DISPOSITION,
            format!("{disposition_kind}; filename=\"{}\"", original_name.replace('"', "")),
        )
        .body(Body::from(bytes))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build response.", vec![]))
}

// ---------------------------------------------------------------------------
// Public endpoints
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct PendaftaranStatusOut {
    pub pendaftaran_buka: bool,
    pub pendaftaran_dibuka: String,
    pub pendaftaran_ditutup: String,
    pub nama_organisasi: String,
    pub akronim: String,
}

async fn get_pendaftaran_status(
    State(state): State<AppState>,
) -> ApiResult<Json<PendaftaranStatusOut>> {
    let conn = state.db.lock();
    let profil = load_profil_organisasi(&conn).map_err(db_err)?;
    Ok(Json(PendaftaranStatusOut {
        pendaftaran_buka: profil.pendaftaran_buka,
        pendaftaran_dibuka: profil.pendaftaran_dibuka,
        pendaftaran_ditutup: profil.pendaftaran_ditutup,
        nama_organisasi: profil.nama_organisasi,
        akronim: profil.akronim,
    }))
}

#[derive(Debug, Deserialize, Default)]
pub struct RegisterPendaftarInput {
    #[serde(default)]
    pub nama_lengkap: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub password_confirmation: String,
    #[serde(default)]
    pub nim: String,
    #[serde(default)]
    pub jurusan: String,
    #[serde(default)]
    pub no_hp: String,
    #[serde(default)]
    pub alasan_bergabung: String,
}

#[derive(Debug, Serialize)]
pub struct RegisterPendaftarOut {
    pub token: String,
    pub expires_at: i64,
    pub user: UserOut,
    pub pendaftar: PendaftarOut,
}

async fn register_pendaftar(
    State(state): State<AppState>,
    Json(input): Json<RegisterPendaftarInput>,
) -> ApiResult<(StatusCode, Json<RegisterPendaftarOut>)> {
    {
        let conn = state.db.lock();
        let profil = load_profil_organisasi(&conn).map_err(db_err)?;
        if !profil.pendaftaran_buka {
            return Err(err_response(
                StatusCode::FORBIDDEN,
                "Pendaftaran anggota baru sedang ditutup.",
                vec![],
            ));
        }
    }

    let nama = clean(&input.nama_lengkap, 120);
    let email = input.email.trim().to_lowercase();
    let nim = clean(&input.nim, 30);
    let jurusan = clean(&input.jurusan, 120);
    let no_hp = clean(&input.no_hp, 25);
    let alasan = clean(&input.alasan_bergabung, 2000);

    let mut invalid = Vec::new();
    if !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama_lengkap".to_string());
    }
    if !is_valid_email(&email) {
        invalid.push("email".to_string());
    }
    if !(8..=72).contains(&input.password.len()) {
        invalid.push("password".to_string());
    }
    if input.password != input.password_confirmation {
        invalid.push("password_confirmation".to_string());
    }
    if !(3..=30).contains(&nim.chars().count()) {
        invalid.push("nim".to_string());
    }
    if !(2..=120).contains(&jurusan.chars().count()) {
        invalid.push("jurusan".to_string());
    }
    if !(6..=25).contains(&no_hp.chars().count()) {
        invalid.push("no_hp".to_string());
    }
    if !(10..=2000).contains(&alasan.chars().count()) {
        invalid.push("alasan_bergabung".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Data pendaftaran tidak valid.",
            invalid,
        ));
    }

    let hash = hash_password(&input.password).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to hash password.", vec![])
    })?;
    let token = new_session_token();
    let now = epoch_seconds() as i64;
    let expires_at = now + SESSION_TTL_SECS as i64;

    let (user, pendaftar) = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        tx.execute(
            "INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
            params![nama, email, hash, ROLE_PENDAFTAR, now],
        )
        .map_err(db_err)?;
        let uid = tx.last_insert_rowid();

        tx.execute(
            "INSERT INTO pendaftar (user_id, nama_lengkap, nim, jurusan, email, no_hp, alasan_bergabung, status, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'diproses', ?8, ?8)",
            params![uid, nama, nim, jurusan, email, no_hp, alasan, now],
        )
        .map_err(db_err)?;
        let pid = tx.last_insert_rowid();

        tx.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![token, uid, expires_at, now],
        )
        .map_err(db_err)?;

        tx.commit().map_err(db_err)?;

        let user = conn
            .query_row(
                "SELECT id, name, email, role, active, created_at FROM users WHERE id = ?1",
                params![uid],
                |r| {
                    Ok(UserOut {
                        id: r.get("id")?,
                        name: r.get("name")?,
                        email: r.get("email")?,
                        role: r.get("role")?,
                        active: r.get::<_, i64>("active")? == 1,
                        created_at: r.get("created_at")?,
                    })
                },
            )
            .map_err(db_err)?;
        let sql = format!("{PENDAFTAR_SQL} WHERE id = ?1");
        let pendaftar = conn
            .query_row(&sql, params![pid], pendaftar_from_row)
            .map_err(db_err)?;
        (user, pendaftar)
    };

    state.db.audit(Some(user.id), "pendaftar.register", "pendaftar", pendaftar.id, &pendaftar.email);
    Ok((
        StatusCode::CREATED,
        Json(RegisterPendaftarOut {
            token,
            expires_at,
            user,
            pendaftar,
        }),
    ))
}

// ---------------------------------------------------------------------------
// Portal Pendaftar (/api/pendaftar/*)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct PendaftarDashboardOut {
    pub pendaftar: PendaftarOut,
    pub kelengkapan_persen: i64,
    pub belum_lengkap: Vec<String>,
}

async fn pendaftar_dashboard(
    auth: PendaftarAuth,
    State(state): State<AppState>,
) -> ApiResult<Json<PendaftarDashboardOut>> {
    let conn = state.db.lock();
    let pendaftar = load_pendaftar_by_user(&conn, auth.id)?;
    let kelengkapan_persen = pendaftar.kelengkapan_persen;
    let belum_lengkap = pendaftar.belum_lengkap.clone();
    Ok(Json(PendaftarDashboardOut {
        pendaftar,
        kelengkapan_persen,
        belum_lengkap,
    }))
}

async fn pendaftar_get_profile(
    auth: PendaftarAuth,
    State(state): State<AppState>,
) -> ApiResult<Json<PendaftarOut>> {
    let conn = state.db.lock();
    Ok(Json(load_pendaftar_by_user(&conn, auth.id)?))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchPendaftarProfileInput {
    pub nama_lengkap: Option<String>,
    pub nim: Option<String>,
    pub jurusan: Option<String>,
    pub no_hp: Option<String>,
    pub alasan_bergabung: Option<String>,
}

async fn pendaftar_patch_profile(
    auth: PendaftarAuth,
    State(state): State<AppState>,
    Json(input): Json<PatchPendaftarProfileInput>,
) -> ApiResult<Json<PendaftarOut>> {
    let now = epoch_seconds() as i64;
    let updated = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let existing = load_pendaftar_by_user(&tx, auth.id)?;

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
        let jurusan = match input.jurusan {
            Some(j) => {
                let c = clean(&j, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    invalid.push("jurusan".to_string());
                }
                c
            }
            None => existing.jurusan.clone(),
        };
        let no_hp = match input.no_hp {
            Some(hp) => {
                let c = clean(&hp, 25);
                if !(6..=25).contains(&c.chars().count()) {
                    invalid.push("no_hp".to_string());
                }
                c
            }
            None => existing.no_hp.clone(),
        };
        let alasan = match input.alasan_bergabung {
            Some(a) => {
                let c = clean(&a, 2000);
                if !(10..=2000).contains(&c.chars().count()) {
                    invalid.push("alasan_bergabung".to_string());
                }
                c
            }
            None => existing.alasan_bergabung.clone(),
        };
        if !invalid.is_empty() {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Data profil pendaftar tidak valid.",
                invalid,
            ));
        }

        tx.execute(
            "UPDATE pendaftar SET nama_lengkap = ?1, nim = ?2, jurusan = ?3, no_hp = ?4, alasan_bergabung = ?5, updated_at = ?6 WHERE id = ?7",
            params![nama, nim, jurusan, no_hp, alasan, now, existing.id],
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
        load_pendaftar_by_user(&conn, auth.id)?
    };
    state.db.audit(Some(auth.id), "pendaftar.update_profile", "pendaftar", updated.id, &updated.nama_lengkap);
    Ok(Json(updated))
}

#[derive(Debug, Serialize)]
pub struct BerkasUploadOut {
    pub pendaftar: PendaftarOut,
    pub file: FileOut,
}

async fn pendaftar_upload_berkas(
    auth: PendaftarAuth,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> ApiResult<Json<BerkasUploadOut>> {
    let mut jenis = String::new();
    let mut file_bytes: Option<(String, String, Vec<u8>)> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| err_response(StatusCode::BAD_REQUEST, "Invalid multipart body.", vec![]))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "jenis" => {
                jenis = field.text().await.unwrap_or_default().trim().to_lowercase();
            }
            "file" => {
                let original = sanitize_upload_name(field.file_name().unwrap_or("file"));
                let mime = field.content_type().map(str::to_string).unwrap_or_default();
                let bytes = field.bytes().await.map_err(|_| {
                    err_response(StatusCode::BAD_REQUEST, "Failed to read uploaded file.", vec![])
                })?;
                if bytes.len() > MAX_BERKAS_BYTES {
                    return Err(err_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "Ukuran berkas melebihi batas maksimum 2 MB.",
                        vec!["file".to_string()],
                    ));
                }
                file_bytes = Some((original, mime, bytes.to_vec()));
            }
            _ => {}
        }
    }

    if jenis != "foto" && jenis != "cv" {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Field 'jenis' wajib bernilai 'foto' atau 'cv'.",
            vec!["jenis".to_string()],
        ));
    }
    let Some((original, mime, bytes)) = file_bytes else {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Field 'file' wajib diunggah.",
            vec!["file".to_string()],
        ));
    };
    if original.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Nama file tidak boleh kosong.",
            vec!["file".to_string()],
        ));
    }
    let ext = original.rsplit('.').next().unwrap_or("").to_lowercase();
    let allowed = if jenis == "foto" {
        matches!(ext.as_str(), "png" | "jpg" | "jpeg")
    } else {
        ext == "pdf"
    };
    if !allowed {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            if jenis == "foto" {
                "Foto harus berformat PNG, JPG, atau JPEG."
            } else {
                "CV harus berformat PDF."
            },
            vec!["file".to_string()],
        ));
    }

    std::fs::create_dir_all(&state.upload_dir).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create upload directory.", vec![])
    })?;
    let stored_name = format!("{}.{}", hex_token(16), ext);
    let new_path = format!("{}/{}", state.upload_dir, stored_name);
    std::fs::write(&new_path, &bytes).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to store uploaded file.", vec![])
    })?;

    let now = epoch_seconds() as i64;
    let res: ApiResult<(PendaftarOut, FileOut, Option<String>)> = (|| {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let existing = load_pendaftar_by_user(&tx, auth.id)?;
        let old_file_id = if jenis == "foto" {
            existing.foto_file_id
        } else {
            existing.cv_file_id
        };
        let old_stored: Option<String> = match old_file_id {
            Some(fid) => tx
                .query_row("SELECT stored_name FROM files WHERE id = ?1", params![fid], |r| r.get(0))
                .optional()
                .map_err(db_err)?,
            None => None,
        };

        tx.execute(
            "INSERT INTO files (original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at) VALUES (?1, ?2, ?3, ?4, 'pendaftar', 'pendaftar', ?5, ?6, ?7)",
            params![original, stored_name, bytes.len() as i64, mime, existing.id, auth.id, now],
        )
        .map_err(db_err)?;
        let new_file_id = tx.last_insert_rowid();

        let col_sql = if jenis == "foto" {
            "UPDATE pendaftar SET foto_file_id = ?1, updated_at = ?2 WHERE id = ?3"
        } else {
            "UPDATE pendaftar SET cv_file_id = ?1, updated_at = ?2 WHERE id = ?3"
        };
        tx.execute(col_sql, params![new_file_id, now, existing.id])
            .map_err(db_err)?;

        if let Some(old_fid) = old_file_id {
            tx.execute("DELETE FROM files WHERE id = ?1", params![old_fid])
                .map_err(db_err)?;
        }

        let file_out = tx
            .query_row(
                "SELECT id, original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at FROM files WHERE id = ?1",
                params![new_file_id],
                |r| {
                    Ok(FileOut {
                        id: r.get("id")?,
                        original_name: r.get("original_name")?,
                        stored_name: r.get("stored_name")?,
                        size_bytes: r.get("size_bytes")?,
                        mime: r.get("mime")?,
                        visibility: r.get("visibility")?,
                        entity_type: r.get("entity_type")?,
                        entity_id: r.get("entity_id")?,
                        uploaded_by: r.get("uploaded_by")?,
                        created_at: r.get("created_at")?,
                    })
                },
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        let pendaftar = load_pendaftar_by_user(&conn, auth.id)?;
        Ok((pendaftar, file_out, old_stored))
    })();

    let (pendaftar, file_out, old_stored) = match res {
        Ok(ok) => ok,
        Err(e) => {
            let _ = std::fs::remove_file(&new_path);
            return Err(e);
        }
    };
    if let Some(old_name) = old_stored {
        let _ = std::fs::remove_file(format!("{}/{}", state.upload_dir, old_name));
    }
    state.db.audit(Some(auth.id), "pendaftar.upload_berkas", "pendaftar", pendaftar.id, &jenis);
    Ok(Json(BerkasUploadOut {
        pendaftar,
        file: file_out,
    }))
}

async fn pendaftar_download_berkas(
    auth: PendaftarAuth,
    State(state): State<AppState>,
    Path(jenis): Path<String>,
) -> ApiResult<Response> {
    let jenis = jenis.trim().to_lowercase();
    let pendaftar = {
        let conn = state.db.lock();
        load_pendaftar_by_user(&conn, auth.id)?
    };
    let fid = match jenis.as_str() {
        "foto" => pendaftar.foto_file_id,
        "cv" => pendaftar.cv_file_id,
        _ => return Err(err_response(StatusCode::BAD_REQUEST, "Jenis berkas harus 'foto' atau 'cv'.", vec![])),
    };
    serve_berkas(&state, fid, &jenis)
}

#[derive(Debug, Deserialize, Default)]
pub struct PendaftarChangePasswordInput {
    #[serde(default)]
    pub current_password: String,
    #[serde(default)]
    pub new_password: String,
}

async fn pendaftar_change_password(
    auth: PendaftarAuth,
    State(state): State<AppState>,
    Json(input): Json<PendaftarChangePasswordInput>,
) -> ApiResult<Json<serde_json::Value>> {
    if !(8..=72).contains(&input.new_password.len()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "New password must be 8-72 characters.",
            vec!["new_password".to_string()],
        ));
    }
    let hash: String = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT password_hash FROM users WHERE id = ?1",
            params![auth.id],
            |r| r.get(0),
        )
        .map_err(db_err)?
    };
    if !verify_password(&input.current_password, &hash) {
        return Err(err_response(
            StatusCode::UNAUTHORIZED,
            "Current password is incorrect.",
            vec![],
        ));
    }
    let new_hash = hash_password(&input.new_password).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to hash password.", vec![])
    })?;
    {
        let conn = state.db.lock();
        conn.execute(
            "UPDATE users SET password_hash = ?1, updated_at = ?2 WHERE id = ?3",
            params![new_hash, epoch_seconds() as i64, auth.id],
        )
        .map_err(db_err)?;
        let _ = conn.execute("DELETE FROM sessions WHERE user_id = ?1", params![auth.id]);
    }
    state.db.audit(Some(auth.id), "pendaftar.change_password", "user", auth.id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

async fn pendaftar_logout(
    auth: PendaftarAuth,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<serde_json::Value>> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("")
        .to_string();
    {
        let conn = state.db.lock();
        let _ = conn.execute("DELETE FROM sessions WHERE token = ?1", params![token]);
    }
    Ok(Json(serde_json::json!({ "ok": true, "user_id": auth.id })))
}

// ---------------------------------------------------------------------------
// Admin / Sekum Pendaftar Management (/api/admin/pendaftar*)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize, Default)]
pub struct PendaftarFilter {
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn admin_list_pendaftar(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<PendaftarFilter>,
) -> ApiResult<Json<Vec<PendaftarOut>>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let q = filter.q.trim().to_lowercase();
    let status = filter.status.trim().to_lowercase();
    let sql = format!(
        "{PENDAFTAR_SQL}
         WHERE (?1 = '' OR status = ?1)
           AND (?2 = '' OR lower(nama_lengkap) LIKE '%' || ?2 || '%' OR lower(email) LIKE '%' || ?2 || '%' OR lower(nim) LIKE '%' || ?2 || '%')
         ORDER BY id DESC LIMIT ?3 OFFSET ?4"
    );
    let conn = state.db.lock();
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let items = stmt
        .query_map(
            params![status, q, filter.page.limit(), filter.page.offset()],
            pendaftar_from_row,
        )
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn admin_get_pendaftar(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<PendaftarOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let conn = state.db.lock();
    let sql = format!("{PENDAFTAR_SQL} WHERE id = ?1");
    let item = conn
        .query_row(&sql, params![id], pendaftar_from_row)
        .map_err(db_err)?;
    Ok(Json(item))
}

#[derive(Debug, Deserialize, Default)]
pub struct UpdateStatusInput {
    #[serde(default)]
    pub status: String,
}

async fn admin_update_pendaftar_status(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<UpdateStatusInput>,
) -> ApiResult<Json<PendaftarOut>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let status = input.status.trim().to_lowercase();
    if !PENDAFTAR_STATUSES.contains(&status.as_str()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Status pendaftar harus 'diproses', 'diterima', atau 'ditolak'.",
            vec!["status".to_string()],
        ));
    }
    let now = epoch_seconds() as i64;
    let updated = {
        let conn = state.db.lock();
        let changed = conn
            .execute(
                "UPDATE pendaftar SET status = ?1, updated_at = ?2 WHERE id = ?3",
                params![status, now, id],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
        let sql = format!("{PENDAFTAR_SQL} WHERE id = ?1");
        conn.query_row(&sql, params![id], pendaftar_from_row)
            .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "pendaftar.update_status", "pendaftar", id, &updated.status);
    Ok(Json(updated))
}

async fn admin_download_pendaftar_berkas(
    auth: AuthUser,
    State(state): State<AppState>,
    Path((id, jenis)): Path<(i64, String)>,
) -> ApiResult<Response> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let jenis = jenis.trim().to_lowercase();
    let fid: Option<i64> = {
        let conn = state.db.lock();
        let row: Option<(Option<i64>, Option<i64>)> = conn
            .query_row(
                "SELECT foto_file_id, cv_file_id FROM pendaftar WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_err)?;
        let Some((foto_id, cv_id)) = row else {
            return Err(err_response(StatusCode::NOT_FOUND, "Pendaftar tidak ditemukan.", vec![]));
        };
        match jenis.as_str() {
            "foto" => foto_id,
            "cv" => cv_id,
            _ => return Err(err_response(StatusCode::BAD_REQUEST, "Jenis berkas harus 'foto' atau 'cv'.", vec![])),
        }
    };
    serve_berkas(&state, fid, &jenis)
}

async fn admin_delete_pendaftar(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN, ROLE_SEKUM])?;
    let (email, stored_names): (String, Vec<String>) = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let row: Option<(i64, String, Option<i64>, Option<i64>)> = tx
            .query_row(
                "SELECT user_id, email, foto_file_id, cv_file_id FROM pendaftar WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .optional()
            .map_err(db_err)?;
        let Some((uid, email, foto_id, cv_id)) = row else {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        };

        let mut file_ids = Vec::new();
        if let Some(fid) = foto_id {
            file_ids.push(fid);
        }
        if let Some(cid) = cv_id {
            file_ids.push(cid);
        }
        let mut stored_names = Vec::new();
        for fid in &file_ids {
            if let Some(name) = tx
                .query_row("SELECT stored_name FROM files WHERE id = ?1", params![fid], |r| r.get::<_, String>(0))
                .optional()
                .map_err(db_err)?
            {
                stored_names.push(name);
            }
        }

        tx.execute("DELETE FROM pendaftar WHERE id = ?1", params![id])
            .map_err(db_err)?;
        tx.execute("DELETE FROM sessions WHERE user_id = ?1", params![uid])
            .map_err(db_err)?;
        tx.execute("DELETE FROM users WHERE id = ?1", params![uid])
            .map_err(db_err)?;
        for fid in file_ids {
            tx.execute("DELETE FROM files WHERE id = ?1", params![fid])
                .map_err(db_err)?;
        }
        tx.commit().map_err(db_err)?;
        (email, stored_names)
    };
    for name in stored_names {
        let _ = std::fs::remove_file(format!("{}/{}", state.upload_dir, name));
    }
    state.db.audit(Some(auth.id), "pendaftar.delete", "pendaftar", id, &email);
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

    async fn login_admin(app: &Router) -> String {
        let req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::json!({
                    "email": "admin@risti.local",
                    "password": crate::auth::TEMP_ADMIN_PASSWORD,
                })
                .to_string(),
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

    fn multipart_berkas(jenis: &str, filename: &str, mime: &str, content: &[u8]) -> (String, Vec<u8>) {
        let boundary = "----RistiOprecTestBoundary";
        let mut body = Vec::new();
        body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"jenis\"\r\n\r\n{jenis}\r\n").as_bytes(),
        );
        body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes(),
        );
        body.extend_from_slice(content);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={boundary}"), body)
    }

    #[tokio::test]
    async fn oprec_full_flow_isolation_and_transactional_delete() {
        let tmp = std::env::temp_dir().join(format!("risti-oprec-test-{}", epoch_seconds()));
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);

        // 1. Closed by default -> POST /api/pendaftaran returns 403
        let (st_closed, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftaran")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"nama_lengkap":"Ayu","email":"ayu@ung.ac.id","password":"password123","password_confirmation":"password123","nim":"531424001","jurusan":"TI","no_hp":"0812345678","alasan_bergabung":"Ingin belajar riset dan teknologi."}"#))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_closed, StatusCode::FORBIDDEN);

        // 2. Admin opens recruitment window
        let admin_token = login_admin(&app).await;
        let (st_open, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    "/api/admin/organisasi/profil",
                    &admin_token,
                    r#"{"pendaftaran_dibuka":"2020-01-01","pendaftaran_ditutup":"2099-12-31"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_open, StatusCode::OK);

        let (st_status, status_body) = read_json(
            app.clone()
                .oneshot(Request::get("/api/pendaftaran/status").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_status, StatusCode::OK);
        assert_eq!(status_body["pendaftaran_buka"], true);

        // 3. Password mismatch -> 400
        let (st_mismatch, mismatch_body) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftaran")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"nama_lengkap":"Ayu Putri","email":"ayu@ung.ac.id","password":"password123","password_confirmation":"wrong","nim":"531424001","jurusan":"TI","no_hp":"0812345678","alasan_bergabung":"Ingin belajar riset dan teknologi."}"#))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_mismatch, StatusCode::BAD_REQUEST);
        assert!(mismatch_body["fields"].as_array().unwrap().contains(&Value::from("password_confirmation")));

        // 4. Valid registration -> 201 + auto-login Bearer token
        let (st_reg, reg_body) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftaran")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"nama_lengkap":"Ayu Putri","email":"ayu@ung.ac.id","password":"password123","password_confirmation":"password123","nim":"531424001","jurusan":"Teknik Informatika","no_hp":"0812345678","alasan_bergabung":"Ingin belajar riset dan teknologi bersama RisTI."}"#))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_reg, StatusCode::CREATED);
        let pendaftar_token = reg_body["token"].as_str().unwrap().to_string();
        let pendaftar_id = reg_body["pendaftar"]["id"].as_i64().unwrap();
        assert_eq!(reg_body["user"]["role"], "pendaftar");

        // 5. Security isolation: pendaftar token MUST get 403 on all /api/admin/* endpoints
        for endpoint in ["/api/admin/dashboard", "/api/admin/proker", "/api/admin/kas", "/api/admin/files", "/api/admin/pendaftar"] {
            let (st_iso, _) = read_json(
                app.clone()
                    .oneshot(authed("GET", endpoint, &pendaftar_token, ""))
                    .await
                    .unwrap(),
            )
            .await;
            assert_eq!(st_iso, StatusCode::FORBIDDEN, "expected 403 on {endpoint}");
        }
        // Admin token gets 403 on pendaftar portal
        let (st_adm_portal, _) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/pendaftar/dashboard", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_adm_portal, StatusCode::FORBIDDEN);

        // 6. Dashboard completion: 5/7 = 71%, missing Foto & CV
        let (st_dash, dash) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/pendaftar/dashboard", &pendaftar_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_dash, StatusCode::OK);
        assert_eq!(dash["kelengkapan_persen"], 71);
        assert_eq!(dash["belum_lengkap"], serde_json::json!(["Foto", "CV"]));

        // 7. Wrong file type for CV (png) -> 400
        let (ct_bad, body_bad) = multipart_berkas("cv", "not_pdf.png", "image/png", b"PNG");
        let (st_bad_file, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftar/berkas")
                        .header("authorization", format!("Bearer {pendaftar_token}"))
                        .header("content-type", ct_bad)
                        .body(Body::from(body_bad))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bad_file, StatusCode::BAD_REQUEST);

        // 8. Upload valid Foto & CV -> 100% completion + downloadable + private from /api/media/{id}
        let (ct_foto, body_foto) = multipart_berkas("foto", "avatar.png", "image/png", &[0x89, b'P', b'N', b'G', 1, 2]);
        let (st_foto, foto_resp) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftar/berkas")
                        .header("authorization", format!("Bearer {pendaftar_token}"))
                        .header("content-type", ct_foto)
                        .body(Body::from(body_foto))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_foto, StatusCode::OK);
        let foto_fid = foto_resp["file"]["id"].as_i64().unwrap();
        let res_priv = app
            .clone()
            .oneshot(Request::get(format!("/api/media/{foto_fid}")).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res_priv.status(), StatusCode::NOT_FOUND);

        let (ct_cv, body_cv) = multipart_berkas("cv", "cv.pdf", "application/pdf", b"%PDF-1.4\n");
        let (st_cv, cv_resp) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftar/berkas")
                        .header("authorization", format!("Bearer {pendaftar_token}"))
                        .header("content-type", ct_cv)
                        .body(Body::from(body_cv))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_cv, StatusCode::OK);
        assert_eq!(cv_resp["pendaftar"]["kelengkapan_persen"], 100);
        assert!(cv_resp["pendaftar"]["belum_lengkap"].as_array().unwrap().is_empty());

        let res_dl = app
            .clone()
            .oneshot(authed("GET", "/api/pendaftar/berkas/cv", &pendaftar_token, ""))
            .await
            .unwrap();
        assert_eq!(res_dl.status(), StatusCode::OK);

        // 9. Admin reviews & updates status -> diterima
        let (st_upd, upd_body) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/pendaftar/{pendaftar_id}/status"),
                    &admin_token,
                    r#"{"status":"diterima"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_upd, StatusCode::OK);
        assert_eq!(upd_body["status"], "diterima");

        let (st_adm_cv, _) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/admin/pendaftar/{pendaftar_id}/berkas/cv"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_adm_cv, StatusCode::OK);

        // 10. Transactional delete removes pendaftar, user, sessions, and files
        let (st_del, _) = read_json(
            app.clone()
                .oneshot(authed("DELETE", &format!("/api/admin/pendaftar/{pendaftar_id}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_del, StatusCode::OK);

        let (st_after_del, _) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/pendaftar/dashboard", &pendaftar_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_after_del, StatusCode::UNAUTHORIZED);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn pendaftar_change_password_and_logout() {
        let tmp = std::env::temp_dir().join(format!("risti-oprec-auth-{}", epoch_seconds()));
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_admin(&app).await;
        let _ = app
            .clone()
            .oneshot(authed(
                "PATCH",
                "/api/admin/organisasi/profil",
                &admin_token,
                r#"{"pendaftaran_dibuka":"2020-01-01","pendaftaran_ditutup":"2099-12-31"}"#,
            ))
            .await
            .unwrap();

        let (st_reg, reg_body) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/pendaftaran")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"nama_lengkap":"Budi Santoso","email":"budi@ung.ac.id","password":"password123","password_confirmation":"password123","nim":"531424099","jurusan":"SI","no_hp":"0812345679","alasan_bergabung":"Ingin berkontribusi di organisasi."}"#))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_reg, StatusCode::CREATED);
        let token = reg_body["token"].as_str().unwrap().to_string();

        let (st_cp, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/pendaftar/change-password",
                    &token,
                    r#"{"current_password":"password123","new_password":"newpassword123"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_cp, StatusCode::OK);

        // Old token invalidated
        let (st_old, _) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/pendaftar/dashboard", &token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_old, StatusCode::UNAUTHORIZED);

        // Re-login works with new password, then logout invalidates
        let (_, relogin) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/auth/login")
                        .header("content-type", "application/json")
                        .body(Body::from(r#"{"email":"budi@ung.ac.id","password":"newpassword123"}"#))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        let token2 = relogin["token"].as_str().unwrap().to_string();

        let (st_out, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/pendaftar/logout", &token2, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_out, StatusCode::OK);

        let (st_after_out, _) = read_json(
            app.oneshot(authed("GET", "/api/pendaftar/dashboard", &token2, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_after_out, StatusCode::UNAUTHORIZED);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
