//! E-Learning Interaktif RisTI Definitive Edition:
//! - 4 kelas tetap (`it-network`, `cinematography`, `programming`, `graphic-design`)
//! - Kunci 1 kelas per siswa (`UNIQUE(user_id)`, reset hanya oleh `admin`)
//! - Video IG/TikTok + gate upload screenshot bukti like + absensi otomatis
//! - Mode aktivitas per materi: `form_only` atau `lab_and_form` (template per kelas)
//! - Engine auto-check server-side (form teks/angka/pilihan, Cisco config, Kamera Virtual angka,
//!   CapCut Lite susunan klip, Programming HTML/CSS/JS/Bootstrap) + cek gambar manual admin
//! - Upload E-Sertifikat manual oleh admin & verifikasi publik kode sertifikat

use std::collections::{HashMap, HashSet, VecDeque};

use axum::body::Body;
use axum::extract::{Multipart, Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::Response;
use axum::routing::{delete, get, patch, post};
use axum::{Json, Router};
use rusqlite::{Connection, OptionalExtension, Row, params};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::auth::{AuthUser, LearnerAuth, ROLE_ADMIN, require_roles};
use crate::common::{
    ApiResult, Pagination, clean, db_err, deserialize_nullable, epoch_seconds, err_response,
    hex_token, sanitize_upload_name,
};
use crate::db::Db;
use crate::routes::AppState;

const MAX_PROOF_BYTES: usize = 2 * 1024 * 1024;
const MAX_CERT_BYTES: usize = 5 * 1024 * 1024;
const PLATFORMS: [&str; 2] = ["instagram", "tiktok"];
const MODES_AKTIVITAS: [&str; 2] = ["form_only", "lab_and_form"];
const LAB_TYPES: [&str; 4] = ["network", "cinema", "programming", "design"];
const PROOF_STATUSES: [&str; 2] = ["approved", "rejected"];
const SUBMISSION_STATUSES: [&str; 2] = ["lulus", "revisi"];

pub fn public_elearning_router() -> Router<AppState> {
    Router::new()
        .route("/api/elearning/kelas", get(public_list_kelas))
        .route("/api/elearning/sertifikat/{kode}", get(public_verify_sertifikat))
}

pub fn learner_elearning_router() -> Router<AppState> {
    Router::new()
        .route("/api/elearning/me", get(learner_me))
        .route("/api/elearning/enroll", post(learner_enroll))
        .route("/api/elearning/materi", get(learner_list_materi))
        .route("/api/elearning/materi/{id}", get(learner_get_materi))
        .route("/api/elearning/materi/{id}/unlock", post(learner_unlock_materi))
        .route("/api/elearning/materi/{id}/lampiran", post(learner_upload_lampiran))
        .route("/api/elearning/materi/{id}/submit", post(learner_submit_materi))
        .route("/api/elearning/files/{id}", get(learner_download_own_file))
        .route("/api/elearning/sertifikat", get(learner_get_sertifikat))
        .route("/api/elearning/sertifikat/unduh", get(learner_download_sertifikat))
}

pub fn admin_elearning_router() -> Router<AppState> {
    Router::new()
        .route("/api/admin/elearning/kelas", get(admin_list_kelas))
        .route("/api/admin/elearning/kelas/{id}", patch(admin_patch_kelas))
        .route(
            "/api/admin/elearning/templates",
            get(admin_list_templates).post(admin_create_template),
        )
        .route(
            "/api/admin/elearning/templates/{id}",
            patch(admin_patch_template).delete(admin_delete_template),
        )
        .route(
            "/api/admin/elearning/materi",
            get(admin_list_materi).post(admin_create_materi),
        )
        .route(
            "/api/admin/elearning/materi/{id}",
            get(admin_get_materi).patch(admin_patch_materi).delete(admin_delete_materi),
        )
        .route("/api/admin/elearning/proofs", get(admin_list_proofs))
        .route("/api/admin/elearning/proofs/{progress_id}", patch(admin_audit_proof))
        .route("/api/admin/elearning/submissions", get(admin_list_submissions))
        .route("/api/admin/elearning/submissions/{id}", patch(admin_grade_submission))
        .route("/api/admin/elearning/files/{id}", get(admin_download_file))
        .route("/api/admin/elearning/enrollments", get(admin_list_enrollments))
        .route(
            "/api/admin/elearning/enrollments/{user_id}",
            delete(admin_reset_enrollment),
        )
        .route(
            "/api/admin/elearning/sertifikat",
            get(admin_list_sertifikat).post(admin_upload_sertifikat),
        )
        .route("/api/admin/elearning/sertifikat/{id}", delete(admin_delete_sertifikat))
}

// ---------------------------------------------------------------------------
// Seed 4 kelas default + default templates
// ---------------------------------------------------------------------------

fn default_network_template() -> Value {
    json!({
        "allowed_devices": ["router", "switch", "pc", "server", "ap"],
        "allowed_cables": ["straight", "crossover", "fiber", "serial"],
        "initial_nodes": [
            { "id": "r1", "type": "router", "label": "R-Core", "x": 360, "y": 110, "ip": "192.168.10.1", "mask": "255.255.255.0", "gateway": "", "vlan": 1 },
            { "id": "sw1", "type": "switch", "label": "SW-Lab", "x": 360, "y": 240, "ip": "", "mask": "", "gateway": "", "vlan": 1 },
            { "id": "pc1", "type": "pc", "label": "PC-01", "x": 200, "y": 370, "ip": "", "mask": "", "gateway": "", "vlan": 1 },
            { "id": "srv1", "type": "server", "label": "Server-RisTI", "x": 520, "y": 370, "ip": "192.168.10.10", "mask": "255.255.255.0", "gateway": "192.168.10.1", "vlan": 1 }
        ],
        "initial_links": [
            { "from": "r1", "to": "sw1", "cable": "straight" },
            { "from": "sw1", "to": "srv1", "cable": "straight" }
        ],
        "objectives": [
            { "id": "obj1", "label": "Hubungkan PC-01 ke SW-Lab dengan kabel straight" },
            { "id": "obj2", "label": "Atur IP PC-01 menjadi 192.168.10.20 (mask 255.255.255.0, gateway 192.168.10.1)" },
            { "id": "obj3", "label": "Pastikan PC-01 dapat melakukan ping ke Server-RisTI" }
        ],
        "expected_config": {
            "required_nodes": [
                { "label": "PC-01", "type": "pc", "ip": "192.168.10.20", "mask": "255.255.255.0", "gateway": "192.168.10.1" }
            ],
            "required_links": [
                { "from_label": "PC-01", "to_label": "SW-Lab", "cable": "straight" }
            ],
            "required_pings": [
                { "from_label": "PC-01", "to_label": "Server-RisTI" }
            ]
        }
    })
}

fn default_cinema_template() -> Value {
    json!({
        "enabled_modes": ["virtual_camera", "timeline_editor"],
        "camera_defaults": {
            "iso": 800,
            "shutter": "1/60",
            "aperture": 5.6,
            "kelvin": 5600,
            "focal_mm": 35,
            "grid": "none"
        },
        "camera_options": {
            "iso_values": [100, 200, 400, 800, 1600, 3200],
            "shutter_values": ["1/30", "1/50", "1/60", "1/100", "1/125", "1/250", "1/500"],
            "aperture_values": [1.4, 1.8, 2.8, 4.0, 5.6, 8.0, 11.0],
            "kelvin_min": 2800,
            "kelvin_max": 8000,
            "focal_values": [24, 35, 50, 85]
        },
        "camera_challenge": "Atur kamera untuk portrait indoor cinematic: ISO 200-400, aperture f/1.8-f/2.8, shutter 1/100, Kelvin 4500-5600K, focal 50mm, aktifkan grid Rule of Thirds.",
        "camera_target": {
            "iso_min": 200,
            "iso_max": 400,
            "aperture_min": 1.8,
            "aperture_max": 2.8,
            "kelvin_min": 4500,
            "kelvin_max": 5600,
            "shutter_targets": ["1/100"],
            "focal_targets": [50],
            "grid_required": "thirds"
        },
        "timeline_challenge": "Susun urutan klip CapCut: Opening Shot -> B-Roll Kampus -> Closing RisTI, lalu sertakan track teks dan audio.",
        "starter_clips": [
            { "id": "clip-2", "track": "video", "label": "B-Roll Kampus", "start": 0, "duration": 4, "transition": "fade", "text": "" },
            { "id": "clip-1", "track": "video", "label": "Opening Shot", "start": 4, "duration": 4, "transition": "cut", "text": "" },
            { "id": "clip-3", "track": "video", "label": "Closing RisTI", "start": 8, "duration": 4, "transition": "dissolve", "text": "" },
            { "id": "txt-1", "track": "text", "label": "Judul Utama", "start": 1, "duration": 3, "transition": "none", "text": "RisTI Film Lab" },
            { "id": "aud-1", "track": "audio", "label": "Ambient Synth", "start": 0, "duration": 10, "transition": "fade", "text": "" }
        ],
        "timeline_target": {
            "expected_order": ["Opening Shot", "B-Roll Kampus", "Closing RisTI"],
            "required_tracks": ["video", "text", "audio"],
            "min_clips": 4
        }
    })
}

fn default_programming_template() -> Value {
    json!({
        "enabled_tracks": ["html", "css", "js"],
        "include_bootstrap_css": true,
        "require_bootstrap": true,
        "challenge": "Buat card profil Bootstrap 5 berisi heading judul dan tombol dengan teks 'Daftar RisTI' yang mengubah status teks saat diklik via JavaScript.",
        "starter_files": {
            "html": "<div class=\"container py-4\">\n  <div class=\"card p-4 shadow-sm\">\n    <h2 class=\"fw-bold\">Profil RisTI</h2>\n    <p id=\"status\">Belum aktif</p>\n    <button id=\"aksi\" class=\"btn btn-primary\">Daftar RisTI</button>\n  </div>\n</div>",
            "css": "body { background: #fafafa; }",
            "js": "document.getElementById('aksi')?.addEventListener('click', () => {\n  const el = document.getElementById('status');\n  if (el) el.textContent = 'Aktif!';\n});"
        },
        "code_checks": [
            { "label": "HTML memakai komponen Bootstrap (.card / .btn)", "track": "html", "must_contain": ["card", "btn"] },
            { "label": "HTML memiliki tombol teks Daftar RisTI", "track": "html", "must_contain": ["Daftar RisTI"] },
            { "label": "JavaScript memasang event click", "track": "js", "must_contain": ["addEventListener", "click"] }
        ]
    })
}

fn default_design_template() -> Value {
    json!({
        "tool_policy": "choice",
        "figma_template_url": "https://www.figma.com/design/",
        "canva_template_url": "https://www.canva.com/",
        "brief": {
            "canvas_size": "1080 x 1350 px (IG Portrait)",
            "palette": ["#000000", "#FFFFFF", "#F7DC05", "#00A1CA"],
            "typography": "Montserrat + Barlow Condensed",
            "deliverables": [
                "Susun Low-Fi Wireframe sesuai hirarki informasi",
                "Lanjutkan desain akhir di Canva atau Figma",
                "Kirim tautan publik Canva/Figma dan unggah hasil ekspor PNG/JPG"
            ]
        },
        "rubric": ["Hirarki visual jelas", "Konsistensi palet warna", "Keterbacaan tipografi"],
        "wireframe_template": {
            "canvas_width": 420,
            "canvas_height": 540,
            "blocks": [
                { "id": "wf-1", "type": "header", "label": "Navbar / Logo RisTI", "x": 20, "y": 20, "w": 380, "h": 54 },
                { "id": "wf-2", "type": "hero", "label": "Headline & Visual Utama", "x": 20, "y": 90, "w": 380, "h": 170 },
                { "id": "wf-3", "type": "grid", "label": "2 Kolom Keunggulan", "x": 20, "y": 276, "w": 380, "h": 140 },
                { "id": "wf-4", "type": "cta", "label": "Tombol Call to Action", "x": 90, "y": 436, "w": 240, "h": 56 }
            ]
        }
    })
}

pub fn seed_elearning_kelas(db: &Db) {
    let conn = db.lock();
    let now = epoch_seconds() as i64;
    let defaults = [
        (
            "it-network",
            "IT Network",
            "Laboratorium jaringan komputer dan topologi ala Cisco Packet Tracer dengan konfigurasi IP, subnet, kabel, dan uji ping.",
            "network",
            default_network_template(),
        ),
        (
            "cinematography",
            "Cinematography",
            "Kamera Virtual dengan parameter eksposur yang dapat dikustomisasi serta timeline penyusunan video ringan ala CapCut.",
            "cinema",
            default_cinema_template(),
        ),
        (
            "programming",
            "Programming",
            "Sandbox web interaktif ala W3Schools untuk HTML, CSS, JavaScript, dan Bootstrap 5 dengan live preview.",
            "programming",
            default_programming_template(),
        ),
        (
            "graphic-design",
            "Graphic Design",
            "Studio Low-Fidelity Wireframe terintegrasi dengan pengiriman proyek desain Canva atau Figma untuk review pemateri.",
            "design",
            default_design_template(),
        ),
    ];
    for (slug, nama, deskripsi, lab_type, tpl) in defaults {
        let tpl_str = serde_json::to_string(&tpl).unwrap_or_else(|_| "{}".to_string());
        let _ = conn.execute(
            "INSERT OR IGNORE INTO elearning_kelas (slug, nama, deskripsi, lab_type, aktif, default_template_json, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?6)",
            params![slug, nama, deskripsi, lab_type, tpl_str, now],
        );
    }
}

// ---------------------------------------------------------------------------
// Helpers & Structs
// ---------------------------------------------------------------------------

fn parse_json_value(raw: &str, fallback: Value) -> Value {
    serde_json::from_str::<Value>(raw).unwrap_or(fallback)
}

fn sanitize_form_schema(schema: &Value) -> Value {
    let Some(arr) = schema.as_array() else {
        return json!([]);
    };
    let cleaned: Vec<Value> = arr
        .iter()
        .map(|item| {
            let mut obj = item.as_object().cloned().unwrap_or_default();
            obj.remove("answer");
            obj.remove("tolerance");
            Value::Object(obj)
        })
        .collect();
    Value::Array(cleaned)
}

fn sanitize_template_for_learner(lab_type: &str, config: &Value) -> Value {
    let mut obj = config.as_object().cloned().unwrap_or_default();
    match lab_type {
        "network" => {
            obj.remove("expected_config");
        }
        "cinema" => {
            obj.remove("camera_target");
            obj.remove("timeline_target");
        }
        "programming" => {
            obj.remove("code_checks");
        }
        _ => {}
    }
    Value::Object(obj)
}

fn is_valid_https_url(url: &str) -> bool {
    let t = url.trim();
    t.starts_with("https://") && t.len() > 10 && !t.chars().any(char::is_whitespace)
}

fn resolve_template_config_values(
    kelas_default: &str,
    template_json: Option<&str>,
    override_json: Option<&str>,
) -> Value {
    let mut base = template_json
        .filter(|raw| !raw.trim().is_empty())
        .and_then(|raw| serde_json::from_str::<Value>(raw).ok())
        .unwrap_or_else(|| parse_json_value(kelas_default, json!({})));
    if let Some(raw) = override_json
        && !raw.trim().is_empty()
        && let Ok(ov) = serde_json::from_str::<Value>(raw)
    {
        match (&mut base, ov) {
            (Value::Object(base_map), Value::Object(ov_map)) => {
                for (k, v) in ov_map {
                    base_map.insert(k, v);
                }
            }
            (_, val) => return val,
        }
    }
    base
}

fn resolve_materi_template_config(
    conn: &Connection,
    kelas_default: &str,
    template_id: Option<i64>,
    override_json: Option<&str>,
) -> Value {
    let template_raw = template_id.and_then(|tid| {
        conn.query_row(
            "SELECT config_json FROM elearning_templates WHERE id = ?1",
            params![tid],
            |r| r.get::<_, String>(0),
        )
        .ok()
    });
    resolve_template_config_values(kelas_default, template_raw.as_deref(), override_json)
}

#[derive(Debug, Clone, Serialize)]
pub struct KelasOut {
    pub id: i64,
    pub slug: String,
    pub nama: String,
    pub deskripsi: String,
    pub lab_type: String,
    pub aktif: bool,
    pub materi_count: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_template: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
pub struct TemplateOut {
    pub id: i64,
    pub kelas_id: i64,
    pub nama: String,
    pub lab_type: String,
    pub config: Value,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

fn template_from_row(row: &Row) -> rusqlite::Result<TemplateOut> {
    let raw: String = row.get("config_json")?;
    Ok(TemplateOut {
        id: row.get("id")?,
        kelas_id: row.get("kelas_id")?,
        nama: row.get("nama")?,
        lab_type: row.get("lab_type")?,
        config: parse_json_value(&raw, json!({})),
        dibuat_oleh: row.get("dibuat_oleh")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct ProgressOut {
    pub id: i64,
    pub user_id: i64,
    pub materi_id: i64,
    pub social_username: String,
    pub like_proof_file_id: Option<i64>,
    pub gate_status: String,
    pub proof_status: String,
    pub audit_note: String,
    pub absen_at: Option<i64>,
    pub updated_at: i64,
}

fn progress_from_row(row: &Row) -> rusqlite::Result<ProgressOut> {
    Ok(ProgressOut {
        id: row.get("id")?,
        user_id: row.get("user_id")?,
        materi_id: row.get("materi_id")?,
        social_username: row.get("social_username")?,
        like_proof_file_id: row.get("like_proof_file_id")?,
        gate_status: row.get("gate_status")?,
        proof_status: row.get("proof_status")?,
        audit_note: row.get("audit_note")?,
        absen_at: row.get("absen_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct SubmissionOut {
    pub id: i64,
    pub user_id: i64,
    pub materi_id: i64,
    pub form_answers: Value,
    pub lab_payload: Value,
    pub selected_tool: String,
    pub design_url: String,
    pub lampiran_file_id: Option<i64>,
    pub auto_check: Value,
    pub auto_score: Option<i64>,
    pub final_score: Option<i64>,
    pub status: String,
    pub feedback: String,
    pub submitted_at: i64,
    pub updated_at: i64,
}

fn submission_from_row(row: &Row) -> rusqlite::Result<SubmissionOut> {
    let ans_raw: String = row.get("form_answers_json")?;
    let lab_raw: String = row.get("lab_payload_json")?;
    let chk_raw: String = row.get("auto_check_json")?;
    Ok(SubmissionOut {
        id: row.get("id")?,
        user_id: row.get("user_id")?,
        materi_id: row.get("materi_id")?,
        form_answers: parse_json_value(&ans_raw, json!({})),
        lab_payload: parse_json_value(&lab_raw, json!({})),
        selected_tool: row.get("selected_tool")?,
        design_url: row.get("design_url")?,
        lampiran_file_id: row.get("lampiran_file_id")?,
        auto_check: parse_json_value(&chk_raw, json!({})),
        auto_score: row.get("auto_score")?,
        final_score: row.get("final_score")?,
        status: row.get("status")?,
        feedback: row.get("feedback")?,
        submitted_at: row.get("submitted_at")?,
        updated_at: row.get("updated_at")?,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct SertifikatOut {
    pub id: i64,
    pub kode: String,
    pub user_id: i64,
    pub kelas_id: i64,
    pub nama_peserta: String,
    pub nama_kelas: String,
    pub file_id: i64,
    pub catatan: String,
    pub issued_at: i64,
}

fn sertifikat_from_row(row: &Row) -> rusqlite::Result<SertifikatOut> {
    Ok(SertifikatOut {
        id: row.get("id")?,
        kode: row.get("kode")?,
        user_id: row.get("user_id")?,
        kelas_id: row.get("kelas_id")?,
        nama_peserta: row.get("nama_peserta")?,
        nama_kelas: row.get("nama_kelas")?,
        file_id: row.get("file_id")?,
        catatan: row.get("catatan")?,
        issued_at: row.get("issued_at")?,
    })
}

fn load_kelas_by_id(
    conn: &Connection,
    kelas_id: i64,
    include_inactive: bool,
) -> ApiResult<Option<(KelasOut, String)>> {
    conn.query_row(
        "SELECT k.id, k.slug, k.nama, k.deskripsi, k.lab_type, k.aktif, k.default_template_json,
                (SELECT COUNT(*) FROM elearning_materi m WHERE m.kelas_id = k.id AND m.published = 1) AS materi_count
         FROM elearning_kelas k
         WHERE k.id = ?1 AND (?2 = 1 OR k.aktif = 1)",
        params![kelas_id, if include_inactive { 1 } else { 0 }],
        |r| {
            let default_tpl: String = r.get(6)?;
            Ok((
                KelasOut {
                    id: r.get(0)?,
                    slug: r.get(1)?,
                    nama: r.get(2)?,
                    deskripsi: r.get(3)?,
                    lab_type: r.get(4)?,
                    aktif: r.get::<_, i64>(5)? == 1,
                    materi_count: r.get(7)?,
                    default_template: None,
                },
                default_tpl,
            ))
        },
    )
    .optional()
    .map_err(db_err)
}

fn load_enrolled_kelas(conn: &Connection, user_id: i64) -> ApiResult<Option<(KelasOut, String, i64)>> {
    conn.query_row(
        "SELECT k.id, k.slug, k.nama, k.deskripsi, k.lab_type, k.aktif, k.default_template_json, e.enrolled_at,
                (SELECT COUNT(*) FROM elearning_materi m WHERE m.kelas_id = k.id AND m.published = 1) AS materi_count
         FROM elearning_enrollments e
         JOIN elearning_kelas k ON k.id = e.kelas_id
         WHERE e.user_id = ?1",
        params![user_id],
        |r| {
            let default_tpl: String = r.get(6)?;
            let enrolled_at: i64 = r.get(7)?;
            Ok((
                KelasOut {
                    id: r.get(0)?,
                    slug: r.get(1)?,
                    nama: r.get(2)?,
                    deskripsi: r.get(3)?,
                    lab_type: r.get(4)?,
                    aktif: r.get::<_, i64>(5)? == 1,
                    materi_count: r.get(8)?,
                    default_template: None,
                },
                default_tpl,
                enrolled_at,
            ))
        },
    )
    .optional()
    .map_err(db_err)
}

fn resolve_target_kelas(
    conn: &Connection,
    auth: &LearnerAuth,
    requested_kelas_id: Option<i64>,
) -> ApiResult<Option<(KelasOut, String, i64)>> {
    if auth.role == ROLE_ADMIN {
        if let Some(kid) = requested_kelas_id {
            return Ok(load_kelas_by_id(conn, kid, true)?.map(|(k, tpl)| (k, tpl, 0)));
        }
        if let Some(enrolled) = load_enrolled_kelas(conn, auth.id)? {
            return Ok(Some(enrolled));
        }
        let first_id: Option<i64> = conn
            .query_row("SELECT id FROM elearning_kelas ORDER BY id ASC LIMIT 1", [], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        if let Some(kid) = first_id {
            return Ok(load_kelas_by_id(conn, kid, true)?.map(|(k, tpl)| (k, tpl, 0)));
        }
        return Ok(None);
    }
    load_enrolled_kelas(conn, auth.id)
}

fn resolve_materi_access(
    conn: &Connection,
    auth: &LearnerAuth,
    materi_kelas_id: i64,
) -> ApiResult<(KelasOut, String)> {
    if auth.role == ROLE_ADMIN {
        return load_kelas_by_id(conn, materi_kelas_id, true)?
            .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Kelas materi tidak ditemukan.", vec![]));
    }
    let Some((kelas, default_tpl, _)) = load_enrolled_kelas(conn, auth.id)? else {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Anda harus memilih 1 kelas terlebih dahulu.",
            vec![],
        ));
    };
    if materi_kelas_id != kelas.id {
        return Err(err_response(
            StatusCode::FORBIDDEN,
            "Materi ini bukan bagian dari kelas yang Anda ikuti.",
            vec![],
        ));
    }
    Ok((kelas, default_tpl))
}

fn write_elearning_upload(
    upload_dir: &str,
    original_name: &str,
    bytes: &[u8],
) -> ApiResult<(String, String)> {
    std::fs::create_dir_all(upload_dir).map_err(|_| {
        err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to create upload directory.",
            vec![],
        )
    })?;
    let ext = original_name.rsplit('.').next().unwrap_or("bin").to_lowercase();
    let stored_name = format!("{}.{}", hex_token(16), ext);
    let path = format!("{upload_dir}/{stored_name}");
    std::fs::write(&path, bytes).map_err(|_| {
        err_response(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Failed to store uploaded file.",
            vec![],
        )
    })?;
    Ok((stored_name, path))
}

fn insert_elearning_file(
    conn: &Connection,
    user_id: i64,
    entity: (&str, i64),
    original_name: &str,
    stored_name: &str,
    mime: &str,
    size_bytes: usize,
) -> ApiResult<i64> {
    let now = epoch_seconds() as i64;
    conn.execute(
        "INSERT INTO files (original_name, stored_name, size_bytes, mime, visibility, entity_type, entity_id, uploaded_by, created_at)
         VALUES (?1, ?2, ?3, ?4, 'elearning', ?5, ?6, ?7, ?8)",
        params![
            original_name,
            stored_name,
            size_bytes as i64,
            mime,
            entity.0,
            entity.1,
            user_id,
            now
        ],
    )
    .map_err(db_err)?;
    Ok(conn.last_insert_rowid())
}

fn collect_and_delete_file_ids(tx: &Connection, ids: &[i64]) -> ApiResult<Vec<String>> {
    let mut names = Vec::new();
    for &fid in ids {
        if let Some(stored) = tx
            .query_row("SELECT stored_name FROM files WHERE id = ?1", params![fid], |r| {
                r.get::<_, String>(0)
            })
            .optional()
            .map_err(db_err)?
        {
            tx.execute("DELETE FROM files WHERE id = ?1", params![fid])
                .map_err(db_err)?;
            names.push(stored);
        }
    }
    Ok(names)
}

fn remove_uploaded_files(upload_dir: &str, stored_names: &[String]) {
    for name in stored_names {
        let _ = std::fs::remove_file(format!("{upload_dir}/{name}"));
    }
}

fn serve_elearning_file(state: &AppState, file_id: i64, attachment: bool) -> ApiResult<Response> {
    let (original_name, stored_name, visibility): (String, String, String) = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT original_name, stored_name, visibility FROM files WHERE id = ?1",
            params![file_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "File tidak ditemukan.", vec![]))?
    };
    if visibility != "elearning" {
        return Err(err_response(StatusCode::NOT_FOUND, "File tidak ditemukan.", vec![]));
    }
    let ext = stored_name.rsplit('.').next().unwrap_or("").to_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    };
    let path = format!("{}/{}", state.upload_dir, stored_name);
    let bytes = std::fs::read(&path)
        .map_err(|_| err_response(StatusCode::NOT_FOUND, "File fisik tidak ditemukan.", vec![]))?;
    let disp = if attachment { "attachment" } else { "inline" };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(
            header::CONTENT_DISPOSITION,
            format!("{disp}; filename=\"{}\"", original_name.replace('"', "")),
        )
        .body(Body::from(bytes))
        .map_err(|_| err_response(StatusCode::INTERNAL_SERVER_ERROR, "Failed to build response.", vec![]))
}

// ---------------------------------------------------------------------------
// Auto-Check Engine (Text, Number, Choice, Network, Camera, CapCut, Code)
// ---------------------------------------------------------------------------

fn parse_ipv4(ip: &str) -> Option<u32> {
    let parts: Vec<&str> = ip.trim().split('.').collect();
    if parts.len() != 4 {
        return None;
    }
    let mut acc: u32 = 0;
    for p in parts {
        let octet: u8 = p.parse().ok()?;
        acc = (acc << 8) | u32::from(octet);
    }
    Some(acc)
}

fn same_subnet(ip_a: &str, mask_a: &str, ip_b: &str, mask_b: &str) -> bool {
    let (Some(a), Some(ma), Some(b), Some(mb)) = (
        parse_ipv4(ip_a),
        parse_ipv4(mask_a),
        parse_ipv4(ip_b),
        parse_ipv4(mask_b),
    ) else {
        return false;
    };
    ma != 0 && ma == mb && (a & ma) == (b & mb)
}

fn evaluate_network_lab(template: &Value, payload: &Value, lab_checks: &mut Vec<Value>) {
    let Some(expected) = template.get("expected_config") else {
        return;
    };
    let nodes = payload
        .get("nodes")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let links = payload
        .get("links")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();

    let mut by_label: HashMap<String, &Value> = HashMap::new();
    let mut id_to_label: HashMap<String, String> = HashMap::new();
    for n in &nodes {
        let id = n.get("id").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
        let label = n.get("label").and_then(|v| v.as_str()).unwrap_or("").trim().to_lowercase();
        if !id.is_empty() && !label.is_empty() {
            id_to_label.insert(id, label.clone());
        }
        if !label.is_empty() {
            by_label.insert(label, n);
        }
    }

    if let Some(req_nodes) = expected.get("required_nodes").and_then(|v| v.as_array()) {
        for rn in req_nodes {
            let label_raw = rn.get("label").and_then(|v| v.as_str()).unwrap_or("");
            let key = label_raw.trim().to_lowercase();
            let Some(student_node) = by_label.get(&key) else {
                lab_checks.push(json!({
                    "key": format!("node:{key}"),
                    "label": format!("Konfigurasi perangkat {label_raw}"),
                    "manual": false,
                    "passed": false,
                    "detail": "Perangkat tidak ditemukan pada topologi."
                }));
                continue;
            };
            let mut errs = Vec::new();
            for field in ["type", "ip", "mask", "gateway"] {
                if let Some(exp) = rn.get(field).and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
                    let got = student_node
                        .get(field)
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim();
                    if !got.eq_ignore_ascii_case(exp.trim()) {
                        errs.push(format!("{field} diharapkan '{exp}', ditemukan '{got}'"));
                    }
                }
            }
            if let Some(exp_vlan) = rn.get("vlan").and_then(|v| v.as_i64()) {
                let got_vlan = student_node.get("vlan").and_then(|v| v.as_i64()).unwrap_or(0);
                if got_vlan != exp_vlan {
                    errs.push(format!("vlan diharapkan {exp_vlan}, ditemukan {got_vlan}"));
                }
            }
            let passed = errs.is_empty();
            lab_checks.push(json!({
                "key": format!("node:{key}"),
                "label": format!("Konfigurasi perangkat {label_raw}"),
                "manual": false,
                "passed": passed,
                "detail": if passed { "Sesuai target admin.".to_string() } else { errs.join("; ") }
            }));
        }
    }

    if let Some(req_links) = expected.get("required_links").and_then(|v| v.as_array()) {
        for rl in req_links {
            let a_raw = rl.get("from_label").and_then(|v| v.as_str()).unwrap_or("");
            let b_raw = rl.get("to_label").and_then(|v| v.as_str()).unwrap_or("");
            let cable_exp = rl.get("cable").and_then(|v| v.as_str()).unwrap_or("").trim();
            let a = a_raw.trim().to_lowercase();
            let b = b_raw.trim().to_lowercase();
            let found = links.iter().any(|l| {
                let lf = l.get("from").and_then(|v| v.as_str()).unwrap_or("");
                let lt = l.get("to").and_then(|v| v.as_str()).unwrap_or("");
                let lc = l.get("cable").and_then(|v| v.as_str()).unwrap_or("").trim();
                let la = id_to_label.get(lf).map(String::as_str).unwrap_or("");
                let lb = id_to_label.get(lt).map(String::as_str).unwrap_or("");
                let pair_ok = (la == a && lb == b) || (la == b && lb == a);
                let cable_ok = cable_exp.is_empty() || lc.eq_ignore_ascii_case(cable_exp);
                pair_ok && cable_ok
            });
            lab_checks.push(json!({
                "key": format!("link:{a}-{b}"),
                "label": format!("Koneksi {a_raw} <-> {b_raw}"),
                "manual": false,
                "passed": found,
                "detail": if found { "Kabel terhubung sesuai target.".to_string() } else { "Kabel belum terhubung atau jenis kabel salah.".to_string() }
            }));
        }
    }

    if let Some(req_pings) = expected.get("required_pings").and_then(|v| v.as_array()) {
        let mut adj: HashMap<String, Vec<String>> = HashMap::new();
        for l in &links {
            let lf = l.get("from").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let lt = l.get("to").and_then(|v| v.as_str()).unwrap_or("").to_string();
            if !lf.is_empty() && !lt.is_empty() {
                adj.entry(lf.clone()).or_default().push(lt.clone());
                adj.entry(lt).or_default().push(lf);
            }
        }
        for rp in req_pings {
            let from_raw = rp.get("from_label").and_then(|v| v.as_str()).unwrap_or("");
            let to_raw = rp.get("to_label").and_then(|v| v.as_str()).unwrap_or("");
            let from_key = from_raw.trim().to_lowercase();
            let to_key = to_raw.trim().to_lowercase();
            let ok = (|| {
                let na = by_label.get(&from_key)?;
                let nb = by_label.get(&to_key)?;
                let id_a = na.get("id").and_then(|v| v.as_str())?;
                let id_b = nb.get("id").and_then(|v| v.as_str())?;
                let ip_a = na.get("ip").and_then(|v| v.as_str()).unwrap_or("");
                let mask_a = na.get("mask").and_then(|v| v.as_str()).unwrap_or("");
                let ip_b = nb.get("ip").and_then(|v| v.as_str()).unwrap_or("");
                let mask_b = nb.get("mask").and_then(|v| v.as_str()).unwrap_or("");
                if parse_ipv4(ip_a).is_none() || parse_ipv4(ip_b).is_none() {
                    return None;
                }
                let mut seen = HashSet::new();
                let mut q = VecDeque::new();
                seen.insert(id_a.to_string());
                q.push_back(id_a.to_string());
                let mut has_router = false;
                let mut reached = false;
                while let Some(cur) = q.pop_front() {
                    if cur == id_b {
                        reached = true;
                    }
                    if let Some(node_obj) = nodes.iter().find(|n| n.get("id").and_then(|v| v.as_str()) == Some(cur.as_str()))
                        && node_obj.get("type").and_then(|v| v.as_str()) == Some("router")
                    {
                        has_router = true;
                    }
                    if let Some(neighbors) = adj.get(&cur) {
                        for next in neighbors {
                            if seen.insert(next.clone()) {
                                q.push_back(next.clone());
                            }
                        }
                    }
                }
                if !reached {
                    return None;
                }
                if same_subnet(ip_a, mask_a, ip_b, mask_b) {
                    return Some(());
                }
                let gw_a = na.get("gateway").and_then(|v| v.as_str()).unwrap_or("");
                let gw_b = nb.get("gateway").and_then(|v| v.as_str()).unwrap_or("");
                if has_router && parse_ipv4(gw_a).is_some() && parse_ipv4(gw_b).is_some() {
                    Some(())
                } else {
                    None
                }
            })()
            .is_some();
            lab_checks.push(json!({
                "key": format!("ping:{from_key}->{to_key}"),
                "label": format!("Uji konektivitas ping {from_raw} -> {to_raw}"),
                "manual": false,
                "passed": ok,
                "detail": if ok { "Ping berhasil dalam simulasi topologi.".to_string() } else { "Topologi belum terhubung atau konfigurasi IP/subnet tidak cocok.".to_string() }
            }));
        }
    }
}

fn evaluate_cinema_lab(template: &Value, payload: &Value, lab_checks: &mut Vec<Value>) {
    let modes: Vec<String> = template
        .get("enabled_modes")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let camera_enabled = modes.is_empty() || modes.iter().any(|m| m == "virtual_camera");
    let timeline_enabled = modes.is_empty() || modes.iter().any(|m| m == "timeline_editor");

    if camera_enabled
        && let Some(target) = template.get("camera_target").and_then(|v| v.as_object())
    {
        let cam = payload.get("camera").and_then(|v| v.as_object());
        let get_num = |k: &str| cam.and_then(|c| c.get(k)).and_then(|v| v.as_f64());
        let get_str = |k: &str| cam.and_then(|c| c.get(k)).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();

        if target.contains_key("iso_min") || target.contains_key("iso_max") {
            let min = target.get("iso_min").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let max = target.get("iso_max").and_then(|v| v.as_f64()).unwrap_or(f64::MAX);
            let got = get_num("iso").unwrap_or(-1.0);
            let ok = got >= min && got <= max;
            lab_checks.push(json!({
                "key": "camera:iso",
                "label": "Kamera Virtual: ISO",
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("ISO {got} berada dalam rentang target.") } else { format!("ISO {got} di luar rentang target ({min}-{max}).") }
            }));
        }
        if target.contains_key("aperture_min") || target.contains_key("aperture_max") {
            let min = target.get("aperture_min").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let max = target.get("aperture_max").and_then(|v| v.as_f64()).unwrap_or(f64::MAX);
            let got = get_num("aperture").unwrap_or(-1.0);
            let ok = got >= min && got <= max;
            lab_checks.push(json!({
                "key": "camera:aperture",
                "label": "Kamera Virtual: Aperture (f-stop)",
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("f/{got} sesuai rentang target.") } else { format!("f/{got} di luar rentang f/{min}-f/{max}.") }
            }));
        }
        if target.contains_key("kelvin_min") || target.contains_key("kelvin_max") {
            let min = target.get("kelvin_min").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let max = target.get("kelvin_max").and_then(|v| v.as_f64()).unwrap_or(f64::MAX);
            let got = get_num("kelvin").unwrap_or(-1.0);
            let ok = got >= min && got <= max;
            lab_checks.push(json!({
                "key": "camera:kelvin",
                "label": "Kamera Virtual: White Balance (Kelvin)",
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("{got}K sesuai rentang.") } else { format!("{got}K di luar rentang {min}-{max}K.") }
            }));
        }
        if let Some(shutters) = target.get("shutter_targets").and_then(|v| v.as_array())
            && !shutters.is_empty()
        {
            let got = get_str("shutter");
            let ok = shutters
                .iter()
                .filter_map(|v| v.as_str())
                .any(|s| s.trim().eq_ignore_ascii_case(&got));
            lab_checks.push(json!({
                "key": "camera:shutter",
                "label": "Kamera Virtual: Shutter Speed",
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("Shutter {got} sesuai target.") } else { format!("Shutter '{got}' belum sesuai target.") }
            }));
        }
        if let Some(focals) = target.get("focal_targets").and_then(|v| v.as_array())
            && !focals.is_empty()
        {
            let got = get_num("focal_mm").unwrap_or(-1.0);
            let ok = focals
                .iter()
                .filter_map(|v| v.as_f64())
                .any(|f| (f - got).abs() < 0.01);
            lab_checks.push(json!({
                "key": "camera:focal",
                "label": "Kamera Virtual: Focal Length",
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("{got}mm sesuai target.") } else { format!("{got}mm belum sesuai target.") }
            }));
        }
        if let Some(req_grid) = target.get("grid_required").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            let got = get_str("grid");
            let ok = got.eq_ignore_ascii_case(req_grid.trim());
            lab_checks.push(json!({
                "key": "camera:grid",
                "label": "Kamera Virtual: Framing Grid",
                "manual": false,
                "passed": ok,
                "detail": if ok { "Grid sesuai.".to_string() } else { format!("Grid diharapkan '{req_grid}'.") }
            }));
        }
    }

    if timeline_enabled
        && let Some(t_target) = template.get("timeline_target").and_then(|v| v.as_object())
    {
        let mut clips = payload
            .get("timeline_clips")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        clips.sort_by(|a, b| {
            let sa = a.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let sb = b.get("start").and_then(|v| v.as_f64()).unwrap_or(0.0);
            sa.partial_cmp(&sb).unwrap_or(std::cmp::Ordering::Equal)
        });

        if let Some(exp_order) = t_target.get("expected_order").and_then(|v| v.as_array())
            && !exp_order.is_empty()
        {
            let expected_labels: Vec<String> = exp_order
                .iter()
                .filter_map(|v| v.as_str())
                .map(|s| s.trim().to_lowercase())
                .collect();
            let student_video_labels: Vec<String> = clips
                .iter()
                .filter(|c| c.get("track").and_then(|v| v.as_str()).unwrap_or("video") == "video")
                .filter_map(|c| c.get("label").and_then(|v| v.as_str()))
                .map(|s| s.trim().to_lowercase())
                .filter(|lbl| expected_labels.contains(lbl))
                .collect();
            // Require target clips in exact sequence without out-of-order duplicates.
            let ok = student_video_labels == expected_labels;
            lab_checks.push(json!({
                "key": "timeline:order",
                "label": "CapCut Lite: Urutan Klip Video",
                "manual": false,
                "passed": ok,
                "detail": if ok { "Urutan klip video sesuai susunan target.".to_string() } else { "Urutan klip video belum sesuai susunan target admin.".to_string() }
            }));
        }

        if let Some(min_clips) = t_target.get("min_clips").and_then(|v| v.as_u64()) {
            let ok = clips.len() as u64 >= min_clips;
            lab_checks.push(json!({
                "key": "timeline:min_clips",
                "label": format!("CapCut Lite: Minimal {min_clips} Klip"),
                "manual": false,
                "passed": ok,
                "detail": if ok { format!("Terdapat {} klip di timeline.", clips.len()) } else { format!("Minimal {min_clips} klip, baru ada {}.", clips.len()) }
            }));
        }

        if let Some(req_tracks) = t_target.get("required_tracks").and_then(|v| v.as_array()) {
            for rt in req_tracks {
                let track = rt.as_str().unwrap_or("").trim().to_lowercase();
                if track.is_empty() {
                    continue;
                }
                let ok = clips.iter().any(|c| {
                    c.get("track")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .trim()
                        .eq_ignore_ascii_case(&track)
                });
                lab_checks.push(json!({
                    "key": format!("timeline:track:{track}"),
                    "label": format!("CapCut Lite: Track '{track}'"),
                    "manual": false,
                    "passed": ok,
                    "detail": if ok { format!("Track '{track}' terisi.") } else { format!("Track '{track}' masih kosong.") }
                }));
            }
        }
    }
}

