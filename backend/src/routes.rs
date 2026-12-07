use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::routing::{get, post};
use axum::{Json, Router};
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tower_http::cors::{Any, CorsLayer};

use crate::common::db_err;
use crate::data::{
    AlertItem, EventItem, HomepagePayload, InquiryInput, InquiryRecord, NewsItem, ProgramItem,
    SearchResults, ShellPayload, SiteCatalog,
};
use crate::db::Db;

// Admissions inquiries are persisted in SQLite (schema v2) and capped
// at 500 rows; previously they lived in memory and were lost on restart.
const MAX_INQUIRIES: usize = 500;
const MAX_QUERY_CHARS: usize = 120;

#[derive(Clone)]
pub struct AppState {
    pub catalog: Arc<SiteCatalog>,
    /// SQLite database for the admin systems (Sekum + Bendum) and for
    /// admissions inquiries (persisted since schema v2; previously the
    /// inquiries lived in an in-memory Vec and were lost on restart).
    pub db: Db,
    /// Directory for uploaded files, relative to the backend working dir.
    pub upload_dir: String,
    // shortcut: single-process in-memory fixed-window login throttle per email (max 10/5m); use shared store + IP limiter if scaled across processes
    pub login_failures: Arc<Mutex<HashMap<String, (u32, u64)>>>,
}

