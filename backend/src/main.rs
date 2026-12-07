mod admin;
mod auth;
mod bendum;
mod common;
mod data;
mod db;
mod elearning;
mod oprec;
mod organisasi;
mod routes;
mod sekum;
mod spj_pdf;

use std::env;
use tokio::net::TcpListener;

use crate::db::{Db, seed_admin};
use crate::routes::{AppState, build_router};

#[tokio::main]
async fn main() {
    let port: u16 = env::var("PORT")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(8080);

    let cors_raw = env::var("CORS_ORIGIN")
        .unwrap_or_else(|_| "http://localhost:3000,http://localhost:3005,http://127.0.0.1:3005".to_string());
    let cors_origins: Vec<String> = cors_raw
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .collect();

    // SQLite database for the admin systems (Sekum + Bendum). The public
    // catalog stays in-memory as before; only admin data is persisted.
    let db_path = env::var("DATABASE_PATH").unwrap_or_else(|_| "data/risti.db".to_string());
    let db = Db::open(&db_path).expect("failed to open SQLite database");
    db.migrate().expect("failed to run database migrations");
    crate::elearning::seed_elearning_kelas(&db);

    let upload_dir = env::var("UPLOAD_DIR").unwrap_or_else(|_| "data/uploads".to_string());
    std::fs::create_dir_all(&upload_dir).expect("failed to create upload directory");

    // First run seeds one admin user. Prefer ADMIN_EMAIL / ADMIN_PASSWORD
    // from the environment; otherwise a documented temporary password is
    // used and must be changed immediately after the first login.
    if let Some((email, password)) = seed_admin(&db) {
        if env::var("ADMIN_PASSWORD").is_ok() {
            println!("Seeded admin user {email} from ADMIN_EMAIL / ADMIN_PASSWORD.");
        } else {
            println!("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
            println!("!! FIRST RUN: seeded admin user {email}");
            println!("!! Temporary password: {password}");
            println!("!! CHANGE THIS PASSWORD IMMEDIATELY after logging in:");
            println!("!!   POST /api/admin/auth/change-password");
            println!("!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!");
        }
    }

    let state = AppState::new_with_db(data::build_catalog(), db, upload_dir);
    let app = build_router(state, &cors_origins);

    let addr = format!("0.0.0.0:{port}");
    let listener = TcpListener::bind(&addr)
        .await
        .expect("failed to bind Rust backend listener");

    println!("RisTI Definitive Edition Rust API listening on http://{addr}");
    println!("Admin API available under /api/admin (SQLite: {db_path})");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .expect("server exited unexpectedly");
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = async {
        std::future::pending::<()>().await;
    };

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
