//! Admin API (Fase 0 + Fase 4): auth, user management, shared proker &
//! kegiatan, file upload/download, and the dashboard.
//!
//! All routes live under `/api/admin/...` and require a Bearer session
//! token (see `auth.rs`), except `POST /api/admin/auth/login`.
//! Amounts are integer rupiah; dates are `YYYY-MM-DD` text.

use axum::body::Body;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use rusqlite::{Row, params};
use serde::{Deserialize, Serialize};

use crate::auth::{
    AuthUser, LearnerAuth, ROLE_ADMIN, ROLES, hash_password, new_session_token, require_roles,
    verify_password,
};
use crate::common::{
    ApiResult, Pagination, clean, db_err, epoch_seconds, err_response, hex_token, is_valid_email,
    sanitize_upload_name, valid_date, valid_month, valid_time,
};
use crate::data::InquiryRecord;
use crate::routes::AppState;

pub const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;
const ALLOWED_EXTENSIONS: [&str; 8] = ["pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "csv"];

pub fn admin_router() -> Router<AppState> {
    Router::new()
        // Auth & users
        .route("/api/admin/auth/register", post(register_user))
        .route("/api/admin/auth/login", post(login))
        .route("/api/admin/auth/logout", post(logout))
        .route("/api/admin/auth/me", get(me))
        .route("/api/admin/auth/change-password", post(change_password))
        .route("/api/admin/users", get(list_users))
        .route("/api/admin/users/{id}", axum::routing::patch(patch_user))
        .route("/api/admin/inquiries", get(list_inquiries))
        // Shared proker & kegiatan
        .route("/api/admin/proker", get(list_proker).post(create_proker))
        .route(
            "/api/admin/proker/{id}",
            get(get_proker).patch(patch_proker).delete(delete_proker),
        )
        .route("/api/admin/kegiatan", get(list_kegiatan).post(create_kegiatan))
        .route(
            "/api/admin/kegiatan/{id}",
            get(get_kegiatan).patch(patch_kegiatan).delete(delete_kegiatan),
        )
        .route("/api/admin/jadwal", get(list_jadwal))
        // Files
        .route("/api/admin/files", post(upload_file).get(list_files))
        .route("/api/admin/files/{id}", get(download_file))
        // Dashboard
        .route("/api/admin/dashboard", get(dashboard))
        .route("/api/admin/dashboard/kalender", get(dashboard_kalender))
        // Sekum + Bendum + Organisasi + Oprec + E-Learning modules
        .merge(crate::sekum::sekum_router())
        .merge(crate::bendum::bendum_router())
        .merge(crate::organisasi::admin_organisasi_router())
        .merge(crate::oprec::admin_oprec_router())
        .merge(crate::elearning::admin_elearning_router())
}

// ---------------------------------------------------------------------------
// Users & auth
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct UserOut {
    pub id: i64,
    pub name: String,
    pub email: String,
    pub role: String,
    pub active: bool,
    pub created_at: i64,
}

fn user_from_row(row: &Row) -> rusqlite::Result<UserOut> {
    Ok(UserOut {
        id: row.get("id")?,
        name: row.get("name")?,
        email: row.get("email")?,
        role: row.get("role")?,
        active: row.get::<_, i64>("active")? == 1,
        created_at: row.get("created_at")?,
    })
}

#[derive(Debug, Deserialize)]
pub struct RegisterInput {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub role: String,
}

async fn register_user(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<RegisterInput>,
) -> ApiResult<(StatusCode, Json<UserOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let name = clean(&input.name, 100);
    let email = input.email.trim().to_lowercase();
    let role = input.role.trim().to_lowercase();
    let mut invalid = Vec::new();
    if !(2..=100).contains(&name.chars().count()) {
        invalid.push("name".to_string());
    }
    if !is_valid_email(&email) {
        invalid.push("email".to_string());
    }
    if input.password.len() < 8 || input.password.len() > 72 {
        invalid.push("password".to_string());
    }
    if !ROLES.contains(&role.as_str()) {
        invalid.push("role".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid user fields. Name 2-100 chars, valid email, password 8-72 chars, role must be admin, sekum, bendum, ketua, or anggota.",
            invalid,
        ));
    }
    let hash = hash_password(&input.password).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to hash password.", vec![])
    })?;
    let now = epoch_seconds() as i64;
    let user = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)",
            params![name, email, hash, role, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, name, email, role, active, created_at FROM users WHERE id = ?1",
            params![id],
            user_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "user.register", "user", user.id, &format!("email={} role={}", user.email, user.role));
    Ok((StatusCode::CREATED, Json(user)))
}

#[derive(Debug, Deserialize)]
pub struct LoginInput {
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub password: String,
}

#[derive(Debug, Serialize)]
pub struct LoginOut {
    pub token: String,
    pub expires_at: i64,
    pub user: UserOut,
}

const MAX_LOGIN_FAILURES: u32 = 10;
const LOGIN_WINDOW_SECS: u64 = 300;
const MAX_TRACKED_LOGIN_EMAILS: usize = 1000;

fn record_login_failure(state: &AppState, email: &str, now: u64) {
    let mut failures = state.login_failures.lock().unwrap_or_else(|e| e.into_inner());
    if failures.len() >= MAX_TRACKED_LOGIN_EMAILS {
        failures.retain(|_, (_, start)| now.saturating_sub(*start) < LOGIN_WINDOW_SECS);
        if failures.len() >= MAX_TRACKED_LOGIN_EMAILS && !failures.contains_key(email) {
            failures.clear();
        }
    }
    failures
        .entry(email.to_string())
        .and_modify(|(count, start)| {
            if now.saturating_sub(*start) >= LOGIN_WINDOW_SECS {
                *count = 1;
                *start = now;
            } else {
                *count = count.saturating_add(1);
            }
        })
        .or_insert((1, now));
}