fn evaluate_programming_lab(template: &Value, payload: &Value, lab_checks: &mut Vec<Value>) {
    if template.get("require_bootstrap").and_then(|v| v.as_bool()) == Some(true) {
        let used = payload.get("use_bootstrap").and_then(|v| v.as_bool()) == Some(true);
        lab_checks.push(json!({
            "key": "code:bootstrap",
            "label": "Bootstrap 5 aktif pada workspace",
            "manual": false,
            "passed": used,
            "detail": if used { "Bootstrap 5 aktif.".to_string() } else { "Bootstrap 5 wajib diaktifkan.".to_string() }
        }));
    }
    let Some(checks) = template.get("code_checks").and_then(|v| v.as_array()) else {
        return;
    };
    let files = payload.get("files").and_then(|v| v.as_object());
    for (i, chk) in checks.iter().enumerate() {
        let track = chk.get("track").and_then(|v| v.as_str()).unwrap_or("html").trim().to_lowercase();
        let label = chk
            .get("label")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("Pengecekan Kode");
        let case_sensitive = chk.get("case_sensitive").and_then(|v| v.as_bool()).unwrap_or(false);
        let code_raw = files
            .and_then(|f| f.get(&track))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let code_cmp = if case_sensitive {
            code_raw.to_string()
        } else {
            code_raw.to_lowercase()
        };

        let mut errs = Vec::new();
        if let Some(must) = chk.get("must_contain").and_then(|v| v.as_array()) {
            for m in must {
                if let Some(needle) = m.as_str() {
                    let cmp = if case_sensitive { needle.to_string() } else { needle.to_lowercase() };
                    if !code_cmp.contains(&cmp) {
                        errs.push(format!("harus memuat '{needle}' di {track}"));
                    }
                }
            }
        }
        if let Some(must_not) = chk.get("must_not_contain").and_then(|v| v.as_array()) {
            for mn in must_not {
                if let Some(needle) = mn.as_str() {
                    let cmp = if case_sensitive { needle.to_string() } else { needle.to_lowercase() };
                    if code_cmp.contains(&cmp) {
                        errs.push(format!("tidak boleh memuat '{needle}' di {track}"));
                    }
                }
            }
        }
        let passed = errs.is_empty();
        lab_checks.push(json!({
            "key": format!("code:{track}:{i}"),
            "label": label,
            "manual": false,
            "passed": passed,
            "detail": if passed { "Kode memenuhi aturan.".to_string() } else { errs.join("; ") }
        }));
    }
}

