//! Shared helpers for the public and admin APIs: error shape, validation,
//! pagination, CSV escaping, and random tokens.
//!
//! The public routes in `routes.rs` keep their own copies of the error type
//! for now; new admin code uses these helpers so every admin endpoint
//! answers with the same `{ "error": ..., "fields": [...] }` shape and the
//! same 400-with-`fields` validation style as `POST /api/inquiries`.

use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize)]
pub struct ApiError {
    pub error: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<String>,
}

pub type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

pub fn err_response(
    status: StatusCode,
    msg: impl Into<String>,
    fields: Vec<String>,
) -> (StatusCode, Json<ApiError>) {
    (
        status,
        Json(ApiError {
            error: msg.into(),
            fields,
        }),
    )
}

/// Map a rusqlite error to an API error. Unique-constraint violations become
/// 409 (duplicate value), missing rows become 404, everything else is a 500.
pub fn db_err(e: rusqlite::Error) -> (StatusCode, Json<ApiError>) {
    use rusqlite::Error;
    match &e {
        Error::SqliteFailure(err, msg)
            if err.code == rusqlite::ErrorCode::ConstraintViolation =>
        {
            err_response(
                StatusCode::CONFLICT,
                msg.clone()
                    .unwrap_or_else(|| "Duplicate value; a record with this key already exists.".to_string()),
                vec![],
            )
        }
        Error::QueryReturnedNoRows => {
            err_response(StatusCode::NOT_FOUND, "Record not found.", vec![])
        }
        _ => err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Database error: {e}"),
            vec![],
        ),
    }
}

pub fn epoch_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn is_valid_email(email: &str) -> bool {
    if email.is_empty() || email.chars().count() > 254 || email.chars().any(char::is_whitespace) {
        return false;
    }
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    !local.is_empty()
        && !domain.is_empty()
        && !domain.contains('@')
        && domain.contains('.')
        && !domain.starts_with('.')
        && !domain.ends_with('.')
        && !domain.contains("..")
}

/// `YYYY-MM-DD` with a plausible month/day. This is a format check only.
pub fn valid_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = |i: usize| b[i].is_ascii_digit();
    if !(digits(0) && digits(1) && digits(2) && digits(3) && digits(5) && digits(6) && digits(8) && digits(9)) {
        return false;
    }
    let month: u32 = s[5..7].parse().unwrap_or(0);
    let day: u32 = s[8..10].parse().unwrap_or(0);
    (1..=12).contains(&month) && (1..=31).contains(&day)
}

/// `YYYY-MM` (used by the calendar endpoint).
pub fn valid_month(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return false;
    }
    b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && b[2].is_ascii_digit()
        && b[3].is_ascii_digit()
        && b[5].is_ascii_digit()
        && b[6].is_ascii_digit()
        && (1..=12).contains(&s[5..7].parse().unwrap_or(0))
}

/// `HH:MM` 24-hour clock (optional time fields).
pub fn valid_time(s: &str) -> bool {
    if s.is_empty() {
        return true;
    }
    let b = s.as_bytes();
    if b.len() != 5 || b[2] != b':' {
        return false;
    }
    b[0].is_ascii_digit()
        && b[1].is_ascii_digit()
        && b[3].is_ascii_digit()
        && b[4].is_ascii_digit()
        && s[0..2].parse::<u32>().unwrap_or(99) <= 23
        && s[3..5].parse::<u32>().unwrap_or(99) <= 59
}

/// Trim + length check used by most create/update inputs.
pub fn clean(s: &str, max: usize) -> String {
    let t = s.trim();
    if t.chars().count() > max {
        t.chars().take(max).collect()
    } else {
        t.to_string()
    }
}

#[derive(Debug, Deserialize, Default)]
pub struct Pagination {
    #[serde(default)]
    pub limit: Option<i64>,
    #[serde(default)]
    pub offset: Option<i64>,
}

impl Pagination {
    /// Default 50 rows, clamped to 1..=200.
    pub fn limit(&self) -> i64 {
        self.limit.unwrap_or(50).clamp(1, 200)
    }

    pub fn offset(&self) -> i64 {
        self.offset.unwrap_or(0).max(0)
    }
}

/// Escape one CSV cell (RFC 4180).
pub fn csv_escape(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Lowercase hex token from `n_bytes` of OS randomness (via `rand`).
pub fn hex_token(n_bytes: usize) -> String {
    use rand::Rng;
    let mut rng = rand::rng();
    let bytes: Vec<u8> = (0..n_bytes).map(|_| rng.random::<u8>()).collect();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