async fn login(
    State(state): State<AppState>,
    Json(input): Json<LoginInput>,
) -> ApiResult<Json<LoginOut>> {
    let email = input.email.trim().to_lowercase();
    let now_u64 = epoch_seconds();
    {
        let mut failures = state.login_failures.lock().unwrap_or_else(|e| e.into_inner());
        if let Some((count, start)) = failures.get(&email).copied() {
            if now_u64.saturating_sub(start) >= LOGIN_WINDOW_SECS {
                failures.remove(&email);
            } else if count >= MAX_LOGIN_FAILURES {
                return Err(err_response(
                    StatusCode::TOO_MANY_REQUESTS,
                    "Terlalu banyak percobaan login gagal. Coba lagi beberapa menit.",
                    vec![],
                ));
            }
        }
    }
    let denied = || {
        err_response(
            StatusCode::UNAUTHORIZED,
            "Invalid email or password.",
            vec![],
        )
    };
    let row_res = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT id, name, email, role, active, created_at, password_hash FROM users WHERE email = ?1 AND active = 1",
            params![email],
            |row| Ok((user_from_row(row)?, row.get::<_, String>("password_hash")?)),
        )
    };
    let (user, hash) = match row_res {
        Ok(pair) => pair,
        Err(_) => {
            record_login_failure(&state, &email, now_u64);
            return Err(denied());
        }
    };
    if !verify_password(&input.password, &hash) {
        record_login_failure(&state, &email, now_u64);
        return Err(denied());
    }
    state
        .login_failures
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&email);
    let token = new_session_token();
    let now = now_u64 as i64;
    let expires_at = now + crate::auth::SESSION_TTL_SECS as i64;
    {
        let conn = state.db.lock();
        conn.execute("DELETE FROM sessions WHERE expires_at <= ?1", params![now])
            .map_err(db_err)?;
        conn.execute(
            "INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![token, user.id, expires_at, now],
        )
        .map_err(db_err)?;
    }
    Ok(Json(LoginOut {
        token,
        expires_at,
        user,
    }))
}

