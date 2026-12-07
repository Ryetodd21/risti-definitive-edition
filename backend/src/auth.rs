//! Authentication: bcrypt passwords, random Bearer session tokens stored
//! in SQLite, and the `AuthUser` extractor every admin handler uses.
//!
//! Roles: `admin` (everything), `sekum`, `bendum`, `ketua`, `anggota`.
//! A session token lives 30 days. Passwords are never stored in plaintext
//! and are capped at 72 bytes by bcrypt itself.

use axum::extract::FromRequestParts;
use axum::http::StatusCode;
use axum::http::request::Parts;
use rusqlite::params;

use crate::common::{ApiResult, epoch_seconds, err_response, hex_token};
use crate::routes::AppState;

pub const ROLE_ADMIN: &str = "admin";
pub const ROLE_SEKUM: &str = "sekum";
pub const ROLE_BENDUM: &str = "bendum";
pub const ROLE_KETUA: &str = "ketua";
pub const ROLE_ANGGOTA: &str = "anggota";
pub const ROLE_PENDAFTAR: &str = "pendaftar";

pub const ROLES: [&str; 5] = [ROLE_ADMIN, ROLE_SEKUM, ROLE_BENDUM, ROLE_KETUA, ROLE_ANGGOTA];

/// Temporary password for the seeded first admin. It is deliberately
/// documented (see README + IMPLEMENTATION.md) and must be changed
/// immediately after the first login. Only used when `ADMIN_PASSWORD`
/// is not set in the environment.
pub const TEMP_ADMIN_PASSWORD: &str = "RisTI-Admin-Temp-2026!";

/// Sessions live 30 days.
pub const SESSION_TTL_SECS: u64 = 30 * 24 * 3600;

pub fn hash_password(password: &str) -> Result<String, bcrypt::BcryptError> {
    bcrypt::hash(password, bcrypt::DEFAULT_COST)
}

pub fn verify_password(password: &str, hash: &str) -> bool {
    bcrypt::verify(password, hash).unwrap_or(false)
}

pub fn new_session_token() -> String {
    format!("rt_{}", hex_token(32))
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: i64,
    // Kept for audit/detail strings and future handlers; the `me`
    // endpoint re-reads the row from the database instead.
    #[allow(dead_code)]
    pub name: String,
    #[allow(dead_code)]
    pub email: String,
    pub role: String,
}

impl AuthUser {
    /// Finance data (kas, RAB, SPJ, OFA, laporan) is visible to bendum,
    /// admin and ketua only. Sekum and anggota get 403.
    pub fn can_access_finance(&self) -> bool {
        matches!(self.role.as_str(), ROLE_ADMIN | ROLE_BENDUM | ROLE_KETUA)
    }

    pub fn can_write_finance(&self) -> bool {
        matches!(self.role.as_str(), ROLE_ADMIN | ROLE_BENDUM)
    }

    /// RAB read/write is bendum + admin; ketua may approve (handled by
    /// the approve endpoints) but does not edit items.
    pub fn can_access_rab(&self) -> bool {
        matches!(self.role.as_str(), ROLE_ADMIN | ROLE_BENDUM | ROLE_KETUA)
    }

    /// Org administration (pengurus, artikel, pendaftar, public media) is
    /// managed by admin and sekum.
    pub fn can_manage_org(&self) -> bool {
        matches!(self.role.as_str(), ROLE_ADMIN | ROLE_SEKUM)
    }
}

/// Shared Bearer session lookup against `sessions` + active `users`.
async fn authenticate_bearer(
    parts: &Parts,
    state: &AppState,
) -> ApiResult<(i64, String, String, String)> {
    let token = parts
        .headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::to_string);
    let Some(token) = token else {
        return Err(err_response(
            StatusCode::UNAUTHORIZED,
            "Missing or invalid Authorization header. Log in and send 'Authorization: Bearer <token>'.",
            vec![],
        ));
    };
    let now = epoch_seconds() as i64;
    let row = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?1 AND s.expires_at > ?2 AND u.active = 1",
            params![token, now],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )
    };
    row.map_err(|_| {
        err_response(
            StatusCode::UNAUTHORIZED,
            "Invalid or expired session token.",
            vec![],
        )
    })
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = (StatusCode, axum::Json<crate::common::ApiError>);

    fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> impl std::future::Future<Output = Result<Self, Self::Rejection>> + Send {
        let state = state.clone();
        async move {
            let (id, name, email, role) = authenticate_bearer(parts, &state).await?;
            if role == ROLE_PENDAFTAR {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Akun pendaftar tidak memiliki akses ke endpoint internal admin.",
                    vec![],
                ));
            }
            Ok(AuthUser {
                id,
                name,
                email,
                role,
            })
        }
    }
}

/// Extractor for `/api/pendaftar/*` portal routes; strictly requires `role == "pendaftar"`.
#[derive(Debug, Clone)]
pub struct PendaftarAuth {
    pub id: i64,
    #[allow(dead_code)]
    pub name: String,
    #[allow(dead_code)]
    pub email: String,
}

impl FromRequestParts<AppState> for PendaftarAuth {
    type Rejection = (StatusCode, axum::Json<crate::common::ApiError>);

    fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> impl std::future::Future<Output = Result<Self, Self::Rejection>> + Send {
        let state = state.clone();
        async move {
            let (id, name, email, role) = authenticate_bearer(parts, &state).await?;
            if role != ROLE_PENDAFTAR {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Endpoint ini hanya dapat diakses oleh akun pendaftar.",
                    vec![],
                ));
            }
            Ok(PendaftarAuth { id, name, email })
        }
    }
}

/// Extractor for `/api/elearning/*` student routes; accepts any active logged-in
/// user (`pendaftar`, `anggota`, or internal roles).
#[derive(Debug, Clone)]
pub struct LearnerAuth {
    pub id: i64,
    pub name: String,
    #[allow(dead_code)]
    pub email: String,
    pub role: String,
}

impl FromRequestParts<AppState> for LearnerAuth {
    type Rejection = (StatusCode, axum::Json<crate::common::ApiError>);

    fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> impl std::future::Future<Output = Result<Self, Self::Rejection>> + Send {
        let state = state.clone();
        async move {
            let (id, name, email, role) = authenticate_bearer(parts, &state).await?;
            Ok(LearnerAuth {
                id,
                name,
                email,
                role,
            })
        }
    }
}

/// Reject unless the user has one of the given roles (admin always passes
/// when listed; list `admin` explicitly where it applies).
pub fn require_roles(user: &AuthUser, allowed: &[&str]) -> ApiResult<()> {
    if allowed.contains(&user.role.as_str()) {
        Ok(())
    } else {
        Err(err_response(
            StatusCode::FORBIDDEN,
            format!("Role '{}' is not allowed to perform this action.", user.role),
            vec![],
        ))
    }
}