impl AppState {
    /// Test constructor: in-memory database, seeded with the default
    /// admin so auth flows are testable without a file.
    #[cfg(test)]
    pub fn new(catalog: SiteCatalog) -> Self {
        let db = Db::open_in_memory().expect("in-memory database");
        db.migrate().expect("in-memory migrations");
        crate::db::seed_admin(&db);
        crate::elearning::seed_elearning_kelas(&db);
        Self {
            catalog: Arc::new(catalog),
            db,
            upload_dir: "data/uploads".to_string(),
            login_failures: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn new_with_db(catalog: SiteCatalog, db: Db, upload_dir: String) -> Self {
        Self {
            catalog: Arc::new(catalog),
            db,
            upload_dir,
            login_failures: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

#[derive(Debug, Serialize)]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
}

#[derive(Debug, Serialize)]
struct ApiError {
    error: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    fields: Vec<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct CatalogQuery {
    #[serde(default)]
    pub level: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub q: String,
}

#[derive(Debug, Deserialize, Default)]
pub struct SearchQuery {
    #[serde(default)]
    pub q: String,
}

type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

fn err_response(status: StatusCode, msg: impl Into<String>, fields: Vec<String>) -> (StatusCode, Json<ApiError>) {
    (
        status,
        Json(ApiError {
            error: msg.into(),
            fields,
        }),
    )
}

fn validate_query_text(q: &str) -> ApiResult<String> {
    let trimmed = q.trim();
    if trimmed.chars().count() > MAX_QUERY_CHARS {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            format!("Query exceeds maximum length of {MAX_QUERY_CHARS} characters."),
            vec!["q".to_string()],
        ));
    }
    Ok(trimmed.to_lowercase())
}

fn is_valid_email(email: &str) -> bool {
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

fn epoch_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Convert a `common::db_err` result into the local `ApiError` type used
/// by the public routes in this file.
fn local_db_err(e: rusqlite::Error) -> (StatusCode, Json<ApiError>) {
    let (status, Json(common_err)) = db_err(e);
    (
        status,
        Json(ApiError {
            error: common_err.error,
            fields: common_err.fields,
        }),
    )
}

pub fn build_router(state: AppState, cors_origins: &[String]) -> Router {
    let cors = build_cors_layer(cors_origins);
    // The public catalog API keeps its 64 KiB body limit (see AGENTS.md).
    // Admin routes get their own, larger limit so file uploads work.
    let public = Router::new()
        .route("/api/health", get(health))
        .route("/api/alerts", get(get_alerts))
        .route("/api/shell", get(get_shell))
        .route("/api/homepage", get(get_homepage))
        .route("/api/programs", get(list_programs))
        .route("/api/events", get(list_events))
        .route("/api/events/{slug}", get(get_event))
        .route("/api/news", get(list_news))
        .route("/api/news/{slug}", get(get_news))
        .route("/api/search", get(search_catalog))
        .route("/api/inquiries", post(create_inquiry))
        .merge(crate::sekum::public_absen_router())
        .merge(crate::organisasi::public_organisasi_router())
        .merge(crate::oprec::public_oprec_router())
        .merge(crate::elearning::public_elearning_router())
        .layer(DefaultBodyLimit::max(64 * 1024));
    let pendaftar_portal =
        crate::oprec::pendaftar_portal_router().layer(DefaultBodyLimit::max(3 * 1024 * 1024));
    let learner_elearning =
        crate::elearning::learner_elearning_router().layer(DefaultBodyLimit::max(3 * 1024 * 1024));
    let admin = crate::admin::admin_router().layer(DefaultBodyLimit::max(10 * 1024 * 1024));
    public
        .merge(pendaftar_portal)
        .merge(learner_elearning)
        .merge(admin)
        .layer(cors)
        .with_state(state)
}

fn build_cors_layer(cors_origins: &[String]) -> CorsLayer {
    let layer = CorsLayer::new()
        // PATCH/DELETE and the Authorization header are needed by the
        // admin API; the public API only ever used GET/POST.
        .allow_methods([Method::GET, Method::POST, Method::PATCH, Method::DELETE, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE, header::AUTHORIZATION]);

    if cors_origins.iter().any(|o| o.trim() == "*") {
        return layer.allow_origin(Any);
    }

    let origins: Vec<HeaderValue> = cors_origins
        .iter()
        .filter_map(|raw| HeaderValue::from_str(raw.trim()).ok())
        .collect();

    if origins.is_empty() {
        layer
    } else {
        layer.allow_origin(origins)
    }
}

async fn health(State(state): State<AppState>) -> (StatusCode, Json<HealthResponse>) {
    let ok = {
        let conn = state.db.lock();
        conn.query_row("SELECT 1", [], |row| row.get::<_, i64>(0))
            .is_ok_and(|v| v == 1)
    };
    if ok {
        (
            StatusCode::OK,
            Json(HealthResponse {
                status: "ok",
                service: "risti-definitive-edition-api",
            }),
        )
    } else {
        (
            StatusCode::SERVICE_UNAVAILABLE,
            Json(HealthResponse {
                status: "degraded",
                service: "risti-definitive-edition-api",
            }),
        )
    }
}

async fn get_alerts(State(state): State<AppState>) -> Json<Vec<AlertItem>> {
    Json(state.catalog.alerts.clone())
}

async fn get_shell(State(state): State<AppState>) -> Json<ShellPayload> {
    Json(state.catalog.shell.clone())
}

async fn get_homepage(State(state): State<AppState>) -> Json<HomepagePayload> {
    Json(state.catalog.homepage.clone())
}

fn find_by_slug<T: Clone>(
    items: &[T],
    slug: &str,
    kind: &str,
    get_slug: impl Fn(&T) -> &str,
) -> ApiResult<Json<T>> {
    items
        .iter()
        .find(|item| get_slug(item) == slug)
        .cloned()
        .map(Json)
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, format!("{kind} '{slug}' not found."), vec![]))
}

async fn list_programs(
    State(state): State<AppState>,
    Query(query): Query<CatalogQuery>,
) -> ApiResult<Json<Vec<ProgramItem>>> {
    let q = validate_query_text(&query.q)?;
    let level = query.level.trim();
    let filter_level = !level.is_empty() && !level.eq_ignore_ascii_case("all");

    let items = state
        .catalog
        .programs
        .iter()
        .filter(|p| !filter_level || p.level.eq_ignore_ascii_case(level))
        .filter(|p| q.is_empty() || p.search_blob.contains(&q))
        .cloned()
        .collect();

    Ok(Json(items))
}

async fn list_events(
    State(state): State<AppState>,
    Query(query): Query<CatalogQuery>,
) -> ApiResult<Json<Vec<EventItem>>> {
    let q = validate_query_text(&query.q)?;
    let cat = query.category.trim();
    let filter_cat = !cat.is_empty() && !cat.eq_ignore_ascii_case("all");

    let items = state
        .catalog
        .events
        .iter()
        .filter(|e| !filter_cat || e.category.eq_ignore_ascii_case(cat))
        .filter(|e| q.is_empty() || e.search_blob.contains(&q))
        .cloned()
        .collect();

    Ok(Json(items))
}

async fn get_event(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<EventItem>> {
    find_by_slug(&state.catalog.events, &slug, "Event", |e| &e.slug)
}

async fn list_news(
    State(state): State<AppState>,
    Query(query): Query<CatalogQuery>,
) -> ApiResult<Json<Vec<NewsItem>>> {
    let q = validate_query_text(&query.q)?;
    let cat = query.category.trim();
    let filter_cat = !cat.is_empty() && !cat.eq_ignore_ascii_case("all");

    let items = state
        .catalog
        .news
        .iter()
        .filter(|n| !filter_cat || n.category.eq_ignore_ascii_case(cat))
        .filter(|n| q.is_empty() || n.search_blob.contains(&q))
        .cloned()
        .collect();

    Ok(Json(items))
}

async fn get_news(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> ApiResult<Json<NewsItem>> {
    find_by_slug(&state.catalog.news, &slug, "News article", |n| &n.slug)
}

async fn search_catalog(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> ApiResult<Json<SearchResults>> {
    let raw = query.q.trim().to_string();
    let q = validate_query_text(&raw)?;

    if q.is_empty() {
        return Ok(Json(SearchResults {
            query: String::new(),
            programs: Vec::new(),
            news: Vec::new(),
            events: Vec::new(),
            magazine_stories: Vec::new(),
        }));
    }

    let programs = state
        .catalog
        .programs
        .iter()
        .filter(|p| p.search_blob.contains(&q))
        .cloned()
        .collect();

    let news = state
        .catalog
        .news
        .iter()
        .filter(|n| n.search_blob.contains(&q))
        .cloned()
        .collect();

    let events = state
        .catalog
        .events
        .iter()
        .filter(|e| e.search_blob.contains(&q))
        .cloned()
        .collect();

    let magazine_stories = state
        .catalog
        .homepage
        .magazine_explorer
        .tabs
        .iter()
        .filter(|t| t.search_blob.contains(&q))
        .cloned()
        .collect();

    Ok(Json(SearchResults {
        query: raw,
        programs,
        news,
        events,
        magazine_stories,
    }))
}

async fn create_inquiry(
    State(state): State<AppState>,
    Json(input): Json<InquiryInput>,
) -> ApiResult<(StatusCode, Json<InquiryRecord>)> {
    let name = input.name.trim().to_string();
    let email = input.email.trim().to_lowercase();
    let level = input.level.trim().to_lowercase();
    let program = input.program.trim().to_string();
    let message = input.message.trim().to_string();

    let mut invalid_fields = Vec::new();
    let name_len = name.chars().count();
    if !(2..=100).contains(&name_len) {
        invalid_fields.push("name".to_string());
    }
    if !is_valid_email(&email) {
        invalid_fields.push("email".to_string());
    }
    if !matches!(level.as_str(), "undergraduate" | "graduate" | "continuing") {
        invalid_fields.push("level".to_string());
    }
    if program.chars().count() > 120 {
        invalid_fields.push("program".to_string());
    }
    if message.chars().count() > 1000 {
        invalid_fields.push("message".to_string());
    }

    if !invalid_fields.is_empty() {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Invalid inquiry fields. Provide a valid name (2-100 chars), email, and study level."
                .to_string(),
            invalid_fields,
        ));
    }

    let store = state.db.lock();
    let count: i64 = store
        .query_row("SELECT COUNT(*) FROM inquiries", [], |row| row.get(0))
        .map_err(local_db_err)?;
    if count as usize >= MAX_INQUIRIES {
        return Err(err_response(
            StatusCode::TOO_MANY_REQUESTS,
            "Inquiry store capacity reached; please try again later.".to_string(),
            vec![],
        ));
    }

    let created_at = epoch_seconds();
    store
        .execute(
            "INSERT INTO inquiries (name, email, level, program, message, created_at_epoch_s) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![name, email, level, program, message, created_at as i64],
        )
        .map_err(local_db_err)?;
    let id = store.last_insert_rowid();
    let record = InquiryRecord {
        id: id as u64,
        name,
        email,
        level,
        program,
        message,
        created_at_epoch_s: created_at,
    };

    Ok((StatusCode::CREATED, Json(record)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::{Body, to_bytes};
    use axum::http::Request;
    use serde_json::Value;
    use tower::ServiceExt;

    fn test_app() -> Router {
        let state = AppState::new(crate::data::build_catalog());
        build_router(state, &["http://localhost:3005".to_string()])
    }

    async fn read_json(res: axum::response::Response) -> (StatusCode, Value) {
        let status = res.status();
        let bytes = to_bytes(res.into_body(), 1024 * 1024).await.unwrap();
        let val: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, val)
    }

    #[tokio::test]
    async fn health_alerts_and_homepage_succeed() {
        let app = test_app();
        let (st_health, health) = read_json(
            app.clone()
                .oneshot(Request::get("/api/health").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_health, StatusCode::OK);
        assert_eq!(health["status"], "ok");

        let (st_alerts, alerts) = read_json(
            app.clone()
                .oneshot(Request::get("/api/alerts").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_alerts, StatusCode::OK);
        assert!(!alerts.as_array().unwrap().is_empty());

        let (st_home, home) = read_json(
            app.oneshot(Request::get("/api/homepage").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_home, StatusCode::OK);
        assert_eq!(home["hero"]["wordmark"], "RisTI");
        assert_eq!(home["announcements"].as_array().unwrap().len(), 3);
        assert_eq!(home["magazine_explorer"]["tabs"].as_array().unwrap().len(), 5);
    }

    #[tokio::test]
    async fn programs_filter_by_level() {
        let app = test_app();
        let (status, body) = read_json(
            app.oneshot(
                Request::get("/api/programs?level=graduate")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let arr = body.as_array().unwrap();
        assert!(!arr.is_empty());
        assert!(arr.iter().all(|p| p["level"] == "graduate"));
    }

    #[tokio::test]
    async fn news_and_events_detail_handle_found_and_not_found() {
        let app = test_app();

        let (st_news, news_body) = read_json(
            app.clone()
                .oneshot(
                    Request::get("/api/news/three-alums-named-to-inaugural-global-art-100")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_news, StatusCode::OK);
        assert_eq!(news_body["category"], "Alumni");

        let (st_news_404, _) = read_json(
            app.clone()
                .oneshot(
                    Request::get("/api/news/does-not-exist")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_news_404, StatusCode::NOT_FOUND);

        let (st_ev, ev_body) = read_json(
            app.clone()
                .oneshot(
                    Request::get("/api/events/explore-risti-graduate-showcase")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ev, StatusCode::OK);
        assert_eq!(ev_body["category"], "Admissions");

        let (st_ev_404, _) = read_json(
            app.oneshot(
                Request::get("/api/events/missing-event")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st_ev_404, StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn search_matches_and_rejects_oversized_queries() {
        let app = test_app();
        let (st_ok, body) = read_json(
            app.clone()
                .oneshot(
                    Request::get("/api/search?q=design")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ok, StatusCode::OK);
        assert!(!body["programs"].as_array().unwrap().is_empty());

        let long_q = "a".repeat(121);
        let (st_bad, _) = read_json(
            app.oneshot(
                Request::get(format!("/api/search?q={long_q}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st_bad, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn inquiry_validates_and_creates_record() {
        let app = test_app();

        let valid_req = Request::post("/api/inquiries")
            .header("content-type", "application/json")
            .body(Body::from(
                r#"{"name":"Sora Tan","email":"sora@studio.edu","level":"graduate","program":"MFA-CA","message":"Studio tour request"}"#,
            ))
            .unwrap();
        let (st_created, created) = read_json(app.clone().oneshot(valid_req).await.unwrap()).await;
        assert_eq!(st_created, StatusCode::CREATED);
        assert_eq!(created["id"], 1);
        assert_eq!(created["email"], "sora@studio.edu");

        let bad_req = Request::post("/api/inquiries")
            .header("content-type", "application/json")
            .body(Body::from(
                r#"{"name":" ","email":"not-an-email","level":"phd"}"#,
            ))
            .unwrap();
        let (st_bad, bad_body) = read_json(app.oneshot(bad_req).await.unwrap()).await;
        assert_eq!(st_bad, StatusCode::BAD_REQUEST);
        assert_eq!(bad_body["fields"].as_array().unwrap().len(), 3);
    }

    #[tokio::test]
    async fn inquiry_persists_in_db_and_lists_for_admin() {
        let app = test_app();
        let valid_req = Request::post("/api/inquiries")
            .header("content-type", "application/json")
            .body(Body::from(
                r#"{"name":"Sora Tan","email":"sora@studio.edu","level":"graduate","program":"MFA-CA","message":"Studio tour request"}"#,
            ))
            .unwrap();
        let (st_created, created) = read_json(app.clone().oneshot(valid_req).await.unwrap()).await;
        assert_eq!(st_created, StatusCode::CREATED);
        assert_eq!(created["id"], 1);
        // The row is in SQLite, so the admin list sees it (no public
        // list endpoint exists — admin only).
        let login_req = Request::post("/api/admin/auth/login")
            .header("content-type", "application/json")
            .body(Body::from(r#"{"email":"admin@risti.local","password":"RisTI-Admin-Temp-2026!"}"#))
            .unwrap();
        let (_, login_body) = read_json(app.clone().oneshot(login_req).await.unwrap()).await;
        let token = login_body["token"].as_str().unwrap().to_string();
        let list_req = Request::get("/api/admin/inquiries")
            .header("authorization", format!("Bearer {token}"))
            .body(Body::empty())
            .unwrap();
        let (st_list, list) = read_json(app.clone().oneshot(list_req).await.unwrap()).await;
        assert_eq!(st_list, StatusCode::OK);
        let arr = list.as_array().unwrap();
        assert_eq!(arr.len(), 1);
        assert_eq!(arr[0]["email"], "sora@studio.edu");
        // Without a token the admin list is 401.
        let anon_req = Request::get("/api/admin/inquiries").body(Body::empty()).unwrap();
        let (st_anon, _) = read_json(app.oneshot(anon_req).await.unwrap()).await;
        assert_eq!(st_anon, StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn shell_and_category_filters_succeed() {
        let app = test_app();

        let (st_shell, shell) = read_json(
            app.clone()
                .oneshot(Request::get("/api/shell").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_shell, StatusCode::OK);
        assert!(shell.get("primary_nav").is_some());
        assert!(shell.get("footer_columns").is_some());
        assert!(shell.get("hero").is_none());
        assert!(shell["utility_links"]
            .as_array()
            .unwrap()
            .iter()
            .any(|l| l["href"] == "/elearning"));
        assert!(shell["primary_nav"]
            .as_array()
            .unwrap()
            .iter()
            .any(|g| g["href"] == "/elearning"));

        let (st_ev, evs) = read_json(
            app.clone()
                .oneshot(
                    Request::get("/api/events?category=admissions")
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_ev, StatusCode::OK);
        let ev_arr = evs.as_array().unwrap();
        assert!(!ev_arr.is_empty());
        assert!(ev_arr.iter().all(|e| e["category"] == "Admissions"));

        let (st_news, news) = read_json(
            app.oneshot(
                Request::get("/api/news?category=alumni")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st_news, StatusCode::OK);
        let news_arr = news.as_array().unwrap();
        assert!(!news_arr.is_empty());
        assert!(news_arr.iter().all(|n| n["category"] == "Alumni"));
    }

    #[tokio::test]
    async fn inquiry_rejects_oversized_optional_fields_and_capacity_limit() {
        let state = AppState::new(crate::data::build_catalog());
        let app = build_router(state.clone(), &["http://localhost:3005".to_string()]);

        let long_prog = "P".repeat(121);
        let long_msg = "M".repeat(1001);
        let oversized_body = serde_json::json!({
            "name": "Sora Tan",
            "email": "sora@studio.edu",
            "level": "graduate",
            "program": long_prog,
            "message": long_msg,
        })
        .to_string();

        let (st_bounds, bounds_body) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/inquiries")
                        .header("content-type", "application/json")
                        .body(Body::from(oversized_body))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bounds, StatusCode::BAD_REQUEST);
        assert_eq!(bounds_body["fields"], serde_json::json!(["program", "message"]));

        // Fill the persisted inquiry store to its 500-row cap, then the
        // next submission must be rejected with 429.
        {
            let conn = state.db.lock();
            for _ in 0..MAX_INQUIRIES {
                conn.execute(
                    "INSERT INTO inquiries (name, email, level, program, message, created_at_epoch_s) VALUES ('Seed', 'seed@studio.edu', 'graduate', '', '', 0)",
                    [],
                )
                .unwrap();
            }
        }

        let (st_cap, _) = read_json(
            app.oneshot(
                Request::post("/api/inquiries")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"name":"Sora Tan","email":"sora@studio.edu","level":"graduate"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap(),
        )
        .await;
        assert_eq!(st_cap, StatusCode::TOO_MANY_REQUESTS);
    }
}