async fn logout(
    auth: LearnerAuth,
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

async fn me(auth: AuthUser, State(state): State<AppState>) -> ApiResult<Json<UserOut>> {
    let conn = state.db.lock();
    let user = conn
        .query_row(
            "SELECT id, name, email, role, active, created_at FROM users WHERE id = ?1",
            params![auth.id],
            user_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(user))
}

#[derive(Debug, Deserialize)]
pub struct ChangePasswordInput {
    #[serde(default)]
    pub current_password: String,
    #[serde(default)]
    pub new_password: String,
}

async fn change_password(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<ChangePasswordInput>,
) -> ApiResult<Json<serde_json::Value>> {
    if input.new_password.len() < 8 || input.new_password.len() > 72 {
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
            |row| row.get(0),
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
        // Invalidate all other sessions so a leaked token stops working.
        let _ = conn.execute(
            "DELETE FROM sessions WHERE user_id = ?1",
            params![auth.id],
        );
    }
    state.db.audit(Some(auth.id), "user.change_password", "user", auth.id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Deserialize, Default)]
pub struct UserFilter {
    #[serde(default)]
    pub role: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_users(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<UserFilter>,
) -> ApiResult<Json<Vec<UserOut>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let q = filter.q.trim().to_lowercase();
    let role = filter.role.trim().to_lowercase();
    let users = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, name, email, role, active, created_at FROM users WHERE (?1 = '' OR role = ?1) AND (?2 = '' OR lower(name) LIKE '%' || ?2 || '%' OR lower(email) LIKE '%' || ?2 || '%') ORDER BY id LIMIT ?3 OFFSET ?4",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![role, q, filter.page.limit(), filter.page.offset()], user_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(users))
}

/// Admissions inquiries, persisted in SQLite since schema v2.
/// Admin only — these contain personal contact details, so there is
/// deliberately no public list endpoint.
async fn list_inquiries(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<InquiryRecord>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT id, name, email, level, program, message, created_at_epoch_s FROM inquiries ORDER BY id DESC LIMIT ?1 OFFSET ?2",
        )
        .map_err(db_err)?;
    let rows = stmt
        .query_map(params![page.limit(), page.offset()], |row| {
            Ok(InquiryRecord {
                id: row.get::<_, i64>(0)? as u64,
                name: row.get(1)?,
                email: row.get(2)?,
                level: row.get(3)?,
                program: row.get(4)?,
                message: row.get(5)?,
                created_at_epoch_s: row.get::<_, i64>(6)? as u64,
            })
        })
        .map_err(db_err)?;
    let items = rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchUserInput {
    pub role: Option<String>,
    pub active: Option<bool>,
}

async fn patch_user(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PatchUserInput>,
) -> ApiResult<Json<UserOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    if id == auth.id {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "You cannot change your own role or active status.",
            vec![],
        ));
    }
    let mut invalid = Vec::new();
    if let Some(role) = &input.role
        && !ROLES.contains(&role.trim().to_lowercase().as_str())
    {
        invalid.push("role".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid role.", invalid));
    }
    let user = {
        let conn = state.db.lock();
        if let Some(role) = &input.role {
            conn.execute(
                "UPDATE users SET role = ?1, updated_at = ?2 WHERE id = ?3",
                params![role.trim().to_lowercase(), epoch_seconds() as i64, id],
            )
            .map_err(db_err)?;
        }
        if let Some(active) = input.active {
            conn.execute(
                "UPDATE users SET active = ?1, updated_at = ?2 WHERE id = ?3",
                params![if active { 1 } else { 0 }, epoch_seconds() as i64, id],
            )
            .map_err(db_err)?;
        }
        conn.query_row(
            "SELECT id, name, email, role, active, created_at FROM users WHERE id = ?1",
            params![id],
            user_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "user.patch", "user", id, &format!("role={:?} active={:?}", input.role, input.active));
    Ok(Json(user))
}

// ---------------------------------------------------------------------------
// Proker & kegiatan (shared by Sekum and Bendum)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct ProkerOut {
    pub id: i64,
    pub nama: String,
    pub deskripsi: String,
    pub penanggung_jawab: String,
    pub periode: String,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn proker_from_row(row: &Row) -> rusqlite::Result<ProkerOut> {
    Ok(ProkerOut {
        id: row.get("id")?,
        nama: row.get("nama")?,
        deskripsi: row.get("deskripsi")?,
        penanggung_jawab: row.get("penanggung_jawab")?,
        periode: row.get("periode")?,
        status: row.get("status")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

const PROKER_STATUSES: [&str; 4] = ["rencana", "berjalan", "selesai", "batal"];
const KEGIATAN_STATUSES: [&str; 4] = ["rencana", "berjalan", "selesai", "batal"];

#[derive(Debug, Deserialize, Default)]
pub struct ProkerInput {
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub deskripsi: String,
    #[serde(default)]
    pub penanggung_jawab: String,
    #[serde(default)]
    pub periode: String,
    #[serde(default)]
    pub status: String,
}

type ProkerFields = (String, String, String, String, String);

fn validate_proker(input: &ProkerInput, is_create: bool) -> ApiResult<ProkerFields> {
    let nama = clean(&input.nama, 120);
    let deskripsi = clean(&input.deskripsi, 2000);
    let pj = clean(&input.penanggung_jawab, 120);
    let periode = clean(&input.periode, 60);
    let status = input.status.trim().to_lowercase();
    let mut invalid = Vec::new();
    if is_create && !(2..=120).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if !status.is_empty() && !PROKER_STATUSES.contains(&status.as_str()) {
        invalid.push("status".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid proker fields.", invalid));
    }
    Ok((nama, deskripsi, pj, periode, if status.is_empty() { "rencana".to_string() } else { status }))
}

async fn create_proker(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<ProkerInput>,
) -> ApiResult<(StatusCode, Json<ProkerOut>)> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    let (nama, deskripsi, pj, periode, status) = validate_proker(&input, true)?;
    let now = epoch_seconds() as i64;
    let proker = {
        let conn = state.db.lock();
        conn.execute(
            "INSERT INTO proker (nama, deskripsi, penanggung_jawab, periode, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![nama, deskripsi, pj, periode, status, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, nama, deskripsi, penanggung_jawab, periode, status, created_at, updated_at FROM proker WHERE id = ?1",
            params![id],
            proker_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "proker.create", "proker", proker.id, &proker.nama);
    Ok((StatusCode::CREATED, Json(proker)))
}

#[derive(Debug, Deserialize, Default)]
pub struct ProkerFilter {
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_proker(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<ProkerFilter>,
) -> ApiResult<Json<Vec<ProkerOut>>> {
    let q = filter.q.trim().to_lowercase();
    let status = filter.status.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, nama, deskripsi, penanggung_jawab, periode, status, created_at, updated_at FROM proker WHERE (?1 = '' OR status = ?1) AND (?2 = '' OR lower(nama) LIKE '%' || ?2 || '%' OR lower(penanggung_jawab) LIKE '%' || ?2 || '%') ORDER BY id DESC LIMIT ?3 OFFSET ?4",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![status, q, filter.page.limit(), filter.page.offset()], proker_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_proker(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<ProkerOut>> {
    let conn = state.db.lock();
    let proker = conn
        .query_row(
            "SELECT id, nama, deskripsi, penanggung_jawab, periode, status, created_at, updated_at FROM proker WHERE id = ?1",
            params![id],
            proker_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(proker))
}

async fn patch_proker(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<ProkerInput>,
) -> ApiResult<Json<ProkerOut>> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    let (nama, deskripsi, pj, periode, status) = validate_proker(&input, false)?;
    let proker = {
        let conn = state.db.lock();
        if !nama.is_empty() {
            conn.execute("UPDATE proker SET nama = ?1 WHERE id = ?2", params![nama, id]).map_err(db_err)?;
        }
        if !deskripsi.is_empty() {
            conn.execute("UPDATE proker SET deskripsi = ?1 WHERE id = ?2", params![deskripsi, id]).map_err(db_err)?;
        }
        if !pj.is_empty() {
            conn.execute("UPDATE proker SET penanggung_jawab = ?1 WHERE id = ?2", params![pj, id]).map_err(db_err)?;
        }
        if !periode.is_empty() {
            conn.execute("UPDATE proker SET periode = ?1 WHERE id = ?2", params![periode, id]).map_err(db_err)?;
        }
        if !status.is_empty() {
            conn.execute(
                "UPDATE proker SET status = ?1, updated_at = ?2 WHERE id = ?3",
                params![status, epoch_seconds() as i64, id],
            )
            .map_err(db_err)?;
        } else {
            conn.execute(
                "UPDATE proker SET updated_at = ?1 WHERE id = ?2",
                params![epoch_seconds() as i64, id],
            )
            .map_err(db_err)?;
        }
        conn.query_row(
            "SELECT id, nama, deskripsi, penanggung_jawab, periode, status, created_at, updated_at FROM proker WHERE id = ?1",
            params![id],
            proker_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "proker.patch", "proker", id, &proker.nama);
    Ok(Json(proker))
}

async fn delete_proker(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    {
        let conn = state.db.lock();
        let linked: i64 = conn
            .query_row(
                "SELECT (SELECT COUNT(*) FROM kegiatan WHERE proker_id = ?1) + (SELECT COUNT(*) FROM rab WHERE proker_id = ?1) + (SELECT COUNT(*) FROM kas_transaksi WHERE proker_id = ?1)",
                params![id],
                |row| row.get(0),
            )
            .map_err(db_err)?;
        if linked > 0 {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Proker cannot be deleted: it still has kegiatan, RAB, or kas transactions linked to it.",
                vec![],
            ));
        }
        let changed = conn
            .execute("DELETE FROM proker WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "proker.delete", "proker", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Serialize)]
pub struct KegiatanOut {
    pub id: i64,
    pub proker_id: Option<i64>,
    pub nama: String,
    pub tanggal: String,
    pub jam_mulai: String,
    pub jam_selesai: String,
    pub lokasi: String,
    pub penanggung_jawab: String,
    pub deskripsi: String,
    pub status: String,
    pub created_at: i64,
    pub updated_at: i64,
}

fn kegiatan_from_row(row: &Row) -> rusqlite::Result<KegiatanOut> {
    Ok(KegiatanOut {
        id: row.get("id")?,
        proker_id: row.get("proker_id")?,
        nama: row.get("nama")?,
        tanggal: row.get("tanggal")?,
        jam_mulai: row.get("jam_mulai")?,
        jam_selesai: row.get("jam_selesai")?,
        lokasi: row.get("lokasi")?,
        penanggung_jawab: row.get("penanggung_jawab")?,
        deskripsi: row.get("deskripsi")?,
        status: row.get("status")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Deserialize, Default)]
pub struct KegiatanInput {
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub nama: String,
    #[serde(default)]
    pub tanggal: String,
    #[serde(default)]
    pub jam_mulai: String,
    #[serde(default)]
    pub jam_selesai: String,
    #[serde(default)]
    pub lokasi: String,
    #[serde(default)]
    pub penanggung_jawab: String,
    #[serde(default)]
    pub deskripsi: String,
    #[serde(default)]
    pub status: String,
}

async fn create_kegiatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<KegiatanInput>,
) -> ApiResult<(StatusCode, Json<KegiatanOut>)> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    let nama = clean(&input.nama, 200);
    let mut invalid = Vec::new();
    if !(2..=200).contains(&nama.chars().count()) {
        invalid.push("nama".to_string());
    }
    if !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !valid_time(&input.jam_mulai) {
        invalid.push("jam_mulai".to_string());
    }
    if !valid_time(&input.jam_selesai) {
        invalid.push("jam_selesai".to_string());
    }
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !KEGIATAN_STATUSES.contains(&status.as_str()) {
        invalid.push("status".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid kegiatan fields. Tanggal must be YYYY-MM-DD.", invalid));
    }
    let now = epoch_seconds() as i64;
    let kegiatan = {
        let conn = state.db.lock();
        if let Some(pid) = input.proker_id {
            conn.query_row("SELECT id FROM proker WHERE id = ?1", params![pid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "proker_id does not exist.", vec!["proker_id".to_string()]))?;
        }
        conn.execute(
            "INSERT INTO kegiatan (proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)",
            params![input.proker_id, nama, input.tanggal.trim(), input.jam_mulai.trim(), input.jam_selesai.trim(), clean(&input.lokasi, 200), clean(&input.penanggung_jawab, 120), clean(&input.deskripsi, 2000), if status.is_empty() { "rencana".to_string() } else { status }, now],
        )
        .map_err(db_err)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE id = ?1",
            params![id],
            kegiatan_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "kegiatan.create", "kegiatan", kegiatan.id, &kegiatan.nama);
    Ok((StatusCode::CREATED, Json(kegiatan)))
}

#[derive(Debug, Deserialize, Default)]
pub struct KegiatanFilter {
    #[serde(default, deserialize_with = "crate::common::deserialize_opt_i64")]
    pub proker_id: Option<i64>,
    #[serde(default)]
    pub dari: String,
    #[serde(default)]
    pub sampai: String,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_kegiatan(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KegiatanFilter>,
) -> ApiResult<Json<Vec<KegiatanOut>>> {
    let q = filter.q.trim().to_lowercase();
    let status = filter.status.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE (?1 IS NULL OR proker_id = ?1) AND (?2 = '' OR tanggal >= ?2) AND (?3 = '' OR tanggal <= ?3) AND (?4 = '' OR status = ?4) AND (?5 = '' OR lower(nama) LIKE '%' || ?5 || '%' OR lower(lokasi) LIKE '%' || ?5 || '%') ORDER BY tanggal, jam_mulai LIMIT ?6 OFFSET ?7",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(
                params![filter.proker_id, filter.dari.trim(), filter.sampai.trim(), status, q, filter.page.limit(), filter.page.offset()],
                kegiatan_from_row,
            )
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

async fn get_kegiatan(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<KegiatanOut>> {
    let conn = state.db.lock();
    let item = conn
        .query_row(
            "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE id = ?1",
            params![id],
            kegiatan_from_row,
        )
        .map_err(db_err)?;
    Ok(Json(item))
}

async fn patch_kegiatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<KegiatanInput>,
) -> ApiResult<Json<KegiatanOut>> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    let mut invalid = Vec::new();
    if !input.tanggal.is_empty() && !valid_date(&input.tanggal) {
        invalid.push("tanggal".to_string());
    }
    if !valid_time(&input.jam_mulai) {
        invalid.push("jam_mulai".to_string());
    }
    if !valid_time(&input.jam_selesai) {
        invalid.push("jam_selesai".to_string());
    }
    let status = input.status.trim().to_lowercase();
    if !status.is_empty() && !KEGIATAN_STATUSES.contains(&status.as_str()) {
        invalid.push("status".to_string());
    }
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Invalid kegiatan fields.", invalid));
    }
    let item = {
        let conn = state.db.lock();
        if let Some(pid) = input.proker_id {
            conn.query_row("SELECT id FROM proker WHERE id = ?1", params![pid], |r| r.get::<_, i64>(0))
                .map_err(|_| err_response(StatusCode::BAD_REQUEST, "proker_id does not exist.", vec!["proker_id".to_string()]))?;
            conn.execute("UPDATE kegiatan SET proker_id = ?1 WHERE id = ?2", params![pid, id]).map_err(db_err)?;
        }
        if !input.nama.trim().is_empty() {
            conn.execute("UPDATE kegiatan SET nama = ?1 WHERE id = ?2", params![clean(&input.nama, 200), id]).map_err(db_err)?;
        }
        if !input.tanggal.is_empty() {
            conn.execute("UPDATE kegiatan SET tanggal = ?1 WHERE id = ?2", params![input.tanggal.trim(), id]).map_err(db_err)?;
        }
        if !input.jam_mulai.is_empty() {
            conn.execute("UPDATE kegiatan SET jam_mulai = ?1 WHERE id = ?2", params![input.jam_mulai.trim(), id]).map_err(db_err)?;
        }
        if !input.jam_selesai.is_empty() {
            conn.execute("UPDATE kegiatan SET jam_selesai = ?1 WHERE id = ?2", params![input.jam_selesai.trim(), id]).map_err(db_err)?;
        }
        if !input.lokasi.is_empty() {
            conn.execute("UPDATE kegiatan SET lokasi = ?1 WHERE id = ?2", params![clean(&input.lokasi, 200), id]).map_err(db_err)?;
        }
        if !input.penanggung_jawab.is_empty() {
            conn.execute("UPDATE kegiatan SET penanggung_jawab = ?1 WHERE id = ?2", params![clean(&input.penanggung_jawab, 120), id]).map_err(db_err)?;
        }
        if !input.deskripsi.is_empty() {
            conn.execute("UPDATE kegiatan SET deskripsi = ?1 WHERE id = ?2", params![clean(&input.deskripsi, 2000), id]).map_err(db_err)?;
        }
        if !status.is_empty() {
            conn.execute("UPDATE kegiatan SET status = ?1 WHERE id = ?2", params![status, id]).map_err(db_err)?;
        }
        conn.execute("UPDATE kegiatan SET updated_at = ?1 WHERE id = ?2", params![epoch_seconds() as i64, id]).map_err(db_err)?;
        conn.query_row(
            "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE id = ?1",
            params![id],
            kegiatan_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "kegiatan.patch", "kegiatan", id, &item.nama);
    Ok(Json(item))
}

async fn delete_kegiatan(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<serde_json::Value>> {
    require_roles(&auth, &[ROLE_ADMIN, crate::auth::ROLE_SEKUM])?;
    {
        let conn = state.db.lock();
        let linked: i64 = conn
            .query_row("SELECT COUNT(*) FROM absensi WHERE kegiatan_id = ?1", params![id], |row| row.get(0))
            .map_err(db_err)?;
        if linked > 0 {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Kegiatan cannot be deleted: it still has absensi records.",
                vec![],
            ));
        }
        let changed = conn.execute("DELETE FROM kegiatan WHERE id = ?1", params![id]).map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "kegiatan.delete", "kegiatan", id, "");
    Ok(Json(serde_json::json!({ "ok": true })))
}

#[derive(Debug, Deserialize, Default)]
pub struct JadwalFilter {
    #[serde(default)]
    pub dari: String,
    #[serde(default)]
    pub sampai: String,
}

async fn list_jadwal(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<JadwalFilter>,
) -> ApiResult<Json<Vec<KegiatanOut>>> {
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE (?1 = '' OR tanggal >= ?1) AND (?2 = '' OR tanggal <= ?2) ORDER BY tanggal, jam_mulai LIMIT 200",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![filter.dari.trim(), filter.sampai.trim()], kegiatan_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

// ---------------------------------------------------------------------------
// Files (upload / download)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct FileOut {
    pub id: i64,
    pub original_name: String,
    pub stored_name: String,
    pub size_bytes: i64,
    pub mime: String,
    pub visibility: String,
    pub entity_type: String,
    pub entity_id: i64,
    pub uploaded_by: i64,
    pub created_at: i64,
}

fn file_from_row(row: &Row) -> rusqlite::Result<FileOut> {
    Ok(FileOut {
        id: row.get("id")?,
        original_name: row.get("original_name")?,
        stored_name: row.get("stored_name")?,
        size_bytes: row.get("size_bytes")?,
        mime: row.get("mime")?,
        visibility: row.get("visibility")?,
        entity_type: row.get("entity_type")?,
        entity_id: row.get("entity_id")?,
        uploaded_by: row.get("uploaded_by")?,
        created_at: row.get("created_at")?,
    })
}

fn upload_dir(state: &AppState) -> String {
    state.upload_dir.clone()
}

/// POST /api/admin/files — multipart upload, one `file` field plus optional
/// text fields `visibility` (umum|keuangan), `entity_type`, `entity_id`.
/// Returns the stored file metadata; other endpoints reference `file_id`.
async fn upload_file(
    auth: AuthUser,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> ApiResult<(StatusCode, Json<FileOut>)> {
    let mut file_bytes: Option<(String, String, Vec<u8>)> = None;
    let mut visibility = "umum".to_string();
    let mut entity_type = String::new();
    let mut entity_id: i64 = 0;
    while let Some(field) = multipart.next_field().await.map_err(|_| {
        err_response(StatusCode::BAD_REQUEST, "Invalid multipart body.", vec![])
    })? {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "file" => {
                let original = sanitize_upload_name(field.file_name().unwrap_or("file"));
                let mime = field.content_type().map(str::to_string).unwrap_or_default();
                let bytes = field.bytes().await.map_err(|_| {
                    err_response(StatusCode::BAD_REQUEST, "Failed to read uploaded file.", vec![])
                })?;
                if bytes.len() > MAX_UPLOAD_BYTES {
                    return Err(err_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        format!("File exceeds the {} MB limit.", MAX_UPLOAD_BYTES / (1024 * 1024)),
                        vec!["file".to_string()],
                    ));
                }
                file_bytes = Some((original, mime, bytes.to_vec()));
            }
            "visibility" => {
                visibility = field.text().await.unwrap_or_default().trim().to_lowercase();
            }
            "entity_type" => {
                entity_type = clean(&field.text().await.unwrap_or_default(), 60);
            }
            "entity_id" => {
                entity_id = field.text().await.unwrap_or_default().trim().parse().unwrap_or(0);
            }
            _ => {}
        }
    }
    let Some((original, mime, bytes)) = file_bytes else {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "No file field in the upload.",
            vec!["file".to_string()],
        ));
    };
    if original.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Uploaded file has no name.", vec!["file".to_string()]));
    }
    let ext = original.rsplit('.').next().unwrap_or("").to_lowercase();
    if !ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "File type not allowed. Allowed: pdf, png, jpg, jpeg, webp, docx, xlsx, csv.",
            vec!["file".to_string()],
        ));
    }
    match visibility.as_str() {
        "keuangan" => {
            if !auth.can_access_finance() {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Only bendum, admin, or ketua can upload keuangan files.",
                    vec![],
                ));
            }
        }
        "publik" => {
            if !auth.can_manage_org() {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Only admin or sekum can upload publik files.",
                    vec![],
                ));
            }
            if !matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp") {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "Public media must be an image (png, jpg, jpeg, webp).",
                    vec!["file".to_string()],
                ));
            }
        }
        _ => {
            visibility = "umum".to_string();
        }
    }
    let stored_name = format!("{}.{}", hex_token(16), ext);
    let dir = upload_dir(&state);
    std::fs::create_dir_all(&dir).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to create upload directory.", vec![])
    })?;
    let path = format!("{dir}/{stored_name}");
    std::fs::write(&path, &bytes).map_err(|_| {
        err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to store uploaded file.", vec![])
    })?;
    let now = epoch_seconds() as i64;
    let file_res: ApiResult<FileOut> = (|| {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        tx.execute(
            "INSERT INTO files (original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![original, stored_name, bytes.len() as i64, mime, visibility, entity_type, entity_id, auth.id, now],
        )
        .map_err(db_err)?;
        let id = tx.last_insert_rowid();
        let row = tx
            .query_row(
                "SELECT id, original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at FROM files WHERE id = ?1",
                params![id],
                file_from_row,
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        Ok(row)
    })();
    let file = match file_res {
        Ok(f) => f,
        Err(e) => {
            let _ = std::fs::remove_file(&path);
            return Err(e);
        }
    };
    state.db.audit(Some(auth.id), "file.upload", "file", file.id, &format!("{} ({} bytes)", file.original_name, file.size_bytes));
    Ok((StatusCode::CREATED, Json(file)))
}