fn evaluate_design_lab(
    template: &Value,
    payload: &Value,
    selected_tool: &str,
    design_url: &str,
    lampiran_file_id: Option<i64>,
    lab_checks: &mut Vec<Value>,
) {
    let policy = template
        .get("tool_policy")
        .and_then(|v| v.as_str())
        .unwrap_or("choice");
    let tool_ok = match policy {
        "figma" => selected_tool == "figma",
        "canva" => selected_tool == "canva",
        _ => matches!(selected_tool, "figma" | "canva"),
    };
    lab_checks.push(json!({
        "key": "design:tool",
        "label": "Pemilihan Tool Desain (Figma / Canva)",
        "manual": false,
        "passed": tool_ok,
        "detail": if tool_ok { format!("Tool dipilih: {selected_tool}.") } else { format!("Tool tidak sesuai kebijakan ({policy}).") }
    }));

    let blocks_len = payload
        .get("wireframe")
        .and_then(|w| w.get("blocks"))
        .and_then(|b| b.as_array())
        .map(|a| a.len())
        .unwrap_or(0);
    lab_checks.push(json!({
        "key": "design:wireframe",
        "label": "Low-Fidelity Wireframe Terisi",
        "manual": false,
        "passed": blocks_len > 0,
        "detail": if blocks_len > 0 { format!("{blocks_len} blok wireframe tersusun.") } else { "Minimal 1 blok wireframe harus disusun.".to_string() }
    }));

    let has_artifact = !design_url.is_empty() || lampiran_file_id.is_some();
    lab_checks.push(json!({
        "key": "design:manual_review",
        "label": "Pemeriksaan Manual Desain Canva/Figma & Gambar oleh Admin",
        "manual": true,
        "passed": false,
        "detail": if has_artifact { "Link/gambar hasil desain terkirim, menunggu pemeriksaan manual admin.".to_string() } else { "Belum melampirkan link desain atau gambar ekspor.".to_string() }
    }));
}

struct EvalInput<'a> {
    lab_type: &'a str,
    mode_aktivitas: &'a str,
    template_config: &'a Value,
    form_schema: &'a Value,
    form_answers: &'a Value,
    lab_payload: &'a Value,
    selected_tool: &'a str,
    design_url: &'a str,
    lampiran_file_id: Option<i64>,
}

fn evaluate_submission(eval: &EvalInput<'_>) -> (Value, Option<i64>) {
    let EvalInput {
        lab_type,
        mode_aktivitas,
        template_config,
        form_schema,
        form_answers,
        lab_payload,
        selected_tool,
        design_url,
        lampiran_file_id,
    } = *eval;
    let mut form_checks = Vec::new();
    let answers_obj = form_answers.as_object();
    if let Some(questions) = form_schema.as_array() {
        for q in questions {
            let qid = q.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let question = q.get("question").and_then(|v| v.as_str()).unwrap_or("");
            let qtype = q.get("type").and_then(|v| v.as_str()).unwrap_or("text").trim().to_lowercase();
            let student_val = answers_obj.and_then(|m| m.get(&qid));

            if qtype == "essay" {
                let txt = student_val.and_then(|v| v.as_str()).unwrap_or("").trim();
                form_checks.push(json!({
                    "id": qid,
                    "question": question,
                    "type": qtype,
                    "manual": true,
                    "passed": false,
                    "detail": if txt.is_empty() { "Jawaban esai kosong." } else { "Jawaban esai dicatat, diperiksa manual admin." }
                }));
                continue;
            }

            let expected = q.get("answer");
            if qtype == "number" {
                let exp_num = expected.and_then(|v| {
                    v.as_f64().or_else(|| {
                        v.as_str()
                            .filter(|s| !s.trim().is_empty())
                            .and_then(|s| s.trim().parse::<f64>().ok())
                    })
                });
                let Some(e) = exp_num else {
                    form_checks.push(json!({
                        "id": qid,
                        "question": question,
                        "type": qtype,
                        "manual": true,
                        "passed": false,
                        "detail": "Tidak ada kunci otomatis; diperiksa admin."
                    }));
                    continue;
                };
                let tol = q.get("tolerance").and_then(|v| v.as_f64()).unwrap_or(0.001);
                let got_num = student_val.and_then(|v| {
                    v.as_f64().or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
                });
                let passed = got_num.is_some_and(|g| (e - g).abs() <= tol);
                form_checks.push(json!({
                    "id": qid,
                    "question": question,
                    "type": qtype,
                    "manual": false,
                    "passed": passed,
                    "detail": if passed { "Angka cocok.".to_string() } else { "Jawaban angka belum sesuai.".to_string() }
                }));
            } else {
                let exp_raw = expected.and_then(|v| v.as_str()).unwrap_or("").trim();
                if exp_raw.is_empty() {
                    form_checks.push(json!({
                        "id": qid,
                        "question": question,
                        "type": qtype,
                        "manual": true,
                        "passed": false,
                        "detail": "Tidak ada kunci otomatis; diperiksa admin."
                    }));
                    continue;
                }
                let got_str = student_val
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let passed = exp_raw
                    .split('|')
                    .map(|alt| alt.trim().to_lowercase())
                    .filter(|alt| !alt.is_empty())
                    .any(|alt| alt == got_str);
                form_checks.push(json!({
                    "id": qid,
                    "question": question,
                    "type": qtype,
                    "manual": false,
                    "passed": passed,
                    "detail": if passed { "Jawaban sesuai.".to_string() } else { "Jawaban belum sesuai.".to_string() }
                }));
            }
        }
    }

    let mut lab_checks = Vec::new();
    if mode_aktivitas == "lab_and_form" {
        match lab_type {
            "network" => evaluate_network_lab(template_config, lab_payload, &mut lab_checks),
            "cinema" => evaluate_cinema_lab(template_config, lab_payload, &mut lab_checks),
            "programming" => evaluate_programming_lab(template_config, lab_payload, &mut lab_checks),
            "design" => evaluate_design_lab(
                template_config,
                lab_payload,
                selected_tool,
                design_url,
                lampiran_file_id,
                &mut lab_checks,
            ),
            _ => {}
        }
    }

    let mut auto_total = 0usize;
    let mut auto_passed = 0usize;
    let mut manual_count = 0usize;
    for item in form_checks.iter().chain(lab_checks.iter()) {
        if item.get("manual").and_then(|v| v.as_bool()) == Some(true) {
            manual_count += 1;
        } else {
            auto_total += 1;
            if item.get("passed").and_then(|v| v.as_bool()) == Some(true) {
                auto_passed += 1;
            }
        }
    }
    let auto_score = if auto_total > 0 {
        Some(((auto_passed as f64 / auto_total as f64) * 100.0).round() as i64)
    } else {
        None
    };

    let report = json!({
        "form_checks": form_checks,
        "lab_checks": lab_checks,
        "auto_passed_count": auto_passed,
        "auto_total_count": auto_total,
        "manual_items_count": manual_count,
        "manual_review_required": manual_count > 0 || (lab_type == "design" && mode_aktivitas == "lab_and_form")
    });
    (report, auto_score)
}

// ---------------------------------------------------------------------------
// Public Endpoints
// ---------------------------------------------------------------------------

async fn public_list_kelas(State(state): State<AppState>) -> ApiResult<Json<Vec<KelasOut>>> {
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT k.id, k.slug, k.nama, k.deskripsi, k.lab_type, k.aktif,
                    (SELECT COUNT(*) FROM elearning_materi m WHERE m.kelas_id = k.id AND m.published = 1) AS materi_count
             FROM elearning_kelas k WHERE k.aktif = 1 ORDER BY k.id ASC",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map([], |r| {
            Ok(KelasOut {
                id: r.get(0)?,
                slug: r.get(1)?,
                nama: r.get(2)?,
                deskripsi: r.get(3)?,
                lab_type: r.get(4)?,
                aktif: r.get::<_, i64>(5)? == 1,
                materi_count: r.get(6)?,
                default_template: None,
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn public_verify_sertifikat(
    State(state): State<AppState>,
    Path(kode): Path<String>,
) -> ApiResult<Json<Value>> {
    let conn = state.db.lock();
    let cert = conn
        .query_row(
            "SELECT id, kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, issued_at FROM elearning_sertifikat WHERE kode = ?1",
            params![kode.trim()],
            sertifikat_from_row,
        )
        .optional()
        .map_err(db_err)?
        .ok_or_else(|| err_response(StatusCode::NOT_FOUND, "Sertifikat tidak ditemukan.", vec![]))?;
    Ok(Json(json!({
        "valid": true,
        "kode": cert.kode,
        "nama_peserta": cert.nama_peserta,
        "nama_kelas": cert.nama_kelas,
        "catatan": cert.catatan,
        "issued_at": cert.issued_at,
    })))
}

// ---------------------------------------------------------------------------
// Learner Endpoints (/api/elearning/*)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct LearnerMeOut {
    pub user_id: i64,
    pub name: String,
    pub role: String,
    pub enrolled_at: Option<i64>,
    pub kelas: Option<KelasOut>,
    pub total_materi: i64,
    pub unlocked_count: i64,
    pub submitted_count: i64,
    pub lulus_count: i64,
    pub sertifikat: Option<SertifikatOut>,
}

async fn learner_me(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Json<LearnerMeOut>> {
    let conn = state.db.lock();
    let enrolled = resolve_target_kelas(&conn, &auth, filter.kelas_id)?;
    let Some((kelas, _, enrolled_at)) = enrolled else {
        return Ok(Json(LearnerMeOut {
            user_id: auth.id,
            name: auth.name,
            role: auth.role,
            enrolled_at: None,
            kelas: None,
            total_materi: 0,
            unlocked_count: 0,
            submitted_count: 0,
            lulus_count: 0,
            sertifikat: None,
        }));
    };
    let unlocked_count: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM elearning_progress p JOIN elearning_materi m ON m.id = p.materi_id
             WHERE p.user_id = ?1 AND m.kelas_id = ?2 AND m.published = 1 AND p.gate_status = 'unlocked'",
            params![auth.id, kelas.id],
            |r| r.get(0),
        )
        .map_err(db_err)?;
    let (submitted_count, lulus_count): (i64, i64) = conn
        .query_row(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN s.status = 'lulus' THEN 1 ELSE 0 END), 0)
             FROM elearning_submissions s JOIN elearning_materi m ON m.id = s.materi_id
             WHERE s.user_id = ?1 AND m.kelas_id = ?2 AND m.published = 1",
            params![auth.id, kelas.id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(db_err)?;
    let sertifikat = conn
        .query_row(
            "SELECT id, kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, issued_at
             FROM elearning_sertifikat WHERE user_id = ?1 AND kelas_id = ?2",
            params![auth.id, kelas.id],
            sertifikat_from_row,
        )
        .optional()
        .map_err(db_err)?;
    let total_materi = kelas.materi_count;
    Ok(Json(LearnerMeOut {
        user_id: auth.id,
        name: auth.name,
        role: auth.role,
        enrolled_at: Some(enrolled_at),
        kelas: Some(kelas),
        total_materi,
        unlocked_count,
        submitted_count,
        lulus_count,
        sertifikat,
    }))
}

#[derive(Debug, Deserialize, Default)]
pub struct EnrollInput {
    pub kelas_id: Option<i64>,
}

async fn learner_enroll(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Json(input): Json<EnrollInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let Some(kelas_id) = input.kelas_id else {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "kelas_id wajib diisi.",
            vec!["kelas_id".to_string()],
        ));
    };
    let now = epoch_seconds() as i64;
    let is_admin = auth.role == ROLE_ADMIN;
    let kelas = {
        let conn = state.db.lock();
        if !is_admin && let Some((existing, _, _)) = load_enrolled_kelas(&conn, auth.id)? {
            return Err(err_response(
                StatusCode::CONFLICT,
                format!(
                    "Anda sudah terdaftar di kelas '{}' dan hanya boleh memilih 1 kelas. Hubungi admin untuk reset.",
                    existing.nama
                ),
                vec!["kelas_id".to_string()],
            ));
        }
        let k: Option<KelasOut> = conn
            .query_row(
                "SELECT id, slug, nama, deskripsi, lab_type, aktif,
                        (SELECT COUNT(*) FROM elearning_materi m WHERE m.kelas_id = elearning_kelas.id AND m.published = 1) AS materi_count
                 FROM elearning_kelas WHERE id = ?1 AND (?2 = 1 OR aktif = 1)",
                params![kelas_id, if is_admin { 1 } else { 0 }],
                |r| {
                    Ok(KelasOut {
                        id: r.get(0)?,
                        slug: r.get(1)?,
                        nama: r.get(2)?,
                        deskripsi: r.get(3)?,
                        lab_type: r.get(4)?,
                        aktif: r.get::<_, i64>(5)? == 1,
                        materi_count: r.get(6)?,
                        default_template: None,
                    })
                },
            )
            .optional()
            .map_err(db_err)?;
        let Some(kelas) = k else {
            return Err(err_response(StatusCode::NOT_FOUND, "Kelas tidak ditemukan atau nonaktif.", vec![]));
        };
        conn.execute(
            "INSERT INTO elearning_enrollments (user_id, kelas_id, enrolled_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(user_id) DO UPDATE SET kelas_id = excluded.kelas_id, enrolled_at = excluded.enrolled_at",
            params![auth.id, kelas.id, now],
        )
        .map_err(db_err)?;
        kelas
    };
    state.db.audit(Some(auth.id), "elearning.enroll", "elearning_kelas", kelas.id, &kelas.nama);
    Ok((
        StatusCode::CREATED,
        Json(json!({ "ok": true, "enrolled_at": now, "kelas": kelas })),
    ))
}

#[derive(Debug, Serialize)]
pub struct LearnerMateriSummary {
    pub id: i64,
    pub kelas_id: i64,
    pub kelas_nama: String,
    pub urutan: i64,
    pub judul: String,
    pub ringkasan: String,
    pub platform: String,
    pub video_url: String,
    pub mode_aktivitas: String,
    pub wajib: bool,
    pub gate_status: String,
    pub proof_status: String,
    pub audit_note: String,
    pub absen_at: Option<i64>,
    pub submission_status: Option<String>,
    pub auto_score: Option<i64>,
    pub final_score: Option<i64>,
    pub feedback: String,
}

async fn learner_list_materi(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Json<Vec<LearnerMateriSummary>>> {
    let conn = state.db.lock();
    let target_kelas_id: Option<i64> = if auth.role == ROLE_ADMIN {
        filter.kelas_id
    } else {
        let Some((kelas, _, _)) = load_enrolled_kelas(&conn, auth.id)? else {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Anda harus memilih 1 kelas terlebih dahulu.",
                vec![],
            ));
        };
        Some(kelas.id)
    };
    let mut stmt = conn
        .prepare(
            "SELECT m.id, m.kelas_id, k.nama, m.urutan, m.judul, m.ringkasan, m.platform, m.video_url, m.mode_aktivitas, m.wajib,
                    COALESCE(p.gate_status, 'locked') AS gate_status,
                    COALESCE(p.proof_status, 'pending') AS proof_status,
                    COALESCE(p.audit_note, '') AS audit_note,
                    p.absen_at,
                    s.status AS sub_status,
                    s.auto_score,
                    s.final_score,
                    COALESCE(s.feedback, '') AS feedback
             FROM elearning_materi m
             JOIN elearning_kelas k ON k.id = m.kelas_id
             LEFT JOIN elearning_progress p ON p.materi_id = m.id AND p.user_id = ?1
             LEFT JOIN elearning_submissions s ON s.materi_id = m.id AND s.user_id = ?1
             WHERE (?2 IS NULL OR m.kelas_id = ?2) AND m.published = 1
             ORDER BY m.kelas_id ASC, m.urutan ASC, m.id ASC",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(params![auth.id, target_kelas_id], |r| {
            Ok(LearnerMateriSummary {
                id: r.get(0)?,
                kelas_id: r.get(1)?,
                kelas_nama: r.get(2)?,
                urutan: r.get(3)?,
                judul: r.get(4)?,
                ringkasan: r.get(5)?,
                platform: r.get(6)?,
                video_url: r.get(7)?,
                mode_aktivitas: r.get(8)?,
                wajib: r.get::<_, i64>(9)? == 1,
                gate_status: r.get(10)?,
                proof_status: r.get(11)?,
                audit_note: r.get(12)?,
                absen_at: r.get(13)?,
                submission_status: r.get(14)?,
                auto_score: r.get(15)?,
                final_score: r.get(16)?,
                feedback: r.get(17)?,
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Serialize)]
pub struct LearnerMateriDetail {
    pub id: i64,
    pub kelas: KelasOut,
    pub urutan: i64,
    pub judul: String,
    pub ringkasan: String,
    pub platform: String,
    pub video_url: String,
    pub mode_aktivitas: String,
    pub wajib: bool,
    pub template_config: Value,
    pub form_schema: Value,
    pub progress: Option<ProgressOut>,
    pub submission: Option<SubmissionOut>,
}

struct MateriDetailRow {
    kelas_id: i64,
    urutan: i64,
    judul: String,
    ringkasan: String,
    platform: String,
    video_url: String,
    mode_aktivitas: String,
    template_id: Option<i64>,
    override_json: Option<String>,
    form_raw: String,
    wajib: i64,
}

async fn learner_get_materi(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<LearnerMateriDetail>> {
    let conn = state.db.lock();
    let is_admin = auth.role == ROLE_ADMIN;
    let row = conn
        .query_row(
            "SELECT kelas_id, urutan, judul, ringkasan, platform, video_url, mode_aktivitas, template_id, template_override_json, form_schema_json, wajib
             FROM elearning_materi WHERE id = ?1 AND (?2 = 1 OR published = 1)",
            params![id, if is_admin { 1 } else { 0 }],
            |r| {
                Ok(MateriDetailRow {
                    kelas_id: r.get(0)?,
                    urutan: r.get(1)?,
                    judul: r.get(2)?,
                    ringkasan: r.get(3)?,
                    platform: r.get(4)?,
                    video_url: r.get(5)?,
                    mode_aktivitas: r.get(6)?,
                    template_id: r.get(7)?,
                    override_json: r.get(8)?,
                    form_raw: r.get(9)?,
                    wajib: r.get(10)?,
                })
            },
        )
        .optional()
        .map_err(db_err)?;
    let Some(MateriDetailRow {
        kelas_id: m_kelas_id,
        urutan,
        judul,
        ringkasan,
        platform,
        video_url,
        mode_aktivitas,
        template_id,
        override_json,
        form_raw,
        wajib,
    }) = row
    else {
        return Err(err_response(StatusCode::NOT_FOUND, "Materi tidak ditemukan.", vec![]));
    };
    let (kelas, default_tpl) = resolve_materi_access(&conn, &auth, m_kelas_id)?;
    let resolved_tpl = resolve_materi_template_config(
        &conn,
        &default_tpl,
        template_id,
        override_json.as_deref(),
    );
    let sanitized_tpl = if mode_aktivitas == "lab_and_form" {
        sanitize_template_for_learner(&kelas.lab_type, &resolved_tpl)
    } else {
        json!({})
    };
    let sanitized_form = sanitize_form_schema(&parse_json_value(&form_raw, json!([])));
    let progress = conn
        .query_row(
            "SELECT id, user_id, materi_id, social_username, like_proof_file_id, gate_status, proof_status, audit_note, absen_at, updated_at
             FROM elearning_progress WHERE user_id = ?1 AND materi_id = ?2",
            params![auth.id, id],
            progress_from_row,
        )
        .optional()
        .map_err(db_err)?;
    let submission = conn
        .query_row(
            "SELECT id, user_id, materi_id, form_answers_json, lab_payload_json, selected_tool, design_url, lampiran_file_id,
                    auto_check_json, auto_score, final_score, status, feedback, submitted_at, updated_at
             FROM elearning_submissions WHERE user_id = ?1 AND materi_id = ?2",
            params![auth.id, id],
            submission_from_row,
        )
        .optional()
        .map_err(db_err)?;

    Ok(Json(LearnerMateriDetail {
        id,
        kelas,
        urutan,
        judul,
        ringkasan,
        platform,
        video_url,
        mode_aktivitas,
        wajib: wajib == 1,
        template_config: sanitized_tpl,
        form_schema: sanitized_form,
        progress,
        submission,
    }))
}

async fn learner_unlock_materi(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    mut multipart: Multipart,
) -> ApiResult<Json<ProgressOut>> {
    {
        let conn = state.db.lock();
        let is_admin = auth.role == ROLE_ADMIN;
        let m_kelas: Option<i64> = conn
            .query_row(
                "SELECT kelas_id FROM elearning_materi WHERE id = ?1 AND (?2 = 1 OR published = 1)",
                params![id, if is_admin { 1 } else { 0 }],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?;
        let Some(kid) = m_kelas else {
            return Err(err_response(StatusCode::NOT_FOUND, "Materi tidak ditemukan.", vec![]));
        };
        resolve_materi_access(&conn, &auth, kid)?;
    }

    let mut social_username = String::new();
    let mut file_data: Option<(String, String, Vec<u8>)> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| err_response(StatusCode::BAD_REQUEST, "Invalid multipart body.", vec![]))?
    {
        match field.name().unwrap_or("") {
            "social_username" => {
                social_username = clean(&field.text().await.unwrap_or_default(), 80);
            }
            "screenshot" | "file" => {
                let original = sanitize_upload_name(field.file_name().unwrap_or("bukti.png"));
                let mime = field.content_type().map(str::to_string).unwrap_or_default();
                let bytes = field.bytes().await.map_err(|_| {
                    err_response(StatusCode::BAD_REQUEST, "Gagal membaca file screenshot.", vec![])
                })?;
                if bytes.len() > MAX_PROOF_BYTES {
                    return Err(err_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "Ukuran screenshot melebihi batas 2 MB.",
                        vec!["screenshot".to_string()],
                    ));
                }
                file_data = Some((original, mime, bytes.to_vec()));
            }
            _ => {}
        }
    }
    let Some((original, mime, bytes)) = file_data else {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Screenshot bukti like wajib diunggah.",
            vec!["screenshot".to_string()],
        ));
    };
    let ext = original.rsplit('.').next().unwrap_or("").to_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg") {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Screenshot bukti like harus berformat PNG, JPG, atau JPEG.",
            vec!["screenshot".to_string()],
        ));
    }

    let (new_stored, new_disk_path) = write_elearning_upload(&state.upload_dir, &original, &bytes)?;

    let now = epoch_seconds() as i64;
    let res: ApiResult<(ProgressOut, Vec<String>)> = (|| {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let old_fid: Option<i64> = tx
            .query_row(
                "SELECT like_proof_file_id FROM elearning_progress WHERE user_id = ?1 AND materi_id = ?2",
                params![auth.id, id],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?
            .flatten();
        let new_fid = insert_elearning_file(
            &tx,
            auth.id,
            ("elearning_proof", id),
            &original,
            &new_stored,
            &mime,
            bytes.len(),
        )?;

        tx.execute(
            "INSERT INTO elearning_progress (user_id, materi_id, social_username, like_proof_file_id, gate_status, proof_status, audit_note, absen_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, 'unlocked', 'pending', '', ?5, ?5)
             ON CONFLICT(user_id, materi_id) DO UPDATE SET
               social_username = excluded.social_username,
               like_proof_file_id = excluded.like_proof_file_id,
               gate_status = 'unlocked',
               proof_status = 'pending',
               audit_note = '',
               audited_by = NULL,
               absen_at = COALESCE(elearning_progress.absen_at, excluded.absen_at),
               updated_at = excluded.updated_at",
            params![auth.id, id, social_username, new_fid, now],
        )
        .map_err(db_err)?;

        let old_stored = match old_fid {
            Some(ofid) => collect_and_delete_file_ids(&tx, &[ofid])?,
            None => Vec::new(),
        };
        let progress = tx
            .query_row(
                "SELECT id, user_id, materi_id, social_username, like_proof_file_id, gate_status, proof_status, audit_note, absen_at, updated_at
                 FROM elearning_progress WHERE user_id = ?1 AND materi_id = ?2",
                params![auth.id, id],
                progress_from_row,
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        Ok((progress, old_stored))
    })();

    let (progress, old_stored) = match res {
        Ok(ok) => ok,
        Err(e) => {
            let _ = std::fs::remove_file(&new_disk_path);
            return Err(e);
        }
    };
    remove_uploaded_files(&state.upload_dir, &old_stored);
    state.db.audit(Some(auth.id), "elearning.unlock", "elearning_materi", id, &social_username);
    Ok(Json(progress))
}

async fn learner_upload_lampiran(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    mut multipart: Multipart,
) -> ApiResult<Json<Value>> {
    {
        let conn = state.db.lock();
        let is_admin = auth.role == ROLE_ADMIN;
        let m_kelas: Option<i64> = conn
            .query_row(
                "SELECT kelas_id FROM elearning_materi WHERE id = ?1 AND (?2 = 1 OR published = 1)",
                params![id, if is_admin { 1 } else { 0 }],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?;
        let Some(kid) = m_kelas else {
            return Err(err_response(StatusCode::NOT_FOUND, "Materi tidak ditemukan.", vec![]));
        };
        resolve_materi_access(&conn, &auth, kid)?;
        if !is_admin {
            let gate: Option<String> = conn
                .query_row(
                    "SELECT gate_status FROM elearning_progress WHERE user_id = ?1 AND materi_id = ?2",
                    params![auth.id, id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(db_err)?;
            if gate.as_deref() != Some("unlocked") {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Unggah screenshot bukti like terlebih dahulu sebelum mengunggah hasil karya.",
                    vec![],
                ));
            }
        }
    }

    let mut file_data: Option<(String, String, Vec<u8>)> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| err_response(StatusCode::BAD_REQUEST, "Invalid multipart body.", vec![]))?
    {
        if field.name() == Some("file") {
            let original = sanitize_upload_name(field.file_name().unwrap_or("karya.png"));
            let mime = field.content_type().map(str::to_string).unwrap_or_default();
            let bytes = field.bytes().await.map_err(|_| {
                err_response(StatusCode::BAD_REQUEST, "Gagal membaca file lampiran.", vec![])
            })?;
            if bytes.len() > MAX_PROOF_BYTES {
                return Err(err_response(
                    StatusCode::PAYLOAD_TOO_LARGE,
                    "Ukuran gambar karya melebihi batas 2 MB.",
                    vec!["file".to_string()],
                ));
            }
            file_data = Some((original, mime, bytes.to_vec()));
        }
    }
    let Some((original, mime, bytes)) = file_data else {
        return Err(err_response(StatusCode::BAD_REQUEST, "Field 'file' wajib diunggah.", vec!["file".to_string()]));
    };
    let ext = original.rsplit('.').next().unwrap_or("").to_lowercase();
    if !matches!(ext.as_str(), "png" | "jpg" | "jpeg") {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Gambar hasil karya harus berformat PNG, JPG, atau JPEG.",
            vec!["file".to_string()],
        ));
    }

    let (stored_name, disk_path) = write_elearning_upload(&state.upload_dir, &original, &bytes)?;
    let res: ApiResult<(i64, Vec<String>)> = (|| {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let mut stmt = tx
            .prepare(
                "SELECT f.id FROM files f
                 WHERE f.visibility = 'elearning'
                   AND f.entity_type = 'elearning_lampiran'
                   AND f.entity_id = ?1
                   AND f.uploaded_by = ?2
                   AND NOT EXISTS (SELECT 1 FROM elearning_submissions s WHERE s.lampiran_file_id = f.id)",
            )
            .map_err(db_err)?;
        let stale_ids = stmt
            .query_map(params![id, auth.id], |r| r.get::<_, i64>(0))
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        drop(stmt);
        let stale_stored = collect_and_delete_file_ids(&tx, &stale_ids)?;
        let fid = insert_elearning_file(
            &tx,
            auth.id,
            ("elearning_lampiran", id),
            &original,
            &stored_name,
            &mime,
            bytes.len(),
        )?;
        tx.commit().map_err(db_err)?;
        Ok((fid, stale_stored))
    })();
    let (fid, stale_stored) = match res {
        Ok(ok) => ok,
        Err(e) => {
            let _ = std::fs::remove_file(&disk_path);
            return Err(e);
        }
    };
    remove_uploaded_files(&state.upload_dir, &stale_stored);
    Ok(Json(json!({
        "file_id": fid,
        "original_name": original,
        "size_bytes": bytes.len(),
    })))
}

#[derive(Debug, Deserialize, Default)]
pub struct SubmitMateriInput {
    #[serde(default)]
    pub form_answers: Value,
    #[serde(default)]
    pub lab_payload: Value,
    #[serde(default)]
    pub selected_tool: String,
    #[serde(default)]
    pub design_url: String,
    pub lampiran_file_id: Option<i64>,
}

struct MateriSubmitRow {
    kelas_id: i64,
    mode_aktivitas: String,
    template_id: Option<i64>,
    override_json: Option<String>,
    form_raw: String,
}

async fn learner_submit_materi(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<SubmitMateriInput>,
) -> ApiResult<Json<SubmissionOut>> {
    let selected_tool = input.selected_tool.trim().to_lowercase();
    let design_url = input.design_url.trim().to_string();
    if !design_url.is_empty() && !is_valid_https_url(&design_url) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Link desain harus berupa URL https:// yang valid.",
            vec!["design_url".to_string()],
        ));
    }

    let now = epoch_seconds() as i64;
    let is_admin = auth.role == ROLE_ADMIN;
    let (out, superseded_stored) = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let m_row = tx
            .query_row(
                "SELECT kelas_id, mode_aktivitas, template_id, template_override_json, form_schema_json
                 FROM elearning_materi WHERE id = ?1 AND (?2 = 1 OR published = 1)",
                params![id, if is_admin { 1 } else { 0 }],
                |r| {
                    Ok(MateriSubmitRow {
                        kelas_id: r.get(0)?,
                        mode_aktivitas: r.get(1)?,
                        template_id: r.get(2)?,
                        override_json: r.get(3)?,
                        form_raw: r.get(4)?,
                    })
                },
            )
            .optional()
            .map_err(db_err)?;
        let Some(MateriSubmitRow {
            kelas_id: m_kelas_id,
            mode_aktivitas,
            template_id,
            override_json,
            form_raw,
        }) = m_row
        else {
            return Err(err_response(StatusCode::NOT_FOUND, "Materi tidak ditemukan.", vec![]));
        };
        let (kelas, default_tpl) = resolve_materi_access(&tx, &auth, m_kelas_id)?;
        if !is_admin {
            let gate: Option<String> = tx
                .query_row(
                    "SELECT gate_status FROM elearning_progress WHERE user_id = ?1 AND materi_id = ?2",
                    params![auth.id, id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(db_err)?;
            if gate.as_deref() != Some("unlocked") {
                return Err(err_response(
                    StatusCode::FORBIDDEN,
                    "Materi masih terkunci. Unggah screenshot bukti like yang valid terlebih dahulu.",
                    vec![],
                ));
            }
        }
        let existing_sub: Option<(String, Option<i64>)> = tx
            .query_row(
                "SELECT status, lampiran_file_id FROM elearning_submissions WHERE user_id = ?1 AND materi_id = ?2",
                params![auth.id, id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_err)?;
        if !is_admin && existing_sub.as_ref().is_some_and(|(st, _)| st == "lulus") {
            return Err(err_response(
                StatusCode::CONFLICT,
                "Submission untuk materi ini sudah dinyatakan lulus oleh admin.",
                vec![],
            ));
        }
        if let Some(fid) = input.lampiran_file_id {
            let owner_ok: Option<i64> = tx
                .query_row(
                    "SELECT uploaded_by FROM files
                     WHERE id = ?1 AND visibility = 'elearning' AND entity_type = 'elearning_lampiran' AND entity_id = ?2",
                    params![fid, id],
                    |r| r.get(0),
                )
                .optional()
                .map_err(db_err)?;
            if owner_ok != Some(auth.id) {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "lampiran_file_id tidak valid atau bukan milik Anda.",
                    vec!["lampiran_file_id".to_string()],
                ));
            }
        }
        let prev_lampiran_id = existing_sub.and_then(|(_, fid)| fid);
        let effective_lampiran = input.lampiran_file_id.or(prev_lampiran_id);

        let resolved_tpl = resolve_materi_template_config(
            &tx,
            &default_tpl,
            template_id,
            override_json.as_deref(),
        );
        let form_schema = parse_json_value(&form_raw, json!([]));
        let (auto_check, auto_score) = evaluate_submission(&EvalInput {
            lab_type: &kelas.lab_type,
            mode_aktivitas: &mode_aktivitas,
            template_config: &resolved_tpl,
            form_schema: &form_schema,
            form_answers: &input.form_answers,
            lab_payload: &input.lab_payload,
            selected_tool: &selected_tool,
            design_url: &design_url,
            lampiran_file_id: effective_lampiran,
        });

        let ans_str = serde_json::to_string(&input.form_answers).unwrap_or_else(|_| "{}".to_string());
        let lab_str = serde_json::to_string(&input.lab_payload).unwrap_or_else(|_| "{}".to_string());
        let chk_str = serde_json::to_string(&auto_check).unwrap_or_else(|_| "{}".to_string());

        tx.execute(
            "INSERT INTO elearning_submissions (user_id, materi_id, form_answers_json, lab_payload_json, selected_tool, design_url, lampiran_file_id, auto_check_json, auto_score, status, submitted_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'dikirim', ?10, ?10)
             ON CONFLICT(user_id, materi_id) DO UPDATE SET
               form_answers_json = excluded.form_answers_json,
               lab_payload_json = excluded.lab_payload_json,
               selected_tool = excluded.selected_tool,
               design_url = excluded.design_url,
               lampiran_file_id = excluded.lampiran_file_id,
               auto_check_json = excluded.auto_check_json,
               auto_score = excluded.auto_score,
               final_score = NULL,
               dinilai_oleh = NULL,
               status = 'dikirim',
               updated_at = excluded.updated_at",
            params![auth.id, id, ans_str, lab_str, selected_tool, design_url, effective_lampiran, chk_str, auto_score, now],
        )
        .map_err(db_err)?;

        let mut superseded_stored = Vec::new();
        if let (Some(old_fid), Some(new_fid)) = (prev_lampiran_id, input.lampiran_file_id)
            && old_fid != new_fid
        {
            let removable: Option<i64> = tx
                .query_row(
                    "SELECT f.id FROM files f
                     WHERE f.id = ?1
                       AND f.visibility = 'elearning'
                       AND f.entity_type = 'elearning_lampiran'
                       AND NOT EXISTS (SELECT 1 FROM elearning_submissions s WHERE s.lampiran_file_id = f.id)",
                    params![old_fid],
                    |r| r.get(0),
                )
                .optional()
                .map_err(db_err)?;
            if let Some(rm_id) = removable {
                superseded_stored = collect_and_delete_file_ids(&tx, &[rm_id])?;
            }
        }

        let sub = tx
            .query_row(
                "SELECT id, user_id, materi_id, form_answers_json, lab_payload_json, selected_tool, design_url, lampiran_file_id,
                        auto_check_json, auto_score, final_score, status, feedback, submitted_at, updated_at
                 FROM elearning_submissions WHERE user_id = ?1 AND materi_id = ?2",
                params![auth.id, id],
                submission_from_row,
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        (sub, superseded_stored)
    };
    remove_uploaded_files(&state.upload_dir, &superseded_stored);
    state.db.audit(Some(auth.id), "elearning.submit", "elearning_materi", id, "");
    Ok(Json(out))
}

async fn learner_download_own_file(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Response> {
    let owner: Option<i64> = {
        let conn = state.db.lock();
        conn.query_row(
            "SELECT uploaded_by FROM files WHERE id = ?1 AND visibility = 'elearning'",
            params![id],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_err)?
    };
    if owner != Some(auth.id) {
        return Err(err_response(StatusCode::FORBIDDEN, "Anda tidak memiliki akses ke file ini.", vec![]));
    }
    serve_elearning_file(&state, id, false)
}

async fn learner_get_sertifikat(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Json<Value>> {
    let conn = state.db.lock();
    let Some((kelas, _, _)) = resolve_target_kelas(&conn, &auth, filter.kelas_id)? else {
        return Ok(Json(json!({ "sertifikat": Value::Null })));
    };
    let cert = conn
        .query_row(
            "SELECT id, kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, issued_at
             FROM elearning_sertifikat WHERE user_id = ?1 AND kelas_id = ?2",
            params![auth.id, kelas.id],
            sertifikat_from_row,
        )
        .optional()
        .map_err(db_err)?;
    Ok(Json(json!({ "sertifikat": cert })))
}

async fn learner_download_sertifikat(
    auth: LearnerAuth,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Response> {
    let file_id: Option<i64> = {
        let conn = state.db.lock();
        let Some((kelas, _, _)) = resolve_target_kelas(&conn, &auth, filter.kelas_id)? else {
            return Err(err_response(StatusCode::NOT_FOUND, "Sertifikat belum tersedia.", vec![]));
        };
        conn.query_row(
            "SELECT file_id FROM elearning_sertifikat WHERE user_id = ?1 AND kelas_id = ?2",
            params![auth.id, kelas.id],
            |r| r.get(0),
        )
        .optional()
        .map_err(db_err)?
    };
    let Some(fid) = file_id else {
        return Err(err_response(
            StatusCode::NOT_FOUND,
            "Sertifikat belum diunggah oleh admin.",
            vec![],
        ));
    };
    serve_elearning_file(&state, fid, true)
}

// ---------------------------------------------------------------------------
// Admin Endpoints (/api/admin/elearning/*)
// ---------------------------------------------------------------------------

async fn admin_list_kelas(
    auth: AuthUser,
    State(state): State<AppState>,
) -> ApiResult<Json<Vec<KelasOut>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT k.id, k.slug, k.nama, k.deskripsi, k.lab_type, k.aktif, k.default_template_json,
                    (SELECT COUNT(*) FROM elearning_materi m WHERE m.kelas_id = k.id) AS materi_count
             FROM elearning_kelas k ORDER BY k.id ASC",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map([], |r| {
            let tpl_raw: String = r.get(6)?;
            Ok(KelasOut {
                id: r.get(0)?,
                slug: r.get(1)?,
                nama: r.get(2)?,
                deskripsi: r.get(3)?,
                lab_type: r.get(4)?,
                aktif: r.get::<_, i64>(5)? == 1,
                materi_count: r.get(7)?,
                default_template: Some(parse_json_value(&tpl_raw, json!({}))),
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct PatchKelasInput {
    pub nama: Option<String>,
    pub deskripsi: Option<String>,
    pub aktif: Option<bool>,
    pub default_template: Option<Value>,
}

async fn admin_patch_kelas(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<PatchKelasInput>,
) -> ApiResult<Json<KelasOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let cur: (String, String, String, String, i64, String) = conn
            .query_row(
                "SELECT slug, nama, deskripsi, lab_type, aktif, default_template_json FROM elearning_kelas WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)),
            )
            .map_err(db_err)?;
        let nama = match input.nama {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "Nama kelas harus 2-120 karakter.", vec!["nama".to_string()]));
                }
                c
            }
            None => cur.1,
        };
        let deskripsi = input.deskripsi.map(|d| clean(&d, 2000)).unwrap_or(cur.2);
        let aktif = if input.aktif.unwrap_or(cur.4 == 1) { 1 } else { 0 };
        let tpl_json = match input.default_template {
            Some(v) => {
                if !v.is_object() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "default_template harus JSON object.", vec!["default_template".to_string()]));
                }
                serde_json::to_string(&v).unwrap_or_else(|_| "{}".to_string())
            }
            None => cur.5,
        };
        conn.execute(
            "UPDATE elearning_kelas SET nama = ?1, deskripsi = ?2, aktif = ?3, default_template_json = ?4, updated_at = ?5 WHERE id = ?6",
            params![nama, deskripsi, aktif, tpl_json, now, id],
        )
        .map_err(db_err)?;
        let materi_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM elearning_materi WHERE kelas_id = ?1", params![id], |r| r.get(0))
            .map_err(db_err)?;
        KelasOut {
            id,
            slug: cur.0,
            nama,
            deskripsi,
            lab_type: cur.3,
            aktif: aktif == 1,
            materi_count,
            default_template: Some(parse_json_value(&tpl_json, json!({}))),
        }
    };
    state.db.audit(Some(auth.id), "elearning.kelas.patch", "elearning_kelas", id, &out.nama);
    Ok(Json(out))
}