#[derive(Debug, Deserialize, Default)]
pub struct FileFilter {
    #[serde(default)]
    pub visibility: String,
    #[serde(default)]
    pub q: String,
    #[serde(flatten)]
    pub page: Pagination,
}

async fn list_files(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<FileFilter>,
) -> ApiResult<Json<Vec<FileOut>>> {
    let q = filter.q.trim().to_lowercase();
    let visibility = filter.visibility.trim().to_lowercase();
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at FROM files WHERE (?1 = '' OR visibility = ?1) AND (?2 = '' OR lower(original_name) LIKE '%' || ?2 || '%') ORDER BY id DESC LIMIT ?3 OFFSET ?4",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![visibility, q, filter.page.limit(), filter.page.offset()], file_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    // Finance files are only listed to finance roles; pendaftar files only to admin/sekum;
    // elearning files only to admin.
    let items = items
        .into_iter()
        .filter(|f| {
            (f.visibility != "keuangan" || auth.can_access_finance())
                && (f.visibility != "pendaftar" || auth.can_manage_org())
                && (f.visibility != "elearning" || auth.role == ROLE_ADMIN)
        })
        .collect();
    Ok(Json(items))
}

async fn download_file(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Response> {
    let file = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT id, original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at FROM files WHERE id = ?1",
            params![id],
            file_from_row,
        )
        .map_err(db_err)?
    };
    if file.visibility == "keuangan" && !auth.can_access_finance() {
        return Err(err_response(
            StatusCode::FORBIDDEN,
            "This file is restricted to bendum, admin, or ketua.",
            vec![],
        ));
    }
    if file.visibility == "pendaftar" && !auth.can_manage_org() {
        return Err(err_response(
            StatusCode::FORBIDDEN,
            "This file is restricted to admin or sekum.",
            vec![],
        ));
    }
    if file.visibility == "elearning" && auth.role != ROLE_ADMIN {
        return Err(err_response(
            StatusCode::FORBIDDEN,
            "This file is restricted to admin.",
            vec![],
        ));
    }
    let path = format!("{}/{}", upload_dir(&state), file.stored_name);
    let bytes = std::fs::read(&path).map_err(|_| {
        err_response(StatusCode::NOT_FOUND, "Stored file is missing from disk.", vec![])
    })?;
    let mime = if file.mime.is_empty() {
        "application/octet-stream".to_string()
    } else {
        file.mime.clone()
    };
    let response = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{}\"", file.original_name.replace('"', "")),
        )
        .body(Body::from(bytes))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build response.", vec![]))?;
    Ok(response)
}

// ---------------------------------------------------------------------------
// Dashboard (Fase 4)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct DashboardOut {
    pub saldo_kas: Option<i64>,
    pub total_masuk_aktif: Option<i64>,
    pub total_keluar_aktif: Option<i64>,
    pub proker_aktif: i64,
    pub kegiatan_mendatang: Vec<KegiatanOut>,
    pub transaksi_terbaru: Vec<crate::bendum::KasOut>,
    pub peringatan_anggaran: Vec<OverBudgetItem>,
    pub ofa: Option<OfaSummary>,
}

#[derive(Debug, Serialize)]
pub struct OverBudgetItem {
    pub rab_id: i64,
    pub rab_item_id: i64,
    pub proker_id: i64,
    pub uraian: String,
    pub anggaran: i64,
    pub realisasi: i64,
    pub selisih: i64,
}

#[derive(Debug, Serialize)]
pub struct OfaSummary {
    pub total_masuk: i64,
    pub total_dibagikan: i64,
    pub sisa: i64,
}

async fn dashboard(
    auth: AuthUser,
    State(state): State<AppState>,
) -> ApiResult<Json<DashboardOut>> {
    let finance = auth.can_access_finance();
    let today = Utc::now().date_naive().format("%Y-%m-%d").to_string();
    let (saldo, masuk, keluar, proker_aktif, upcoming, recent, over, ofa) = {
        let conn = state.db.lock();
        let (masuk, keluar): (i64, i64) = conn
            .query_row(
                "SELECT COALESCE(SUM(CASE WHEN jenis = 'masuk' THEN jumlah ELSE 0 END), 0), COALESCE(SUM(CASE WHEN jenis = 'keluar' THEN jumlah ELSE 0 END), 0) FROM kas_transaksi WHERE status = 'aktif'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .map_err(db_err)?;
        let proker_aktif: i64 = conn
            .query_row("SELECT COUNT(*) FROM proker WHERE status = 'berjalan'", [], |row| row.get(0))
            .map_err(db_err)?;
        let mut stmt = conn
            .prepare(
                "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE tanggal >= ?1 AND status IN ('rencana', 'berjalan') ORDER BY tanggal, jam_mulai LIMIT 10",
            )
            .map_err(db_err)?;
        let upcoming = stmt
            .query_map(params![today], kegiatan_from_row)
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        let recent = if finance {
            let mut stmt2 = conn
                .prepare(
                    "SELECT id, tanggal, jenis, jumlah, kategori, proker_id, rab_item_id, keterangan, bukti_file_id, status, batal_alasan, dibuat_oleh, created_at, updated_at FROM kas_transaksi WHERE status = 'aktif' ORDER BY tanggal DESC, id DESC LIMIT 10",
                )
                .map_err(db_err)?;
            stmt2
                .query_map([], crate::bendum::kas_from_row)
                .map_err(db_err)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(db_err)?
        } else {
            Vec::new()
        };
        let over = if finance {
            let mut stmt3 = conn
                .prepare(
                    "SELECT ri.rab_id, ri.id, r.proker_id, ri.uraian, ri.jumlah, COALESCE(SUM(k.jumlah), 0) AS realisasi FROM rab_item ri JOIN rab r ON r.id = ri.rab_id LEFT JOIN kas_transaksi k ON k.rab_item_id = ri.id AND k.status = 'aktif' AND k.jenis = 'keluar' GROUP BY ri.id HAVING realisasi > ri.jumlah",
                )
                .map_err(db_err)?;
            let rows = stmt3
                .query_map([], |row| {
                    let anggaran: i64 = row.get(4)?;
                    let realisasi: i64 = row.get(5)?;
                    Ok(OverBudgetItem {
                        rab_id: row.get(0)?,
                        rab_item_id: row.get(1)?,
                        proker_id: row.get(2)?,
                        uraian: row.get(3)?,
                        anggaran,
                        realisasi,
                        selisih: realisasi - anggaran,
                    })
                })
                .map_err(db_err)?;
            rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
        } else {
            Vec::new()
        };
        let ofa = if finance {
            let (total_masuk, total_dibagikan): (i64, i64) = conn
                .query_row(
                    "SELECT (SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pemasukan), (SELECT COALESCE(SUM(jumlah), 0) FROM ofa_pembagian WHERE status = 'dibagikan' AND jumlah IS NOT NULL)",
                    [],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(db_err)?;
            Some(OfaSummary {
                total_masuk,
                total_dibagikan,
                sisa: total_masuk - total_dibagikan,
            })
        } else {
            None
        };
        (masuk - keluar, masuk, keluar, proker_aktif, upcoming, recent, over, ofa)
    };
    Ok(Json(DashboardOut {
        saldo_kas: if finance { Some(saldo) } else { None },
        total_masuk_aktif: if finance { Some(masuk) } else { None },
        total_keluar_aktif: if finance { Some(keluar) } else { None },
        proker_aktif,
        kegiatan_mendatang: upcoming,
        transaksi_terbaru: recent,
        peringatan_anggaran: over,
        ofa,
    }))
}

#[derive(Debug, Deserialize, Default)]
pub struct KalenderFilter {
    #[serde(default)]
    pub bulan: String,
}

async fn dashboard_kalender(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KalenderFilter>,
) -> ApiResult<Json<Vec<KegiatanOut>>> {
    let bulan = filter.bulan.trim();
    if !valid_month(bulan) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Parameter bulan must be YYYY-MM.",
            vec!["bulan".to_string()],
        ));
    }
    let dari = format!("{bulan}-01");
    let sampai = format!("{bulan}-31");
    let items = {
        let conn = state.db.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, proker_id, nama, tanggal, jam_mulai, jam_selesai, lokasi, penanggung_jawab, deskripsi, status, created_at, updated_at FROM kegiatan WHERE tanggal >= ?1 AND tanggal <= ?2 ORDER BY tanggal, jam_mulai",
            )
            .map_err(db_err)?;
        let rows = stmt
            .query_map(params![dari, sampai], kegiatan_from_row)
            .map_err(db_err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(db_err)?
    };
    Ok(Json(items))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{Body, to_bytes};
    use axum::http::Request;
    use serde_json::Value;
    use tower::ServiceExt;

    pub fn test_state() -> AppState {
        AppState::new(crate::data::build_catalog())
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
                r#"{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}"#,
            ))
            .unwrap();
        let (_, body) = read_json(app.clone().oneshot(req).await.unwrap()).await;
        body["token"].as_str().unwrap().to_string()
    }

    fn authed(method: &str, uri: &str, token: &str, json: &str) -> Request<Body> {
        let mut builder = Request::builder().method(method).uri(uri).header("authorization", format!("Bearer {token}"));
        if !json.is_empty() {
            builder = builder.header("content-type", "application/json");
        }
        builder.body(Body::from(json.to_string())).unwrap()
    }

    #[tokio::test]
    async fn auth_login_and_me_roundtrip() {
        let state = test_state();
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        assert!(!token.is_empty());
        let (st, body) = read_json(app.clone().oneshot(authed("GET", "/api/admin/auth/me", &token, "")).await.unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(body["email"], "admin@risti.local");
        assert_eq!(body["role"], "admin");
        // No token -> 401.
        let (st_no, _) = read_json(app.clone().oneshot(Request::get("/api/admin/auth/me").body(Body::empty()).unwrap()).await.unwrap()).await;
        assert_eq!(st_no, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn login_rejects_wrong_password() {
        let state = test_state();
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"email":"admin@risti.local","password":"wrong-password"}"#))
            .unwrap();
        let (st, _) = read_json(app.oneshot(req).await.unwrap()).await;
        assert_eq!(st, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn proker_crud_roundtrip() {
        let state = test_state();
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let (st, created) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/proker", &token, r#"{"nama":"Pameran Akhir Tahun","periode":"2026","status":"berjalan"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CREATED);
        let id = created["id"].as_i64().unwrap();
        let (st_get, got) = read_json(app.clone().oneshot(authed("GET", &format!("/api/admin/proker/{id}"), &token, "")).await.unwrap()).await;
        assert_eq!(st_get, StatusCode::OK);
        assert_eq!(got["nama"], "Pameran Akhir Tahun");
        let (st_bad, bad) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/proker", &token, r#"{"nama":"x"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st_bad, StatusCode::BAD_REQUEST);
        assert!(bad["fields"].as_array().unwrap().contains(&Value::from("nama")));
    }

    #[tokio::test]
    async fn kegiatan_requires_valid_date() {
        let state = test_state();
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let token = login_admin(&app).await;
        let (st, body) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/kegiatan", &token, r#"{"nama":"Rapat","tanggal":"03-12-2026"}"#))
                .await.unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::BAD_REQUEST);
        assert!(body["fields"].as_array().unwrap().contains(&Value::from("tanggal")));
    }

    #[tokio::test]
    async fn upload_file_cleans_disk_on_db_error() {
        let tmp = std::env::temp_dir().join(format!("risti-admin-upload-err-{}", epoch_seconds()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let db = crate::db::Db::open_in_memory().unwrap();
        db.migrate().unwrap();
        crate::db::seed_admin(&db);
        let state = AppState::new_with_db(
            crate::data::build_catalog(),
            db.clone(),
            tmp.to_string_lossy().to_string(),
        );
        let app = crate::routes::build_router(state, &[]);
        let token = login_admin(&app).await;

        db.lock()
            .execute_batch(
                "CREATE TRIGGER fail_files_insert BEFORE INSERT ON files BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;",
            )
            .unwrap();

        let boundary = "----RistiAdminErrBoundary";
        let mut body = Vec::new();
        body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"doc.pdf\"\r\nContent-Type: application/pdf\r\n\r\n").as_bytes(),
        );
        body.extend_from_slice(b"%PDF-1.4\n");
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let (st, _) = read_json(
            app.oneshot(
                Request::post("/api/admin/files")
                    .header("authorization", format!("Bearer {token}"))
                    .header("content-type", format!("multipart/form-data; boundary={boundary}"))
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st, StatusCode::CONFLICT);
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 0);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn pendaftar_can_logout_and_invalidate_session() {
        let state = test_state();
        let hash = hash_password("Pendaftar-123!").unwrap();
        let now = epoch_seconds() as i64;
        {
            let conn = state.db.lock();
            conn.execute(
                "INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, 'pendaftar', 1, ?4, ?4)",
                params!["Peserta Baru", "peserta@risti.local", hash, now],
            )
            .unwrap();
        }
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);
        let (st_login, login_body) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/auth/login")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"email":"peserta@risti.local","password":"Pendaftar-123!"}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_login, StatusCode::OK);
        let tok = login_body["token"].as_str().unwrap().to_string();

        let (st_logout, out_body) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/admin/auth/logout", &tok, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_logout, StatusCode::OK);
        assert_eq!(out_body["ok"], true);

        let (st_after, _) = read_json(
            app.oneshot(authed("GET", "/api/elearning/me", &tok, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_after, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn login_throttles_after_ten_failed_attempts_and_resets_on_success() {
        let state = test_state();
        let app = crate::routes::build_router(state, &["http://localhost:3005".to_string()]);

        // Partial failures followed by valid login must clear the failure counter.
        for _ in 0..3 {
            let (st, _) = read_json(
                app.clone()
                    .oneshot(
                        Request::post("/api/admin/auth/login")
                            .header("content-type", "application/json")
                            .body(Body::from(r#"{"email":"admin@risti.local","password":"wrong"}"#))
                            .unwrap(),
                    )
                    .await
                    .unwrap(),
            )
            .await;
            assert_eq!(st, StatusCode::UNAUTHORIZED);
        }
        let tok = login_admin(&app).await;
        assert!(!tok.is_empty());

        // Exhaust MAX_LOGIN_FAILURES (10) -> 11th request must return 429 even for valid password.
        for _ in 0..MAX_LOGIN_FAILURES {
            let (st, _) = read_json(
                app.clone()
                    .oneshot(
                        Request::post("/api/admin/auth/login")
                            .header("content-type", "application/json")
                            .body(Body::from(r#"{"email":"admin@risti.local","password":"wrong"}"#))
                            .unwrap(),
                    )
                    .await
                    .unwrap(),
            )
            .await;
            assert_eq!(st, StatusCode::UNAUTHORIZED);
        }
        let (st_throttled, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/auth/login")
                        .header("content-type", "application/json")
                        .body(Body::from(
                            r#"{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}"#,
                        ))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_throttled, StatusCode::TOO_MANY_REQUESTS);

        // Another email stays unblocked.
        let (st_other, _) = read_json(
            app.oneshot(
                Request::post("/api/admin/auth/login")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"email":"other@risti.local","password":"wrong"}"#))
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st_other, StatusCode::UNAUTHORIZED);
    }
}