#[derive(Debug, Deserialize, Default)]
pub struct KelasFilter {
    pub kelas_id: Option<i64>,
}

async fn admin_list_templates(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Json<Vec<TemplateOut>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT id, kelas_id, nama, lab_type, config_json, dibuat_oleh, created_at, updated_at
             FROM elearning_templates WHERE (?1 IS NULL OR kelas_id = ?1) ORDER BY id DESC",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(params![filter.kelas_id], template_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct TemplateInput {
    pub kelas_id: Option<i64>,
    pub nama: Option<String>,
    pub lab_type: Option<String>,
    pub config: Option<Value>,
}

async fn admin_create_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<(StatusCode, Json<TemplateOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let Some(kelas_id) = input.kelas_id else {
        return Err(err_response(StatusCode::BAD_REQUEST, "kelas_id wajib diisi.", vec!["kelas_id".to_string()]));
    };
    let nama = clean(input.nama.as_deref().unwrap_or(""), 120);
    if !(2..=120).contains(&nama.chars().count()) {
        return Err(err_response(StatusCode::BAD_REQUEST, "Nama template harus 2-120 karakter.", vec!["nama".to_string()]));
    }
    let Some(config) = input.config.filter(Value::is_object) else {
        return Err(err_response(StatusCode::BAD_REQUEST, "config harus JSON object.", vec!["config".to_string()]));
    };
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let kelas_lab: Option<String> = conn
            .query_row("SELECT lab_type FROM elearning_kelas WHERE id = ?1", params![kelas_id], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        let Some(k_lab) = kelas_lab else {
            return Err(err_response(StatusCode::BAD_REQUEST, "kelas_id tidak ditemukan.", vec!["kelas_id".to_string()]));
        };
        if let Some(ref lt) = input.lab_type {
            let ltl = lt.trim().to_lowercase();
            if !LAB_TYPES.contains(&ltl.as_str()) || ltl != k_lab {
                return Err(err_response(StatusCode::BAD_REQUEST, "lab_type harus sesuai dengan kelas.", vec!["lab_type".to_string()]));
            }
        }
        let cfg_str = serde_json::to_string(&config).unwrap_or_else(|_| "{}".to_string());
        conn.execute(
            "INSERT INTO elearning_templates (kelas_id, nama, lab_type, config_json, dibuat_oleh, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
            params![kelas_id, nama, k_lab, cfg_str, auth.id, now],
        )
        .map_err(db_err)?;
        let tid = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, kelas_id, nama, lab_type, config_json, dibuat_oleh, created_at, updated_at FROM elearning_templates WHERE id = ?1",
            params![tid],
            template_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "elearning.template.create", "elearning_templates", out.id, &out.nama);
    Ok((StatusCode::CREATED, Json(out)))
}

async fn admin_patch_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<TemplateInput>,
) -> ApiResult<Json<TemplateOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let existing = conn
            .query_row(
                "SELECT id, kelas_id, nama, lab_type, config_json, dibuat_oleh, created_at, updated_at FROM elearning_templates WHERE id = ?1",
                params![id],
                template_from_row,
            )
            .map_err(db_err)?;
        let nama = match input.nama {
            Some(n) => {
                let c = clean(&n, 120);
                if !(2..=120).contains(&c.chars().count()) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "Nama template harus 2-120 karakter.", vec!["nama".to_string()]));
                }
                c
            }
            None => existing.nama,
        };
        let cfg = match input.config {
            Some(v) => {
                if !v.is_object() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "config harus JSON object.", vec!["config".to_string()]));
                }
                v
            }
            None => existing.config,
        };
        let cfg_str = serde_json::to_string(&cfg).unwrap_or_else(|_| "{}".to_string());
        conn.execute(
            "UPDATE elearning_templates SET nama = ?1, config_json = ?2, updated_at = ?3 WHERE id = ?4",
            params![nama, cfg_str, now, id],
        )
        .map_err(db_err)?;
        conn.query_row(
            "SELECT id, kelas_id, nama, lab_type, config_json, dibuat_oleh, created_at, updated_at FROM elearning_templates WHERE id = ?1",
            params![id],
            template_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "elearning.template.patch", "elearning_templates", id, &out.nama);
    Ok(Json(out))
}

async fn admin_delete_template(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    {
        let conn = state.db.lock();
        let changed = conn
            .execute("DELETE FROM elearning_templates WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "elearning.template.delete", "elearning_templates", id, "");
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Serialize)]
pub struct AdminMateriOut {
    pub id: i64,
    pub kelas_id: i64,
    pub kelas_nama: String,
    pub lab_type: String,
    pub urutan: i64,
    pub judul: String,
    pub ringkasan: String,
    pub platform: String,
    pub video_url: String,
    pub mode_aktivitas: String,
    pub template_id: Option<i64>,
    pub template_override: Option<Value>,
    pub resolved_template: Value,
    pub form_schema: Value,
    pub wajib: bool,
    pub published: bool,
    pub dibuat_oleh: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

const ADMIN_MATERI_SQL: &str = "
SELECT m.id, m.kelas_id, k.nama, k.lab_type, k.default_template_json, m.urutan, m.judul, m.ringkasan,
       m.platform, m.video_url, m.mode_aktivitas, m.template_id, m.template_override_json,
       m.form_schema_json, m.wajib, m.published, m.dibuat_oleh, m.created_at, m.updated_at,
       t.config_json
FROM elearning_materi m
JOIN elearning_kelas k ON k.id = m.kelas_id
LEFT JOIN elearning_templates t ON t.id = m.template_id
";

fn admin_materi_from_row(r: &Row) -> rusqlite::Result<AdminMateriOut> {
    let default_tpl: String = r.get(4)?;
    let template_id: Option<i64> = r.get(11)?;
    let override_raw: Option<String> = r.get(12)?;
    let form_raw: String = r.get(13)?;
    let tpl_raw: Option<String> = r.get(19)?;
    let resolved_template = resolve_template_config_values(
        &default_tpl,
        tpl_raw.as_deref(),
        override_raw.as_deref(),
    );
    let template_override = override_raw
        .as_deref()
        .and_then(|s| serde_json::from_str::<Value>(s).ok());
    Ok(AdminMateriOut {
        id: r.get(0)?,
        kelas_id: r.get(1)?,
        kelas_nama: r.get(2)?,
        lab_type: r.get(3)?,
        urutan: r.get(5)?,
        judul: r.get(6)?,
        ringkasan: r.get(7)?,
        platform: r.get(8)?,
        video_url: r.get(9)?,
        mode_aktivitas: r.get(10)?,
        template_id,
        template_override,
        resolved_template,
        form_schema: parse_json_value(&form_raw, json!([])),
        wajib: r.get::<_, i64>(14)? == 1,
        published: r.get::<_, i64>(15)? == 1,
        dibuat_oleh: r.get(16)?,
        created_at: r.get(17)?,
        updated_at: r.get(18)?,
    })
}

fn load_admin_materi_by_id(conn: &Connection, id: i64) -> ApiResult<AdminMateriOut> {
    let sql = format!("{ADMIN_MATERI_SQL} WHERE m.id = ?1");
    conn.query_row(&sql, params![id], admin_materi_from_row)
        .map_err(db_err)
}

async fn admin_list_materi(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
) -> ApiResult<Json<Vec<AdminMateriOut>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let sql = format!(
        "{ADMIN_MATERI_SQL} WHERE (?1 IS NULL OR m.kelas_id = ?1) ORDER BY m.kelas_id ASC, m.urutan ASC, m.id ASC"
    );
    let mut stmt = conn.prepare(&sql).map_err(db_err)?;
    let items = stmt
        .query_map(params![filter.kelas_id], admin_materi_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn admin_get_materi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<AdminMateriOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    Ok(Json(load_admin_materi_by_id(&conn, id)?))
}

#[derive(Debug, Deserialize, Default)]
pub struct MateriInput {
    pub kelas_id: Option<i64>,
    pub urutan: Option<i64>,
    pub judul: Option<String>,
    pub ringkasan: Option<String>,
    pub platform: Option<String>,
    pub video_url: Option<String>,
    pub mode_aktivitas: Option<String>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub template_id: Option<Option<i64>>,
    #[serde(default, deserialize_with = "deserialize_nullable")]
    pub template_override: Option<Option<Value>>,
    pub form_schema: Option<Value>,
    pub wajib: Option<bool>,
    pub published: Option<bool>,
}

fn validate_template_for_kelas(
    conn: &Connection,
    kelas_id: i64,
    template_id: Option<i64>,
) -> ApiResult<()> {
    if let Some(tid) = template_id {
        let tpl_kelas: Option<i64> = conn
            .query_row(
                "SELECT kelas_id FROM elearning_templates WHERE id = ?1",
                params![tid],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?;
        match tpl_kelas {
            Some(tk) if tk == kelas_id => {}
            Some(_) => {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "template_id bukan milik kelas yang dipilih.",
                    vec!["template_id".to_string()],
                ));
            }
            None => {
                return Err(err_response(
                    StatusCode::BAD_REQUEST,
                    "template_id tidak ditemukan.",
                    vec!["template_id".to_string()],
                ));
            }
        }
    }
    Ok(())
}

async fn admin_create_materi(
    auth: AuthUser,
    State(state): State<AppState>,
    Json(input): Json<MateriInput>,
) -> ApiResult<(StatusCode, Json<AdminMateriOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let Some(kelas_id) = input.kelas_id else {
        return Err(err_response(StatusCode::BAD_REQUEST, "kelas_id wajib diisi.", vec!["kelas_id".to_string()]));
    };
    let judul = clean(input.judul.as_deref().unwrap_or(""), 200);
    let ringkasan = clean(input.ringkasan.as_deref().unwrap_or(""), 2000);
    let platform = input.platform.as_deref().unwrap_or("").trim().to_lowercase();
    let video_url = input.video_url.as_deref().unwrap_or("").trim().to_string();
    let mode = input
        .mode_aktivitas
        .as_deref()
        .unwrap_or("lab_and_form")
        .trim()
        .to_lowercase();

    let mut invalid = Vec::new();
    if !(3..=200).contains(&judul.chars().count()) {
        invalid.push("judul".to_string());
    }
    if !PLATFORMS.contains(&platform.as_str()) {
        invalid.push("platform".to_string());
    }
    if !is_valid_https_url(&video_url) {
        invalid.push("video_url".to_string());
    }
    if !MODES_AKTIVITAS.contains(&mode.as_str()) {
        invalid.push("mode_aktivitas".to_string());
    }
    let form_schema = input.form_schema.unwrap_or_else(|| json!([]));
    if !form_schema.is_array() {
        invalid.push("form_schema".to_string());
    }
    let override_str = match input.template_override.flatten() {
        Some(v) => {
            if !v.is_object() {
                invalid.push("template_override".to_string());
                None
            } else {
                Some(serde_json::to_string(&v).unwrap_or_else(|_| "{}".to_string()))
            }
        }
        None => None,
    };
    if !invalid.is_empty() {
        return Err(err_response(StatusCode::BAD_REQUEST, "Data materi tidak valid.", invalid));
    }

    let template_id = input.template_id.flatten();
    let urutan = input.urutan.unwrap_or(1).max(1);
    let wajib = if input.wajib.unwrap_or(true) { 1i64 } else { 0i64 };
    let published = if input.published.unwrap_or(true) { 1i64 } else { 0i64 };
    let form_str = serde_json::to_string(&form_schema).unwrap_or_else(|_| "[]".to_string());
    let now = epoch_seconds() as i64;

    let item = {
        let conn = state.db.lock();
        let kelas_ok: Option<i64> = conn
            .query_row("SELECT id FROM elearning_kelas WHERE id = ?1", params![kelas_id], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        if kelas_ok.is_none() {
            return Err(err_response(StatusCode::BAD_REQUEST, "kelas_id tidak ditemukan.", vec!["kelas_id".to_string()]));
        }
        validate_template_for_kelas(&conn, kelas_id, template_id)?;
        conn.execute(
            "INSERT INTO elearning_materi (kelas_id, urutan, judul, ringkasan, platform, video_url, mode_aktivitas, template_id, template_override_json, form_schema_json, wajib, published, dibuat_oleh, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?14)",
            params![kelas_id, urutan, judul, ringkasan, platform, video_url, mode, template_id, override_str, form_str, wajib, published, auth.id, now],
        )
        .map_err(db_err)?;
        let mid = conn.last_insert_rowid();
        load_admin_materi_by_id(&conn, mid)?
    };
    state.db.audit(Some(auth.id), "elearning.materi.create", "elearning_materi", item.id, &item.judul);
    Ok((StatusCode::CREATED, Json(item)))
}

async fn admin_patch_materi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<MateriInput>,
) -> ApiResult<Json<AdminMateriOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let now = epoch_seconds() as i64;
    let item = {
        let conn = state.db.lock();
        let existing = load_admin_materi_by_id(&conn, id)?;
        let judul = match input.judul {
            Some(j) => {
                let c = clean(&j, 200);
                if !(3..=200).contains(&c.chars().count()) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "Judul materi harus 3-200 karakter.", vec!["judul".to_string()]));
                }
                c
            }
            None => existing.judul,
        };
        let ringkasan = input.ringkasan.map(|r| clean(&r, 2000)).unwrap_or(existing.ringkasan);
        let platform = match input.platform {
            Some(p) => {
                let pl = p.trim().to_lowercase();
                if !PLATFORMS.contains(&pl.as_str()) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "Platform harus 'instagram' atau 'tiktok'.", vec!["platform".to_string()]));
                }
                pl
            }
            None => existing.platform,
        };
        let video_url = match input.video_url {
            Some(u) => {
                let ut = u.trim().to_string();
                if !is_valid_https_url(&ut) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "video_url harus URL https:// yang valid.", vec!["video_url".to_string()]));
                }
                ut
            }
            None => existing.video_url,
        };
        let mode = match input.mode_aktivitas {
            Some(m) => {
                let ml = m.trim().to_lowercase();
                if !MODES_AKTIVITAS.contains(&ml.as_str()) {
                    return Err(err_response(StatusCode::BAD_REQUEST, "mode_aktivitas harus 'form_only' atau 'lab_and_form'.", vec!["mode_aktivitas".to_string()]));
                }
                ml
            }
            None => existing.mode_aktivitas,
        };
        let template_id = match input.template_id {
            Some(tid_opt) => {
                validate_template_for_kelas(&conn, existing.kelas_id, tid_opt)?;
                tid_opt
            }
            None => existing.template_id,
        };
        let override_str = match input.template_override {
            Some(Some(v)) => {
                if !v.is_object() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "template_override harus JSON object.", vec!["template_override".to_string()]));
                }
                Some(serde_json::to_string(&v).unwrap_or_else(|_| "{}".to_string()))
            }
            Some(None) => None,
            None => existing
                .template_override
                .as_ref()
                .and_then(|v| serde_json::to_string(v).ok()),
        };
        let form_schema = match input.form_schema {
            Some(v) => {
                if !v.is_array() {
                    return Err(err_response(StatusCode::BAD_REQUEST, "form_schema harus JSON array.", vec!["form_schema".to_string()]));
                }
                v
            }
            None => existing.form_schema,
        };
        let form_str = serde_json::to_string(&form_schema).unwrap_or_else(|_| "[]".to_string());
        let urutan = input.urutan.unwrap_or(existing.urutan).max(1);
        let wajib = if input.wajib.unwrap_or(existing.wajib) { 1i64 } else { 0i64 };
        let published = if input.published.unwrap_or(existing.published) { 1i64 } else { 0i64 };

        conn.execute(
            "UPDATE elearning_materi
             SET urutan = ?1, judul = ?2, ringkasan = ?3, platform = ?4, video_url = ?5, mode_aktivitas = ?6,
                 template_id = ?7, template_override_json = ?8, form_schema_json = ?9, wajib = ?10, published = ?11, updated_at = ?12
             WHERE id = ?13",
            params![urutan, judul, ringkasan, platform, video_url, mode, template_id, override_str, form_str, wajib, published, now, id],
        )
        .map_err(db_err)?;
        load_admin_materi_by_id(&conn, id)?
    };
    state.db.audit(Some(auth.id), "elearning.materi.patch", "elearning_materi", id, &item.judul);
    Ok(Json(item))
}

async fn admin_delete_materi(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let stored_names = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let mut stmt = tx
            .prepare(
                "SELECT like_proof_file_id FROM elearning_progress WHERE materi_id = ?1 AND like_proof_file_id IS NOT NULL
                 UNION
                 SELECT lampiran_file_id FROM elearning_submissions WHERE materi_id = ?1 AND lampiran_file_id IS NOT NULL
                 UNION
                 SELECT id FROM files WHERE visibility = 'elearning' AND entity_type IN ('elearning_proof', 'elearning_lampiran') AND entity_id = ?1",
            )
            .map_err(db_err)?;
        let file_ids = stmt
            .query_map(params![id], |r| r.get::<_, i64>(0))
            .map_err(db_err)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(db_err)?;
        drop(stmt);

        let changed = tx
            .execute("DELETE FROM elearning_materi WHERE id = ?1", params![id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
        let stored_names = collect_and_delete_file_ids(&tx, &file_ids)?;
        tx.commit().map_err(db_err)?;
        stored_names
    };
    remove_uploaded_files(&state.upload_dir, &stored_names);
    state.db.audit(Some(auth.id), "elearning.materi.delete", "elearning_materi", id, "");
    Ok(Json(json!({ "ok": true })))
}

#[derive(Debug, Deserialize, Default)]
pub struct ProofFilter {
    #[serde(default)]
    pub proof_status: String,
    pub kelas_id: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct AdminProofItem {
    pub progress_id: i64,
    pub user_id: i64,
    pub user_name: String,
    pub user_email: String,
    pub materi_id: i64,
    pub materi_judul: String,
    pub platform: String,
    pub kelas_id: i64,
    pub kelas_nama: String,
    pub social_username: String,
    pub like_proof_file_id: Option<i64>,
    pub gate_status: String,
    pub proof_status: String,
    pub audit_note: String,
    pub absen_at: Option<i64>,
    pub updated_at: i64,
}

async fn admin_list_proofs(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<ProofFilter>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<AdminProofItem>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let status = filter.proof_status.trim().to_lowercase();
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT p.id, p.user_id, u.name, u.email, p.materi_id, m.judul, m.platform, m.kelas_id, k.nama,
                    p.social_username, p.like_proof_file_id, p.gate_status, p.proof_status, p.audit_note, p.absen_at, p.updated_at
             FROM elearning_progress p
             JOIN users u ON u.id = p.user_id
             JOIN elearning_materi m ON m.id = p.materi_id
             JOIN elearning_kelas k ON k.id = m.kelas_id
             WHERE (?1 = '' OR p.proof_status = ?1) AND (?2 IS NULL OR m.kelas_id = ?2)
             ORDER BY p.updated_at DESC LIMIT ?3 OFFSET ?4",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(
            params![status, filter.kelas_id, page.limit(), page.offset()],
            |r| {
                Ok(AdminProofItem {
                    progress_id: r.get(0)?,
                    user_id: r.get(1)?,
                    user_name: r.get(2)?,
                    user_email: r.get(3)?,
                    materi_id: r.get(4)?,
                    materi_judul: r.get(5)?,
                    platform: r.get(6)?,
                    kelas_id: r.get(7)?,
                    kelas_nama: r.get(8)?,
                    social_username: r.get(9)?,
                    like_proof_file_id: r.get(10)?,
                    gate_status: r.get(11)?,
                    proof_status: r.get(12)?,
                    audit_note: r.get(13)?,
                    absen_at: r.get(14)?,
                    updated_at: r.get(15)?,
                })
            },
        )
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct AuditProofInput {
    #[serde(default)]
    pub proof_status: String,
    #[serde(default)]
    pub audit_note: String,
}

async fn admin_audit_proof(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(progress_id): Path<i64>,
    Json(input): Json<AuditProofInput>,
) -> ApiResult<Json<ProgressOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let p_status = input.proof_status.trim().to_lowercase();
    if !PROOF_STATUSES.contains(&p_status.as_str()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "proof_status harus 'approved' atau 'rejected'.",
            vec!["proof_status".to_string()],
        ));
    }
    let gate_status = if p_status == "rejected" { "rejected" } else { "unlocked" };
    let note = clean(&input.audit_note, 500);
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let changed = conn
            .execute(
                "UPDATE elearning_progress SET proof_status = ?1, gate_status = ?2, audit_note = ?3, audited_by = ?4, updated_at = ?5 WHERE id = ?6",
                params![p_status, gate_status, note, auth.id, now, progress_id],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
        conn.query_row(
            "SELECT id, user_id, materi_id, social_username, like_proof_file_id, gate_status, proof_status, audit_note, absen_at, updated_at
             FROM elearning_progress WHERE id = ?1",
            params![progress_id],
            progress_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "elearning.audit_proof", "elearning_progress", progress_id, &p_status);
    Ok(Json(out))
}

#[derive(Debug, Deserialize, Default)]
pub struct SubmissionFilter {
    pub kelas_id: Option<i64>,
    pub materi_id: Option<i64>,
    #[serde(default)]
    pub status: String,
}

#[derive(Debug, Serialize)]
pub struct AdminSubmissionItem {
    pub id: i64,
    pub user_id: i64,
    pub user_name: String,
    pub user_email: String,
    pub materi_id: i64,
    pub materi_judul: String,
    pub kelas_id: i64,
    pub kelas_nama: String,
    pub lab_type: String,
    pub form_answers: Value,
    pub lab_payload: Value,
    pub selected_tool: String,
    pub design_url: String,
    pub lampiran_file_id: Option<i64>,
    pub auto_check: Value,
    pub auto_score: Option<i64>,
    pub final_score: Option<i64>,
    pub status: String,
    pub feedback: String,
    pub submitted_at: i64,
    pub updated_at: i64,
}

async fn admin_list_submissions(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<SubmissionFilter>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<AdminSubmissionItem>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let status = filter.status.trim().to_lowercase();
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT s.id, s.user_id, u.name, u.email, s.materi_id, m.judul, m.kelas_id, k.nama, k.lab_type,
                    s.form_answers_json, s.lab_payload_json, s.selected_tool, s.design_url, s.lampiran_file_id,
                    s.auto_check_json, s.auto_score, s.final_score, s.status, s.feedback, s.submitted_at, s.updated_at
             FROM elearning_submissions s
             JOIN users u ON u.id = s.user_id
             JOIN elearning_materi m ON m.id = s.materi_id
             JOIN elearning_kelas k ON k.id = m.kelas_id
             WHERE (?1 IS NULL OR m.kelas_id = ?1) AND (?2 IS NULL OR s.materi_id = ?2) AND (?3 = '' OR s.status = ?3)
             ORDER BY s.updated_at DESC LIMIT ?4 OFFSET ?5",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(
            params![filter.kelas_id, filter.materi_id, status, page.limit(), page.offset()],
            |r| {
                let ans: String = r.get(9)?;
                let lab: String = r.get(10)?;
                let chk: String = r.get(14)?;
                Ok(AdminSubmissionItem {
                    id: r.get(0)?,
                    user_id: r.get(1)?,
                    user_name: r.get(2)?,
                    user_email: r.get(3)?,
                    materi_id: r.get(4)?,
                    materi_judul: r.get(5)?,
                    kelas_id: r.get(6)?,
                    kelas_nama: r.get(7)?,
                    lab_type: r.get(8)?,
                    form_answers: parse_json_value(&ans, json!({})),
                    lab_payload: parse_json_value(&lab, json!({})),
                    selected_tool: r.get(11)?,
                    design_url: r.get(12)?,
                    lampiran_file_id: r.get(13)?,
                    auto_check: parse_json_value(&chk, json!({})),
                    auto_score: r.get(15)?,
                    final_score: r.get(16)?,
                    status: r.get(17)?,
                    feedback: r.get(18)?,
                    submitted_at: r.get(19)?,
                    updated_at: r.get(20)?,
                })
            },
        )
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

#[derive(Debug, Deserialize, Default)]
pub struct GradeSubmissionInput {
    #[serde(default)]
    pub status: String,
    pub final_score: Option<i64>,
    #[serde(default)]
    pub feedback: String,
}

async fn admin_grade_submission(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
    Json(input): Json<GradeSubmissionInput>,
) -> ApiResult<Json<SubmissionOut>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let status = input.status.trim().to_lowercase();
    if !SUBMISSION_STATUSES.contains(&status.as_str()) {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "status harus 'lulus' atau 'revisi'.",
            vec!["status".to_string()],
        ));
    }
    if let Some(sc) = input.final_score
        && !(0..=100).contains(&sc)
    {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "final_score harus antara 0 dan 100.",
            vec!["final_score".to_string()],
        ));
    }
    let feedback = clean(&input.feedback, 2000);
    let now = epoch_seconds() as i64;
    let out = {
        let conn = state.db.lock();
        let changed = conn
            .execute(
                "UPDATE elearning_submissions SET status = ?1, final_score = COALESCE(?2, final_score, auto_score), feedback = ?3, dinilai_oleh = ?4, updated_at = ?5 WHERE id = ?6",
                params![status, input.final_score, feedback, auth.id, now, id],
            )
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Record not found.", vec![]));
        }
        conn.query_row(
            "SELECT id, user_id, materi_id, form_answers_json, lab_payload_json, selected_tool, design_url, lampiran_file_id,
                    auto_check_json, auto_score, final_score, status, feedback, submitted_at, updated_at
             FROM elearning_submissions WHERE id = ?1",
            params![id],
            submission_from_row,
        )
        .map_err(db_err)?
    };
    state.db.audit(Some(auth.id), "elearning.grade_submission", "elearning_submissions", id, &status);
    Ok(Json(out))
}

async fn admin_download_file(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Response> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    serve_elearning_file(&state, id, false)
}

#[derive(Debug, Serialize)]
pub struct AdminEnrollmentItem {
    pub user_id: i64,
    pub user_name: String,
    pub user_email: String,
    pub user_role: String,
    pub kelas_id: i64,
    pub kelas_nama: String,
    pub enrolled_at: i64,
    pub lulus_count: i64,
}

async fn admin_list_enrollments(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<AdminEnrollmentItem>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT e.user_id, u.name, u.email, u.role, e.kelas_id, k.nama, e.enrolled_at,
                    (SELECT COUNT(*) FROM elearning_submissions s JOIN elearning_materi m ON m.id = s.materi_id
                     WHERE s.user_id = e.user_id AND m.kelas_id = e.kelas_id AND s.status = 'lulus') AS lulus_count
             FROM elearning_enrollments e
             JOIN users u ON u.id = e.user_id
             JOIN elearning_kelas k ON k.id = e.kelas_id
             WHERE (?1 IS NULL OR e.kelas_id = ?1)
             ORDER BY e.enrolled_at DESC LIMIT ?2 OFFSET ?3",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(params![filter.kelas_id, page.limit(), page.offset()], |r| {
            Ok(AdminEnrollmentItem {
                user_id: r.get(0)?,
                user_name: r.get(1)?,
                user_email: r.get(2)?,
                user_role: r.get(3)?,
                kelas_id: r.get(4)?,
                kelas_nama: r.get(5)?,
                enrolled_at: r.get(6)?,
                lulus_count: r.get(7)?,
            })
        })
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn admin_reset_enrollment(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(user_id): Path<i64>,
) -> ApiResult<Json<Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    {
        let conn = state.db.lock();
        let changed = conn
            .execute("DELETE FROM elearning_enrollments WHERE user_id = ?1", params![user_id])
            .map_err(db_err)?;
        if changed == 0 {
            return Err(err_response(StatusCode::NOT_FOUND, "Peserta belum terdaftar di kelas mana pun.", vec![]));
        }
    }
    state.db.audit(Some(auth.id), "elearning.reset_enrollment", "users", user_id, "");
    Ok(Json(json!({ "ok": true })))
}

async fn admin_list_sertifikat(
    auth: AuthUser,
    State(state): State<AppState>,
    Query(filter): Query<KelasFilter>,
    Query(page): Query<Pagination>,
) -> ApiResult<Json<Vec<SertifikatOut>>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let conn = state.db.lock();
    let mut stmt = conn
        .prepare(
            "SELECT id, kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, issued_at
             FROM elearning_sertifikat WHERE (?1 IS NULL OR kelas_id = ?1) ORDER BY issued_at DESC LIMIT ?2 OFFSET ?3",
        )
        .map_err(db_err)?;
    let items = stmt
        .query_map(params![filter.kelas_id, page.limit(), page.offset()], sertifikat_from_row)
        .map_err(db_err)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(db_err)?;
    Ok(Json(items))
}

async fn admin_upload_sertifikat(
    auth: AuthUser,
    State(state): State<AppState>,
    mut multipart: Multipart,
) -> ApiResult<(StatusCode, Json<SertifikatOut>)> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let mut user_id: Option<i64> = None;
    let mut kelas_id: Option<i64> = None;
    let mut kode = String::new();
    let mut catatan = String::new();
    let mut file_data: Option<(String, String, Vec<u8>)> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| err_response(StatusCode::BAD_REQUEST, "Invalid multipart body.", vec![]))?
    {
        match field.name().unwrap_or("") {
            "user_id" => user_id = field.text().await.unwrap_or_default().trim().parse().ok(),
            "kelas_id" => kelas_id = field.text().await.unwrap_or_default().trim().parse().ok(),
            "kode" => kode = clean(&field.text().await.unwrap_or_default(), 64),
            "catatan" => catatan = clean(&field.text().await.unwrap_or_default(), 500),
            "file" => {
                let original = sanitize_upload_name(field.file_name().unwrap_or("sertifikat.pdf"));
                let mime = field.content_type().map(str::to_string).unwrap_or_default();
                let bytes = field.bytes().await.map_err(|_| {
                    err_response(StatusCode::BAD_REQUEST, "Gagal membaca file sertifikat.", vec![])
                })?;
                if bytes.len() > MAX_CERT_BYTES {
                    return Err(err_response(
                        StatusCode::PAYLOAD_TOO_LARGE,
                        "Ukuran file sertifikat melebihi batas 5 MB.",
                        vec!["file".to_string()],
                    ));
                }
                file_data = Some((original, mime, bytes.to_vec()));
            }
            _ => {}
        }
    }

    let Some(uid) = user_id else {
        return Err(err_response(StatusCode::BAD_REQUEST, "user_id wajib diisi.", vec!["user_id".to_string()]));
    };
    let Some(kid) = kelas_id else {
        return Err(err_response(StatusCode::BAD_REQUEST, "kelas_id wajib diisi.", vec!["kelas_id".to_string()]));
    };
    let Some((original, mime, bytes)) = file_data else {
        return Err(err_response(StatusCode::BAD_REQUEST, "File sertifikat wajib diunggah.", vec!["file".to_string()]));
    };
    let ext = original.rsplit('.').next().unwrap_or("").to_lowercase();
    if !matches!(ext.as_str(), "pdf" | "png" | "jpg" | "jpeg") {
        return Err(err_response(
            StatusCode::BAD_REQUEST,
            "Sertifikat harus berformat PDF, PNG, JPG, atau JPEG.",
            vec!["file".to_string()],
        ));
    }

    let (nama_peserta, nama_kelas) = {
        let conn = state.db.lock();
        let enrolled: Option<(String, String)> = conn
            .query_row(
                "SELECT u.name, k.nama
                 FROM elearning_enrollments e
                 JOIN users u ON u.id = e.user_id
                 JOIN elearning_kelas k ON k.id = e.kelas_id
                 WHERE e.user_id = ?1 AND e.kelas_id = ?2",
                params![uid, kid],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(db_err)?;
        let Some(pair) = enrolled else {
            return Err(err_response(
                StatusCode::BAD_REQUEST,
                "Peserta belum terdaftar di kelas tersebut.",
                vec!["user_id".to_string(), "kelas_id".to_string()],
            ));
        };
        pair
    };

    if kode.is_empty() {
        kode = format!("CERT-RISTI-{}", hex_token(4).to_uppercase());
    }

    let (new_stored, new_disk_path) = write_elearning_upload(&state.upload_dir, &original, &bytes)?;

    let now = epoch_seconds() as i64;
    let res: ApiResult<(SertifikatOut, Vec<String>)> = (|| {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let old_fid: Option<i64> = tx
            .query_row(
                "SELECT file_id FROM elearning_sertifikat WHERE user_id = ?1 AND kelas_id = ?2",
                params![uid, kid],
                |r| r.get(0),
            )
            .optional()
            .map_err(db_err)?;
        let new_fid = insert_elearning_file(
            &tx,
            auth.id,
            ("elearning_sertifikat", uid),
            &original,
            &new_stored,
            &mime,
            bytes.len(),
        )?;

        tx.execute(
            "INSERT INTO elearning_sertifikat (kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, uploaded_by, issued_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(user_id, kelas_id) DO UPDATE SET
               kode = excluded.kode,
               nama_peserta = excluded.nama_peserta,
               nama_kelas = excluded.nama_kelas,
               file_id = excluded.file_id,
               catatan = excluded.catatan,
               uploaded_by = excluded.uploaded_by,
               issued_at = excluded.issued_at",
            params![kode, uid, kid, nama_peserta, nama_kelas, new_fid, catatan, auth.id, now],
        )
        .map_err(db_err)?;

        let old_stored = match old_fid {
            Some(ofid) => collect_and_delete_file_ids(&tx, &[ofid])?,
            None => Vec::new(),
        };
        let cert = tx
            .query_row(
                "SELECT id, kode, user_id, kelas_id, nama_peserta, nama_kelas, file_id, catatan, issued_at
                 FROM elearning_sertifikat WHERE user_id = ?1 AND kelas_id = ?2",
                params![uid, kid],
                sertifikat_from_row,
            )
            .map_err(db_err)?;
        tx.commit().map_err(db_err)?;
        Ok((cert, old_stored))
    })();

    let (cert, old_stored) = match res {
        Ok(ok) => ok,
        Err(e) => {
            let _ = std::fs::remove_file(&new_disk_path);
            return Err(e);
        }
    };
    remove_uploaded_files(&state.upload_dir, &old_stored);
    state.db.audit(Some(auth.id), "elearning.sertifikat.upload", "elearning_sertifikat", cert.id, &cert.kode);
    Ok((StatusCode::CREATED, Json(cert)))
}

async fn admin_delete_sertifikat(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> ApiResult<Json<Value>> {
    require_roles(&auth, &[ROLE_ADMIN])?;
    let stored_names = {
        let mut conn = state.db.lock();
        let tx = conn.transaction().map_err(db_err)?;
        let fid: Option<i64> = tx
            .query_row("SELECT file_id FROM elearning_sertifikat WHERE id = ?1", params![id], |r| r.get(0))
            .optional()
            .map_err(db_err)?;
        let Some(fid) = fid else {
            return Err(err_response(StatusCode::NOT_FOUND, "Sertifikat tidak ditemukan.", vec![]));
        };
        tx.execute("DELETE FROM elearning_sertifikat WHERE id = ?1", params![id])
            .map_err(db_err)?;
        let stored = collect_and_delete_file_ids(&tx, &[fid])?;
        tx.commit().map_err(db_err)?;
        stored
    };
    remove_uploaded_files(&state.upload_dir, &stored_names);
    state.db.audit(Some(auth.id), "elearning.sertifikat.delete", "elearning_sertifikat", id, "");
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::http::Request;
    use tower::ServiceExt;

    fn test_state_with_dir(dir: &std::path::Path) -> AppState {
        let db = crate::db::Db::open_in_memory().expect("in-memory db");
        db.migrate().expect("migrations");
        crate::db::seed_admin(&db);
        seed_elearning_kelas(&db);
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
                json!({ "email": email, "password": password }).to_string(),
            ))
            .unwrap();
        let (st, body) = read_json(app.clone().oneshot(req).await.unwrap()).await;
        assert_eq!(st, StatusCode::OK);
        body["token"].as_str().unwrap().to_string()
    }

    fn authed(method: &str, uri: &str, token: &str, json_body: &str) -> Request<Body> {
        let mut builder = Request::builder()
            .method(method)
            .uri(uri)
            .header("authorization", format!("Bearer {token}"));
        if !json_body.is_empty() {
            builder = builder.header("content-type", "application/json");
        }
        builder.body(Body::from(json_body.to_string())).unwrap()
    }

    fn multipart_file(
        field_name: &str,
        filename: &str,
        mime: &str,
        content: &[u8],
        extra: &[(&str, &str)],
    ) -> (String, Vec<u8>) {
        let boundary = "----RistiElearningBoundary99";
        let mut body = Vec::new();
        for (k, v) in extra {
            body.extend_from_slice(
                format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n").as_bytes(),
            );
        }
        body.extend_from_slice(
            format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{field_name}\"; filename=\"{filename}\"\r\nContent-Type: {mime}\r\n\r\n").as_bytes(),
        );
        body.extend_from_slice(content);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        (format!("multipart/form-data; boundary={boundary}"), body)
    }

    #[tokio::test]
    async fn enrollment_one_class_lock_and_admin_reset() {
        let tmp = std::env::temp_dir().join(format!("risti-el-test-1-{}", epoch_seconds()));
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);

        let (st_k, kelas) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_k, StatusCode::OK);
        let kelas_arr = kelas.as_array().unwrap();
        assert_eq!(kelas_arr.len(), 4);
        let net_id = kelas_arr[0]["id"].as_i64().unwrap();
        let prog_id = kelas_arr[2]["id"].as_i64().unwrap();

        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;
        let (st_reg, user_out) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/auth/register",
                    &admin_token,
                    r#"{"name":"Siswa Satu","email":"siswa1@risti.local","password":"password123","role":"anggota"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_reg, StatusCode::CREATED);
        let uid = user_out["id"].as_i64().unwrap();
        let siswa_token = login_as(&app, "siswa1@risti.local", "password123").await;

        // Non-admin blocked from /api/admin/elearning/*
        let (st_adm_403, _) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/kelas", &siswa_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_adm_403, StatusCode::FORBIDDEN);

        // Enroll class 1 -> 201
        let (st_e1, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &siswa_token, &format!(r#"{{"kelas_id":{net_id}}}"#)))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_e1, StatusCode::CREATED);

        // Attempt second class -> 409 Conflict
        let (st_e2, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &siswa_token, &format!(r#"{{"kelas_id":{prog_id}}}"#)))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_e2, StatusCode::CONFLICT);

        // Admin resets enrollment -> student can pick another class
        let (st_rst, _) = read_json(
            app.clone()
                .oneshot(authed("DELETE", &format!("/api/admin/elearning/enrollments/{uid}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_rst, StatusCode::OK);

        let (st_e3, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &siswa_token, &format!(r#"{{"kelas_id":{prog_id}}}"#)))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_e3, StatusCode::CREATED);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[tokio::test]
    async fn gate_audit_auto_check_and_manual_certificate_flow() {
        let tmp = std::env::temp_dir().join(format!("risti-el-test-2-{}", epoch_seconds()));
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        let (_, kelas) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        let net_id = kelas[0]["id"].as_i64().unwrap();
        let prog_id = kelas[2]["id"].as_i64().unwrap();

        // Create template in programming, try attaching it to network materi -> 400
        let (st_tpl, tpl) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/templates",
                    &admin_token,
                    &json!({
                        "kelas_id": prog_id,
                        "nama": "Template Web Dasar",
                        "config": default_programming_template()
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_tpl, StatusCode::CREATED);
        let prog_tpl_id = tpl["id"].as_i64().unwrap();

        let (st_cross, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": net_id,
                        "judul": "Salah Template",
                        "platform": "instagram",
                        "video_url": "https://www.instagram.com/reel/abc123/",
                        "template_id": prog_tpl_id
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_cross, StatusCode::BAD_REQUEST);

        // Create a valid IT Network materi (lab_and_form) + form question
        let (st_m1, m1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": net_id,
                        "urutan": 1,
                        "judul": "Subnetting & Routing Dasar",
                        "platform": "tiktok",
                        "video_url": "https://www.tiktok.com/@ristiung/video/123456",
                        "mode_aktivitas": "lab_and_form",
                        "form_schema": [
                            { "id": "q1", "type": "number", "question": "Berapa bit panjang IPv4?", "answer": 32 },
                            { "id": "q2", "type": "text", "question": "Perintah uji koneksi?", "answer": "ping" }
                        ]
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m1, StatusCode::CREATED);
        let m1_id = m1["id"].as_i64().unwrap();

        // Register student & enroll IT Network
        let (_, stu) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/auth/register",
                    &admin_token,
                    r#"{"name":"Net Student","email":"net@risti.local","password":"password123","role":"anggota"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        let stu_uid = stu["id"].as_i64().unwrap();
        let stu_token = login_as(&app, "net@risti.local", "password123").await;
        let _ = app
            .clone()
            .oneshot(authed("POST", "/api/elearning/enroll", &stu_token, &format!(r#"{{"kelas_id":{net_id}}}"#)))
            .await
            .unwrap();

        // Check detail sanitizes answers & expected_config
        let (st_det, det) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/elearning/materi/{m1_id}"), &stu_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_det, StatusCode::OK);
        assert!(det["template_config"].get("expected_config").is_none());
        assert!(det["form_schema"][0].get("answer").is_none());

        // Submit before unlock -> 403
        let (st_locked, _) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/elearning/materi/{m1_id}/submit"), &stu_token, "{}"))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_locked, StatusCode::FORBIDDEN);

        // Unlock with screenshot bukti like
        let (ct, body) = multipart_file(
            "screenshot",
            "like.png",
            "image/png",
            &[0x89, b'P', b'N', b'G', 1, 2],
            &[("social_username", "@netstudent")],
        );
        let (st_un, prog_out) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{m1_id}/unlock"))
                        .header("authorization", format!("Bearer {stu_token}"))
                        .header("content-type", ct)
                        .body(Body::from(body))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_un, StatusCode::OK);
        assert_eq!(prog_out["gate_status"], "unlocked");
        assert!(prog_out["absen_at"].as_i64().is_some());
        let progress_id = prog_out["id"].as_i64().unwrap();

        // Admin rejects proof -> gate becomes rejected, submit returns 403
        let (st_rej, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/elearning/proofs/{progress_id}"),
                    &admin_token,
                    r#"{"proof_status":"rejected","audit_note":"Tombol like tidak terlihat"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_rej, StatusCode::OK);

        let (st_after_rej, _) = read_json(
            app.clone()
                .oneshot(authed("POST", &format!("/api/elearning/materi/{m1_id}/submit"), &stu_token, "{}"))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_after_rej, StatusCode::FORBIDDEN);

        // Student re-uploads proof -> unlocked again
        let (ct2, body2) = multipart_file("screenshot", "like2.png", "image/png", &[0x89, b'P', b'N', b'G', 3, 4], &[]);
        let (st_un2, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{m1_id}/unlock"))
                        .header("authorization", format!("Bearer {stu_token}"))
                        .header("content-type", ct2)
                        .body(Body::from(body2))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_un2, StatusCode::OK);

        // Submit full correct IT Network topology + form answers -> auto_score 100
        let (st_sub, sub) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m1_id}/submit"),
                    &stu_token,
                    &json!({
                        "form_answers": { "q1": 32, "q2": "PING" },
                        "lab_payload": {
                            "nodes": [
                                { "id": "r1", "type": "router", "label": "R-Core", "ip": "192.168.10.1", "mask": "255.255.255.0" },
                                { "id": "sw1", "type": "switch", "label": "SW-Lab" },
                                { "id": "pc1", "type": "pc", "label": "PC-01", "ip": "192.168.10.20", "mask": "255.255.255.0", "gateway": "192.168.10.1" },
                                { "id": "srv1", "type": "server", "label": "Server-RisTI", "ip": "192.168.10.10", "mask": "255.255.255.0", "gateway": "192.168.10.1" }
                            ],
                            "links": [
                                { "from": "r1", "to": "sw1", "cable": "straight" },
                                { "from": "sw1", "to": "srv1", "cable": "straight" },
                                { "from": "pc1", "to": "sw1", "cable": "straight" }
                            ]
                        }
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_sub, StatusCode::OK);
        assert_eq!(sub["auto_score"], 100);
        let sub_id = sub["id"].as_i64().unwrap();

        // Admin grades submission -> lulus
        let (st_grd, grd) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/elearning/submissions/{sub_id}"),
                    &admin_token,
                    r#"{"status":"lulus","final_score":98,"feedback":"Mantap!"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_grd, StatusCode::OK);
        assert_eq!(grd["status"], "lulus");

        // Admin manually uploads certificate -> student downloads & public verifies
        let (ct_cert, body_cert) = multipart_file(
            "file",
            "sertifikat.pdf",
            "application/pdf",
            b"%PDF-1.4\n",
            &[
                ("user_id", &stu_uid.to_string()),
                ("kelas_id", &net_id.to_string()),
                ("kode", "CERT-TEST-001"),
            ],
        );
        let (st_up_cert, cert) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/elearning/sertifikat")
                        .header("authorization", format!("Bearer {admin_token}"))
                        .header("content-type", ct_cert)
                        .body(Body::from(body_cert))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_up_cert, StatusCode::CREATED);
        assert_eq!(cert["kode"], "CERT-TEST-001");

        let res_dl = app
            .clone()
            .oneshot(authed("GET", "/api/elearning/sertifikat/unduh", &stu_token, ""))
            .await
            .unwrap();
        assert_eq!(res_dl.status(), StatusCode::OK);

        let (st_pub_ver, pub_ver) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/sertifikat/CERT-TEST-001").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_pub_ver, StatusCode::OK);
        assert_eq!(pub_ver["valid"], true);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn auto_check_cinema_and_programming_and_design() {
        // Cinema camera + CapCut timeline
        let tpl_c = default_cinema_template();
        let (rep_c, score_c) = evaluate_submission(&EvalInput {
            lab_type: "cinema",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl_c,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "camera": { "iso": 400, "aperture": 2.8, "kelvin": 5000, "shutter": "1/100", "focal_mm": 50, "grid": "thirds" },
                "timeline_clips": [
                    { "track": "video", "label": "Opening Shot", "start": 0 },
                    { "track": "video", "label": "B-Roll Kampus", "start": 4 },
                    { "track": "video", "label": "Closing RisTI", "start": 8 },
                    { "track": "text", "label": "Judul", "start": 1 },
                    { "track": "audio", "label": "BGM", "start": 0 }
                ]
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_c, Some(100), "cinema rep: {rep_c}");

        // Programming HTML/CSS/JS/Bootstrap
        let tpl_p = default_programming_template();
        let (rep_p, score_p) = evaluate_submission(&EvalInput {
            lab_type: "programming",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl_p,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "use_bootstrap": true,
                "files": {
                    "html": "<div class='card'><button class='btn'>Daftar RisTI</button></div>",
                    "css": "",
                    "js": "btn.addEventListener('click', () => {});"
                }
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_p, Some(100), "prog rep: {rep_p}");

        // Design flags manual review
        let tpl_d = default_design_template();
        let (rep_d, score_d) = evaluate_submission(&EvalInput {
            lab_type: "design",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl_d,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({ "wireframe": { "blocks": [{ "id": "w1" }] } }),
            selected_tool: "figma",
            design_url: "https://www.figma.com/design/abc123",
            lampiran_file_id: Some(99),
        });
        assert_eq!(score_d, Some(100));
        assert_eq!(rep_d["manual_review_required"], true);
    }

    #[test]
    fn cinema_timeline_rejects_under_min_and_out_of_order_duplicates() {
        let mut tpl = default_cinema_template();
        tpl.as_object_mut().unwrap().remove("camera_target");

        // Only 3 clips (< min_clips=4) & duplicated out-of-order "Closing RisTI" before "B-Roll Kampus"
        let (rep_bad, score_bad) = evaluate_submission(&EvalInput {
            lab_type: "cinema",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "timeline_clips": [
                    { "track": "video", "label": "Opening Shot", "start": 0 },
                    { "track": "video", "label": "Closing RisTI", "start": 2 },
                    { "track": "video", "label": "B-Roll Kampus", "start": 4 },
                    { "track": "video", "label": "Closing RisTI", "start": 6 }
                ]
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert!(score_bad.unwrap() < 100);
        let checks = rep_bad["lab_checks"].as_array().unwrap();
        assert_eq!(
            checks.iter().find(|c| c["key"] == "timeline:order").unwrap()["passed"],
            false
        );

        let (rep_short, _) = evaluate_submission(&EvalInput {
            lab_type: "cinema",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "timeline_clips": [
                    { "track": "video", "label": "Opening Shot", "start": 0 },
                    { "track": "text", "label": "Judul", "start": 1 },
                    { "track": "audio", "label": "BGM", "start": 0 }
                ]
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(
            rep_short["lab_checks"]
                .as_array()
                .unwrap()
                .iter()
                .find(|c| c["key"] == "timeline:min_clips")
                .unwrap()["passed"],
            false
        );
    }

    #[tokio::test]
    async fn must_fix_regressions_nullable_patch_revisi_resubmit_and_file_tx() {
        let tmp = std::env::temp_dir().join(format!("risti-el-mustfix-{}", epoch_seconds()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        let (_, kelas) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        let design_id = kelas[3]["id"].as_i64().unwrap();

        let (_, tpl) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/templates",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "nama": "Preset Design Custom",
                        "config": default_design_template()
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        let tpl_id = tpl["id"].as_i64().unwrap();

        // 1. Create materi with template_id + template_override, then clear both via PATCH null
        let (st_m, m) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "judul": "Poster & Wireframe RisTI",
                        "platform": "instagram",
                        "video_url": "https://www.instagram.com/reel/design01/",
                        "mode_aktivitas": "lab_and_form",
                        "template_id": tpl_id,
                        "template_override": { "tool_policy": "figma" },
                        "form_schema": [
                            { "id": "q1", "type": "text", "question": "Tool utama?", "answer": "figma" }
                        ]
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m, StatusCode::CREATED);
        let mid = m["id"].as_i64().unwrap();
        assert_eq!(m["template_id"], tpl_id);
        assert!(m["template_override"].is_object());
        assert_eq!(m["resolved_template"]["tool_policy"], "figma");
        assert!(m["resolved_template"]["brief"].is_object());
        assert!(m["resolved_template"]["wireframe_template"]["blocks"].as_array().is_some_and(|b| !b.is_empty()));

        // Non-object template_override rejected with 400
        let (st_bad_ov, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/elearning/materi/{mid}"),
                    &admin_token,
                    r#"{"template_override":["invalid"]}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bad_ov, StatusCode::BAD_REQUEST);

        let (st_p, m_patched) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/elearning/materi/{mid}"),
                    &admin_token,
                    r#"{"template_id":null,"template_override":null}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_p, StatusCode::OK);
        assert!(m_patched["template_id"].is_null());
        assert!(m_patched["template_override"].is_null());
        assert_eq!(m_patched["resolved_template"]["tool_policy"], "choice");

        // Register two students in Design class
        let mut stu_tokens = Vec::new();
        let mut stu_ids = Vec::new();
        for i in 1..=2 {
            let (_, u) = read_json(
                app.clone()
                    .oneshot(authed(
                        "POST",
                        "/api/admin/auth/register",
                        &admin_token,
                        &format!(r#"{{"name":"Design {i}","email":"des{i}@risti.local","password":"password123","role":"anggota"}}"#),
                    ))
                    .await
                    .unwrap(),
            )
            .await;
            stu_ids.push(u["id"].as_i64().unwrap());
            let tok = login_as(&app, &format!("des{i}@risti.local"), "password123").await;
            let _ = app
                .clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &tok, &format!(r#"{{"kelas_id":{design_id}}}"#)))
                .await
                .unwrap();
            stu_tokens.push(tok);
        }

        // 2. Unlock + proof file cannot be abused as lampiran_file_id + fail -> grade revisi (40) -> resubmit without lampiran_file_id -> final_score NULL -> grade lulus without override -> 100
        let (ct_p, body_p) = multipart_file("screenshot", "like.png", "image/png", &[0x89, b'P', b'N', b'G', 1], &[]);
        let (st_p_ok, p_out) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/unlock"))
                        .header("authorization", format!("Bearer {}", stu_tokens[0]))
                        .header("content-type", ct_p)
                        .body(Body::from(body_p))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_p_ok, StatusCode::OK);
        let proof_fid = p_out["like_proof_file_id"].as_i64().unwrap();

        let (st_bad_lamp, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{mid}/submit"),
                    &stu_tokens[0],
                    &json!({
                        "form_answers": { "q1": "figma" },
                        "lab_payload": {},
                        "selected_tool": "figma",
                        "lampiran_file_id": proof_fid
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bad_lamp, StatusCode::BAD_REQUEST);

        let (ct_l, body_l) = multipart_file("file", "karya.png", "image/png", &[0x89, b'P', b'N', b'G', 2], &[]);
        let (st_l, l_out) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/lampiran"))
                        .header("authorization", format!("Bearer {}", stu_tokens[0]))
                        .header("content-type", ct_l)
                        .body(Body::from(body_l))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_l, StatusCode::OK);
        let lamp_id = l_out["file_id"].as_i64().unwrap();

        let (_, sub1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{mid}/submit"),
                    &stu_tokens[0],
                    &json!({
                        "form_answers": { "q1": "wrong" },
                        "lab_payload": {},
                        "selected_tool": "figma",
                        "lampiran_file_id": lamp_id
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        let sub_id = sub1["id"].as_i64().unwrap();
        let _ = app
            .clone()
            .oneshot(authed(
                "PATCH",
                &format!("/api/admin/elearning/submissions/{sub_id}"),
                &admin_token,
                r#"{"status":"revisi","final_score":40,"feedback":"Perbaiki"}"#,
            ))
            .await
            .unwrap();

        let (st_sub2, sub2) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{mid}/submit"),
                    &stu_tokens[0],
                    &json!({
                        "form_answers": { "q1": "figma" },
                        "lab_payload": { "wireframe": { "blocks": [{ "id": "wf-1" }] } },
                        "selected_tool": "figma"
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_sub2, StatusCode::OK);
        assert_eq!(sub2["auto_score"], 100);
        assert!(sub2["final_score"].is_null());
        assert_eq!(sub2["lampiran_file_id"], lamp_id);

        let (st_lulus, grd2) = read_json(
            app.clone()
                .oneshot(authed(
                    "PATCH",
                    &format!("/api/admin/elearning/submissions/{sub_id}"),
                    &admin_token,
                    r#"{"status":"lulus","feedback":"Oke"}"#,
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_lulus, StatusCode::OK);
        assert_eq!(grd2["final_score"], 100);

        // 3. Duplicate kode on certificate upload must roll back files row and delete temp upload
        let (ct_c1, body_c1) = multipart_file(
            "file",
            "c1.pdf",
            "application/pdf",
            b"%PDF-1.4\n",
            &[("user_id", &stu_ids[0].to_string()), ("kelas_id", &design_id.to_string()), ("kode", "CERT-DUP-1")],
        );
        let (st_c1, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/elearning/sertifikat")
                        .header("authorization", format!("Bearer {admin_token}"))
                        .header("content-type", ct_c1)
                        .body(Body::from(body_c1))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_c1, StatusCode::CREATED);

        let (st_fb, files_before) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_fb, StatusCode::OK, "files_before: {files_before}");
        let db_count_before = files_before.as_array().unwrap().len();
        let disk_count_before = std::fs::read_dir(&tmp).unwrap().count();

        let (ct_c2, body_c2) = multipart_file(
            "file",
            "c2.pdf",
            "application/pdf",
            b"%PDF-1.4\n",
            &[("user_id", &stu_ids[1].to_string()), ("kelas_id", &design_id.to_string()), ("kode", "CERT-DUP-1")],
        );
        let (st_c2, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/elearning/sertifikat")
                        .header("authorization", format!("Bearer {admin_token}"))
                        .header("content-type", ct_c2)
                        .body(Body::from(body_c2))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_c2, StatusCode::CONFLICT);

        let (st_fa, files_after) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_fa, StatusCode::OK, "files_after: {files_after}");
        assert_eq!(files_after.as_array().unwrap().len(), db_count_before);
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), disk_count_before);

        // Replacing student 1 certificate must delete the old cert file from DB and disk
        let (ct_c3, body_c3) = multipart_file(
            "file",
            "c1_v2.pdf",
            "application/pdf",
            b"%PDF-1.4\nv2\n",
            &[("user_id", &stu_ids[0].to_string()), ("kelas_id", &design_id.to_string()), ("kode", "CERT-DUP-1")],
        );
        let (st_c3, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post("/api/admin/elearning/sertifikat")
                        .header("authorization", format!("Bearer {admin_token}"))
                        .header("content-type", ct_c3)
                        .body(Body::from(body_c3))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_c3, StatusCode::CREATED);

        let (_, files_after_replace) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(files_after_replace.as_array().unwrap().len(), db_count_before);
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), disk_count_before);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn negative_checks_network_and_programming_labs() {
        let tpl_n = default_network_template();
        let (rep_n, score_n) = evaluate_submission(&EvalInput {
            lab_type: "network",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl_n,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "nodes": [
                    { "id": "r1", "type": "router", "label": "R-Core", "ip": "192.168.10.1", "mask": "255.255.255.0", "gateway": "", "vlan": 1 },
                    { "id": "sw1", "type": "switch", "label": "SW-Lab", "ip": "", "mask": "", "gateway": "", "vlan": 1 },
                    { "id": "pc1", "type": "pc", "label": "PC-01", "ip": "192.168.99.20", "mask": "255.255.255.0", "gateway": "192.168.10.1", "vlan": 1 },
                    { "id": "srv1", "type": "server", "label": "Server-RisTI", "ip": "192.168.10.10", "mask": "255.255.255.0", "gateway": "192.168.10.1", "vlan": 1 }
                ],
                "links": [
                    { "from": "r1", "to": "sw1", "cable": "straight" },
                    { "from": "sw1", "to": "srv1", "cable": "straight" }
                ]
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert!(score_n.unwrap() < 100, "network negative rep: {rep_n}");
        let net_checks = rep_n["lab_checks"].as_array().unwrap();
        assert_eq!(net_checks.iter().find(|c| c["key"] == "node:pc-01").unwrap()["passed"], false);
        assert_eq!(net_checks.iter().find(|c| c["key"] == "link:pc-01-sw-lab").unwrap()["passed"], false);
        assert_eq!(net_checks.iter().find(|c| c["key"] == "ping:pc-01->server-risti").unwrap()["passed"], false);

        let tpl_p = default_programming_template();
        let (rep_p, score_p) = evaluate_submission(&EvalInput {
            lab_type: "programming",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl_p,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "use_bootstrap": false,
                "files": {
                    "html": "<div>Tanpa komponen wajib</div>",
                    "css": "",
                    "js": "console.log('idle');"
                }
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert!(score_p.unwrap() < 100, "prog negative rep: {rep_p}");
        let prog_checks = rep_p["lab_checks"].as_array().unwrap();
        assert_eq!(prog_checks.iter().find(|c| c["key"] == "code:bootstrap").unwrap()["passed"], false);
        assert_eq!(prog_checks.iter().find(|c| c["key"] == "code:html:0").unwrap()["passed"], false);
        assert_eq!(prog_checks.iter().find(|c| c["key"] == "code:html:1").unwrap()["passed"], false);
        assert_eq!(prog_checks.iter().find(|c| c["key"] == "code:js:2").unwrap()["passed"], false);
    }

    #[tokio::test]
    async fn should_fix_orphan_cleanup_and_non_n_plus_one_endpoints() {
        let tmp = std::env::temp_dir().join(format!("risti-el-shouldfix-{}-{}", epoch_seconds(), hex_token(4)));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        let (st_str, str_out) = read_json(
            app.clone()
                .oneshot(Request::get("/api/organisasi/struktur").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_str, StatusCode::OK);
        assert_eq!(str_out["filter"], "all");

        let (_, kelas) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        let design_id = kelas[3]["id"].as_i64().unwrap();

        let (st_m1, m1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "judul": "Materi Cleanup 1",
                        "platform": "instagram",
                        "video_url": "https://www.instagram.com/reel/cleanup1/",
                        "mode_aktivitas": "lab_and_form"
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m1, StatusCode::CREATED);
        let mid = m1["id"].as_i64().unwrap();

        let (st_m2, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "judul": "Materi Cleanup 2",
                        "platform": "tiktok",
                        "video_url": "https://www.tiktok.com/@risti/video/2",
                        "mode_aktivitas": "form_only"
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m2, StatusCode::CREATED);

        let (st_list, list_out) = read_json(
            app.clone()
                .oneshot(authed(
                    "GET",
                    &format!("/api/admin/elearning/materi?kelas_id={design_id}"),
                    &admin_token,
                    "",
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_list, StatusCode::OK);
        assert_eq!(list_out.as_array().unwrap().len(), 2);
        assert!(list_out[0]["resolved_template"].is_object());

        let _ = app
            .clone()
            .oneshot(authed(
                "POST",
                "/api/admin/auth/register",
                &admin_token,
                r#"{"name":"Cleanup Student","email":"cleanup@risti.local","password":"password123","role":"anggota"}"#,
            ))
            .await
            .unwrap();
        let stu_tok = login_as(&app, "cleanup@risti.local", "password123").await;
        let _ = app
            .clone()
            .oneshot(authed(
                "POST",
                "/api/elearning/enroll",
                &stu_tok,
                &format!(r#"{{"kelas_id":{design_id}}}"#),
            ))
            .await
            .unwrap();

        // Unlock -> creates like_proof file
        let (ct_p, body_p) = multipart_file("screenshot", "like.png", "image/png", &[0x89, b'P', b'N', b'G', 1], &[]);
        let (st_u, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/unlock"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_p)
                        .body(Body::from(body_p))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_u, StatusCode::OK);

        // Repeated /lampiran upload before submit must delete previous unsubmitted lampiran (L1)
        let (ct_l1, body_l1) = multipart_file("file", "karya1.png", "image/png", &[0x89, b'P', b'N', b'G', 2], &[]);
        let (_, l1) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/lampiran"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_l1)
                        .body(Body::from(body_l1))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        let l1_id = l1["file_id"].as_i64().unwrap();

        let (ct_l2, body_l2) = multipart_file("file", "karya2.png", "image/png", &[0x89, b'P', b'N', b'G', 3], &[]);
        let (_, l2) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/lampiran"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_l2)
                        .body(Body::from(body_l2))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        let l2_id = l2["file_id"].as_i64().unwrap();

        let (_, files_after_reupload) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        let ids1: Vec<i64> = files_after_reupload
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["id"].as_i64().unwrap())
            .collect();
        assert_eq!(ids1.len(), 2);
        assert!(!ids1.contains(&l1_id));
        assert!(ids1.contains(&l2_id));
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 2);

        // Submit L2 -> upload L3 (L2 kept until submit replaces it) -> resubmit L3 deletes L2
        let (st_s1, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{mid}/submit"),
                    &stu_tok,
                    &json!({
                        "form_answers": {},
                        "lab_payload": { "wireframe": { "blocks": [{ "id": "b1" }] } },
                        "selected_tool": "figma",
                        "lampiran_file_id": l2_id
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s1, StatusCode::OK);

        let (ct_l3, body_l3) = multipart_file("file", "karya3.png", "image/png", &[0x89, b'P', b'N', b'G', 4], &[]);
        let (_, l3) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{mid}/lampiran"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_l3)
                        .body(Body::from(body_l3))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        let l3_id = l3["file_id"].as_i64().unwrap();
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 3);

        let (st_s2, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{mid}/submit"),
                    &stu_tok,
                    &json!({
                        "form_answers": {},
                        "lab_payload": { "wireframe": { "blocks": [{ "id": "b2" }] } },
                        "selected_tool": "figma",
                        "lampiran_file_id": l3_id
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s2, StatusCode::OK);

        let (_, files_after_resubmit) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        let ids2: Vec<i64> = files_after_resubmit
            .as_array()
            .unwrap()
            .iter()
            .map(|f| f["id"].as_i64().unwrap())
            .collect();
        assert_eq!(ids2.len(), 2);
        assert!(!ids2.contains(&l2_id));
        assert!(ids2.contains(&l3_id));
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 2);

        // Delete materi -> cascades progress + submission AND removes proof + L3 from files + disk
        let (st_del, _) = read_json(
            app.clone()
                .oneshot(authed("DELETE", &format!("/api/admin/elearning/materi/{mid}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_del, StatusCode::OK);

        let (_, files_after_del) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/files", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(files_after_del.as_array().unwrap().len(), 0);
        assert_eq!(std::fs::read_dir(&tmp).unwrap().count(), 0);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn template_override_merges_partial_and_empty_objects_with_base() {
        let base = default_design_template().to_string();
        let kept = resolve_template_config_values(&base, None, Some("{}"));
        assert_eq!(kept["tool_policy"], "choice");
        assert!(kept["wireframe_template"]["blocks"].is_array());

        let merged = resolve_template_config_values(
            &base,
            Some(r#"{"tool_policy":"canva","rubric":["A"]}"#),
            Some(r#"{"tool_policy":"figma"}"#),
        );
        assert_eq!(merged["tool_policy"], "figma");
        assert_eq!(merged["rubric"], json!(["A"]));
    }

    #[test]
    fn review_fixes_cinema_enabled_modes_and_form_edge_cases() {
        // 1. Virtual Camera only: disabled timeline_target must not lower score
        let mut cam_only = default_cinema_template();
        cam_only["enabled_modes"] = json!(["virtual_camera"]);
        let (rep_cam, score_cam) = evaluate_submission(&EvalInput {
            lab_type: "cinema",
            mode_aktivitas: "lab_and_form",
            template_config: &cam_only,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "camera": { "iso": 400, "aperture": 2.8, "kelvin": 5000, "shutter": "1/100", "focal_mm": 50, "grid": "thirds" }
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_cam, Some(100), "cam_only rep: {rep_cam}");
        assert!(
            rep_cam["lab_checks"]
                .as_array()
                .unwrap()
                .iter()
                .all(|c| c["key"].as_str().unwrap_or("").starts_with("camera:"))
        );

        // 2. Timeline Editor only: disabled camera_target must not lower score
        let mut tl_only = default_cinema_template();
        tl_only["enabled_modes"] = json!(["timeline_editor"]);
        let (rep_tl, score_tl) = evaluate_submission(&EvalInput {
            lab_type: "cinema",
            mode_aktivitas: "lab_and_form",
            template_config: &tl_only,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &json!({
                "timeline_clips": [
                    { "track": "video", "label": "Opening Shot", "start": 0 },
                    { "track": "video", "label": "B-Roll Kampus", "start": 4 },
                    { "track": "video", "label": "Closing RisTI", "start": 8 },
                    { "track": "text", "label": "Judul", "start": 1 },
                    { "track": "audio", "label": "BGM", "start": 0 }
                ]
            }),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_tl, Some(100), "tl_only rep: {rep_tl}");
        assert!(
            rep_tl["lab_checks"]
                .as_array()
                .unwrap()
                .iter()
                .all(|c| c["key"].as_str().unwrap_or("").starts_with("timeline:"))
        );

        // 3. Number questions without answer key are manual; design form_only sets manual_review_required=false when all auto-checked
        let (rep_num, score_num) = evaluate_submission(&EvalInput {
            lab_type: "design",
            mode_aktivitas: "form_only",
            template_config: &json!({}),
            form_schema: &json!([
                { "id": "q1", "type": "number", "question": "Ukuran PX?" },
                { "id": "q2", "type": "number", "question": "Margin?", "answer": "" }
            ]),
            form_answers: &json!({ "q1": 100, "q2": 16 }),
            lab_payload: &json!({}),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_num, None);
        assert_eq!(rep_num["manual_items_count"], 2);
        assert_eq!(rep_num["manual_review_required"], true);

        let (rep_df, score_df) = evaluate_submission(&EvalInput {
            lab_type: "design",
            mode_aktivitas: "form_only",
            template_config: &json!({}),
            form_schema: &json!([
                { "id": "q1", "type": "text", "question": "Prinsip?", "answer": "kontras" }
            ]),
            form_answers: &json!({ "q1": "Kontras" }),
            lab_payload: &json!({}),
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_df, Some(100));
        assert_eq!(rep_df["manual_review_required"], false);
    }

    #[tokio::test]
    async fn review_fixes_lampiran_scope_and_admin_pagination() {
        let tmp = std::env::temp_dir().join(format!("risti-el-revfix-{}-{}", epoch_seconds(), hex_token(4)));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;

        let (_, kelas) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        let design_id = kelas[3]["id"].as_i64().unwrap();

        let (_, m1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "judul": "Materi Rev 1",
                        "platform": "instagram",
                        "video_url": "https://www.instagram.com/reel/rev1/",
                        "mode_aktivitas": "lab_and_form"
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        let m1_id = m1["id"].as_i64().unwrap();

        let (_, m2) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": design_id,
                        "judul": "Materi Rev 2",
                        "platform": "tiktok",
                        "video_url": "https://www.tiktok.com/@risti/video/rev2",
                        "mode_aktivitas": "form_only",
                        "form_schema": [{ "id": "q1", "type": "text", "question": "OK?", "answer": "ok" }]
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        let m2_id = m2["id"].as_i64().unwrap();

        let _ = app
            .clone()
            .oneshot(authed(
                "POST",
                "/api/admin/auth/register",
                &admin_token,
                r#"{"name":"Rev Student","email":"rev@risti.local","password":"password123","role":"anggota"}"#,
            ))
            .await
            .unwrap();
        let stu_tok = login_as(&app, "rev@risti.local", "password123").await;
        let _ = app
            .clone()
            .oneshot(authed(
                "POST",
                "/api/elearning/enroll",
                &stu_tok,
                &format!(r#"{{"kelas_id":{design_id}}}"#),
            ))
            .await
            .unwrap();

        // Unlock both lessons
        let (ct_p1, body_p1) = multipart_file("screenshot", "p1.png", "image/png", &[0x89, b'P', b'N', b'G', 1], &[]);
        let (st_u1, p1) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{m1_id}/unlock"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_p1)
                        .body(Body::from(body_p1))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_u1, StatusCode::OK);
        let p1_fid = p1["like_proof_file_id"].as_i64().unwrap();

        let (ct_p2, body_p2) = multipart_file("screenshot", "p2.png", "image/png", &[0x89, b'P', b'N', b'G', 2], &[]);
        let (st_u2, _) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{m2_id}/unlock"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_p2)
                        .body(Body::from(body_p2))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_u2, StatusCode::OK);

        // Upload lampiran for M1
        let (ct_l1, body_l1) = multipart_file("file", "l1.png", "image/png", &[0x89, b'P', b'N', b'G', 3], &[]);
        let (_, l1) = read_json(
            app.clone()
                .oneshot(
                    Request::post(format!("/api/elearning/materi/{m1_id}/lampiran"))
                        .header("authorization", format!("Bearer {stu_tok}"))
                        .header("content-type", ct_l1)
                        .body(Body::from(body_l1))
                        .unwrap(),
                )
                .await
                .unwrap(),
        )
        .await;
        let l1_fid = l1["file_id"].as_i64().unwrap();

        // Reject proof file and cross-lesson lampiran as lampiran_file_id -> 400
        let (st_bad_proof, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m2_id}/submit"),
                    &stu_tok,
                    &json!({ "form_answers": { "q1": "ok" }, "lampiran_file_id": p1_fid }).to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_bad_proof, StatusCode::BAD_REQUEST);

        let (st_cross_lesson, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m2_id}/submit"),
                    &stu_tok,
                    &json!({ "form_answers": { "q1": "ok" }, "lampiran_file_id": l1_fid }).to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_cross_lesson, StatusCode::BAD_REQUEST);

        // Valid submissions for M1 and M2
        let (st_s1, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m1_id}/submit"),
                    &stu_tok,
                    &json!({
                        "form_answers": {},
                        "lab_payload": { "wireframe": { "blocks": [{ "id": "b1" }] } },
                        "selected_tool": "figma",
                        "lampiran_file_id": l1_fid
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s1, StatusCode::OK);

        let (st_s2, _) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m2_id}/submit"),
                    &stu_tok,
                    &json!({ "form_answers": { "q1": "ok" } }).to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_s2, StatusCode::OK);

        // Admin pagination query params limit & offset must succeed (200) and page cleanly
        let (st_pr0, pr0) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/proofs?limit=1&offset=0", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_pr0, StatusCode::OK);
        let (st_pr1, pr1) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/proofs?limit=1&offset=1", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_pr1, StatusCode::OK);
        assert_eq!(pr0.as_array().unwrap().len(), 1);
        assert_eq!(pr1.as_array().unwrap().len(), 1);
        assert_ne!(pr0[0]["progress_id"], pr1[0]["progress_id"]);

        let (st_sb0, sb0) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/submissions?limit=1&offset=0", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_sb0, StatusCode::OK);
        let (st_sb1, sb1) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/submissions?limit=1&offset=1", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_sb1, StatusCode::OK);
        assert_eq!(sb0.as_array().unwrap().len(), 1);
        assert_eq!(sb1.as_array().unwrap().len(), 1);
        assert_ne!(sb0[0]["id"], sb1[0]["id"]);

        let (st_en0, en0) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/enrollments?limit=1&offset=0", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_en0, StatusCode::OK);
        assert_eq!(en0.as_array().unwrap().len(), 1);
        let (st_en1, en1) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/enrollments?limit=1&offset=1", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_en1, StatusCode::OK);
        assert_eq!(en1.as_array().unwrap().len(), 0);

        let (st_cert0, cert0) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/admin/elearning/sertifikat?limit=1&offset=0", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_cert0, StatusCode::OK);
        assert!(cert0.is_array());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn router_on_a_stick_cross_subnet_ping_matches_connected_component() {
        let tpl = json!({
            "expected_config": {
                "required_pings": [{ "from_label": "PC-01", "to_label": "Server-RisTI" }]
            }
        });
        let connected = json!({
            "nodes": [
                { "id": "pc1", "type": "pc", "label": "PC-01", "ip": "192.168.10.20", "mask": "255.255.255.0", "gateway": "192.168.10.1" },
                { "id": "sw1", "type": "switch", "label": "SW-Lab", "ip": "", "mask": "", "gateway": "" },
                { "id": "srv1", "type": "server", "label": "Server-RisTI", "ip": "192.168.20.10", "mask": "255.255.255.0", "gateway": "192.168.20.1" },
                { "id": "r1", "type": "router", "label": "R-Core", "ip": "192.168.10.1", "mask": "255.255.255.0", "gateway": "" }
            ],
            "links": [
                { "from": "pc1", "to": "sw1", "cable": "straight" },
                { "from": "sw1", "to": "srv1", "cable": "straight" },
                { "from": "sw1", "to": "r1", "cable": "straight" }
            ]
        });
        let (rep_ok, score_ok) = evaluate_submission(&EvalInput {
            lab_type: "network",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &connected,
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_ok, Some(100), "router-on-a-stick ping should pass: {rep_ok}");

        let disconnected_router = json!({
            "nodes": connected["nodes"],
            "links": [
                { "from": "pc1", "to": "sw1", "cable": "straight" },
                { "from": "sw1", "to": "srv1", "cable": "straight" }
            ]
        });
        let (_, score_no_router) = evaluate_submission(&EvalInput {
            lab_type: "network",
            mode_aktivitas: "lab_and_form",
            template_config: &tpl,
            form_schema: &json!([]),
            form_answers: &json!({}),
            lab_payload: &disconnected_router,
            selected_tool: "",
            design_url: "",
            lampiran_file_id: None,
        });
        assert_eq!(score_no_router, Some(0));
    }

    #[tokio::test]
    async fn admin_can_open_and_submit_all_classes_without_conflict() {
        let tmp = std::env::temp_dir().join(format!("risti-el-admin-multi-{}", epoch_seconds()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let app = crate::routes::build_router(test_state_with_dir(&tmp), &[]);
        let admin_token = login_as(&app, "admin@risti.local", crate::auth::TEMP_ADMIN_PASSWORD).await;
        let (_, kelas_list) = read_json(
            app.clone()
                .oneshot(Request::get("/api/elearning/kelas").body(Body::empty()).unwrap())
                .await
                .unwrap(),
        )
        .await;
        let k_net = kelas_list.as_array().unwrap().iter().find(|k| k["slug"] == "it-network").unwrap()["id"].as_i64().unwrap();
        let k_prog = kelas_list.as_array().unwrap().iter().find(|k| k["slug"] == "programming").unwrap()["id"].as_i64().unwrap();

        let (st_m1, m1) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": k_net,
                        "judul": "Net Admin Test",
                        "platform": "instagram",
                        "video_url": "https://www.instagram.com/risti.ung/",
                        "mode_aktivitas": "form_only",
                        "form_schema": [{ "id": "q1", "type": "text", "question": "Port HTTP?", "answer": "80" }]
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m1, StatusCode::CREATED);
        let m1_id = m1["id"].as_i64().unwrap();

        let (st_m2, m2) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    "/api/admin/elearning/materi",
                    &admin_token,
                    &json!({
                        "kelas_id": k_prog,
                        "judul": "Prog Admin Test",
                        "platform": "tiktok",
                        "video_url": "https://www.tiktok.com/@risti.ung",
                        "mode_aktivitas": "form_only",
                        "form_schema": [{ "id": "q1", "type": "number", "question": "2+2?", "answer": 4 }]
                    })
                    .to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_m2, StatusCode::CREATED);
        let m2_id = m2["id"].as_i64().unwrap();

        // Admin enrolled in IT Network can still inspect and submit Programming directly.
        let (st_enr, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &admin_token, &format!(r#"{{"kelas_id":{k_net}}}"#)))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_enr, StatusCode::CREATED);

        let (st_me_prog, me_prog) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/elearning/me?kelas_id={k_prog}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_me_prog, StatusCode::OK);
        assert_eq!(me_prog["kelas"]["id"], k_prog);

        let (st_lm_all, lm_all) = read_json(
            app.clone()
                .oneshot(authed("GET", "/api/elearning/materi", &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_lm_all, StatusCode::OK);
        let all_ids: Vec<i64> = lm_all
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["id"].as_i64().unwrap())
            .collect();
        assert!(all_ids.contains(&m1_id) && all_ids.contains(&m2_id));

        let (st_lm, lm_prog) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/elearning/materi?kelas_id={k_prog}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_lm, StatusCode::OK);
        assert_eq!(lm_prog.as_array().unwrap()[0]["id"], m2_id);

        // Open and submit Programming lesson directly without proof unlock.
        let (st_det, det) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/elearning/materi/{m2_id}"), &admin_token, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_det, StatusCode::OK);
        assert_eq!(det["kelas"]["id"], k_prog);

        let (st_sub, sub) = read_json(
            app.clone()
                .oneshot(authed(
                    "POST",
                    &format!("/api/elearning/materi/{m2_id}/submit"),
                    &admin_token,
                    &json!({ "form_answers": { "q1": 4 } }).to_string(),
                ))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_sub, StatusCode::OK);
        assert_eq!(sub["auto_score"], 100);

        // Non-admin learner stays locked to 1 class & mandatory like gate.
        let _ = app
            .clone()
            .oneshot(authed(
                "POST",
                "/api/admin/auth/register",
                &admin_token,
                r#"{"name":"Siswa Lock","email":"lock@risti.local","password":"password123","role":"anggota"}"#,
            ))
            .await
            .unwrap();
        let stu_tok = login_as(&app, "lock@risti.local", "password123").await;
        let _ = app
            .clone()
            .oneshot(authed("POST", "/api/elearning/enroll", &stu_tok, &format!(r#"{{"kelas_id":{k_net}}}"#)))
            .await
            .unwrap();
        let (st_stu_switch, _) = read_json(
            app.clone()
                .oneshot(authed("POST", "/api/elearning/enroll", &stu_tok, &format!(r#"{{"kelas_id":{k_prog}}}"#)))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_stu_switch, StatusCode::CONFLICT);
        let (st_stu_cross, _) = read_json(
            app.clone()
                .oneshot(authed("GET", &format!("/api/elearning/materi/{m2_id}"), &stu_tok, ""))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_stu_cross, StatusCode::FORBIDDEN);
        let (st_stu_locked, _) = read_json(
            app.oneshot(authed("POST", &format!("/api/elearning/materi/{m1_id}/submit"), &stu_tok, r#"{"form_answers":{"q1":"80"}}"#))
                .await
                .unwrap(),
        )
        .await;
        assert_eq!(st_stu_locked, StatusCode::FORBIDDEN);

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
