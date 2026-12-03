//! SQLite persistence for the admin systems (Sekum + Bendum).
//!
//! One file database (`data/risti.db` by default, overridable with the
//! `DATABASE_PATH` env var). Schema is created by versioned migrations run
//! on startup; the public catalog (`data.rs`) stays in-memory and untouched.
//!
//! Access is intentionally simple: a single `Mutex<Connection>` shared by
//! handlers. This is an internal single-instance tool; the lock is held
//! only for the duration of one query batch, never across `.await` points
//! that do other work.

use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard};

use rusqlite::{Connection, params};

use crate::common::epoch_seconds;

/// Migration v2 (2026-12-03, deferred items):
/// - `inquiries`: admissions inquiries moved out of the in-memory store
///   (they were lost on every restart) into SQLite.
/// - `absen_links`: one row per QR / self-service absen link for a
///   kegiatan; the token is random and unguessable.
/// - `ofa_rule_presets` + `ofa_preset_items`: named OFA split-rule
///   presets (nominal or persen allocations). Presets start empty —
///   no fixed split is assumed.
const MIGRATION_V2: &str = r#"
CREATE TABLE IF NOT EXISTS inquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    level TEXT NOT NULL,
    program TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    created_at_epoch_s INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inquiries_email ON inquiries(email);
CREATE TABLE IF NOT EXISTS absen_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kegiatan_id INTEGER NOT NULL REFERENCES kegiatan(id),
    token TEXT NOT NULL UNIQUE,
    berlaku_sampai_epoch INTEGER NOT NULL,
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_absen_links_token ON absen_links(token);
CREATE INDEX IF NOT EXISTS idx_absen_links_kegiatan ON absen_links(kegiatan_id);
CREATE TABLE IF NOT EXISTS ofa_rule_presets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nama TEXT NOT NULL UNIQUE,
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ofa_preset_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    preset_id INTEGER NOT NULL REFERENCES ofa_rule_presets(id) ON DELETE CASCADE,
    penerima TEXT NOT NULL,
    proker_id INTEGER REFERENCES proker(id),
    mode TEXT NOT NULL DEFAULT 'nominal',
    persen REAL,
    jumlah INTEGER
);
CREATE INDEX IF NOT EXISTS idx_ofa_preset_items_preset ON ofa_preset_items(preset_id);
"#;

const MIGRATIONS: &[(i64, &str)] = &[(1, MIGRATION_V1), (2, MIGRATION_V2)];

const MIGRATION_V1: &str = r#"
CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'anggota',
    active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id INTEGER NOT NULL DEFAULT 0,
    detail TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS proker (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nama TEXT NOT NULL,
    deskripsi TEXT NOT NULL DEFAULT '',
    penanggung_jawab TEXT NOT NULL DEFAULT '',
    periode TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'rencana',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kegiatan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proker_id INTEGER REFERENCES proker(id),
    nama TEXT NOT NULL,
    tanggal TEXT NOT NULL,
    jam_mulai TEXT NOT NULL DEFAULT '',
    jam_selesai TEXT NOT NULL DEFAULT '',
    lokasi TEXT NOT NULL DEFAULT '',
    penanggung_jawab TEXT NOT NULL DEFAULT '',
    deskripsi TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'rencana',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (
    kind TEXT PRIMARY KEY,
    last_no INTEGER NOT NULL DEFAULT 0,
    year INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS surat_masuk (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nomor TEXT NOT NULL UNIQUE,
    tanggal_terima TEXT NOT NULL,
    tanggal_surat TEXT NOT NULL DEFAULT '',
    pengirim TEXT NOT NULL,
    perihal TEXT NOT NULL,
    klasifikasi TEXT NOT NULL DEFAULT 'umum',
    isi TEXT NOT NULL DEFAULT '',
    file_id INTEGER REFERENCES files(id),
    status TEXT NOT NULL DEFAULT 'baru',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS disposisi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    surat_masuk_id INTEGER NOT NULL REFERENCES surat_masuk(id),
    tujuan TEXT NOT NULL,
    instruksi TEXT NOT NULL DEFAULT '',
    batas_waktu TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'baru',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS surat_keluar (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nomor TEXT NOT NULL UNIQUE,
    tanggal TEXT NOT NULL,
    tujuan TEXT NOT NULL,
    perihal TEXT NOT NULL,
    isi TEXT NOT NULL DEFAULT '',
    penandatangan TEXT NOT NULL DEFAULT '',
    template_id INTEGER REFERENCES template_surat(id),
    file_id INTEGER REFERENCES files(id),
    status TEXT NOT NULL DEFAULT 'draf',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS template_surat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nama TEXT NOT NULL,
    jenis TEXT NOT NULL,
    isi TEXT NOT NULL,
    variabel TEXT NOT NULL DEFAULT '[]',
    versi INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS absensi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kegiatan_id INTEGER NOT NULL REFERENCES kegiatan(id),
    nama TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'hadir',
    waktu TEXT NOT NULL DEFAULT '',
    dicatat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    UNIQUE(kegiatan_id, nama)
);
CREATE TABLE IF NOT EXISTS inventaris (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kode TEXT NOT NULL UNIQUE,
    nama TEXT NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'umum',
    jumlah INTEGER NOT NULL DEFAULT 0,
    dipinjam INTEGER NOT NULL DEFAULT 0,
    kondisi TEXT NOT NULL DEFAULT 'baik',
    lokasi TEXT NOT NULL DEFAULT '',
    tanggal_perolehan TEXT NOT NULL DEFAULT '',
    sumber_dana TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS inventaris_riwayat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    inventaris_id INTEGER NOT NULL REFERENCES inventaris(id),
    jenis TEXT NOT NULL,
    jumlah INTEGER NOT NULL DEFAULT 0,
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pedoman (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    judul TEXT NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'umum',
    versi INTEGER NOT NULL DEFAULT 1,
    file_id INTEGER REFERENCES files(id),
    berlaku INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'berlaku',
    tanggal_berlaku TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    mime TEXT NOT NULL DEFAULT '',
    visibility TEXT NOT NULL DEFAULT 'umum',
    entity_type TEXT NOT NULL DEFAULT '',
    entity_id INTEGER NOT NULL DEFAULT 0,
    uploaded_by INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kas_transaksi (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tanggal TEXT NOT NULL,
    jenis TEXT NOT NULL,
    jumlah INTEGER NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'umum',
    proker_id INTEGER REFERENCES proker(id),
    rab_item_id INTEGER REFERENCES rab_item(id),
    keterangan TEXT NOT NULL DEFAULT '',
    bukti_file_id INTEGER REFERENCES files(id),
    status TEXT NOT NULL DEFAULT 'aktif',
    batal_alasan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rab (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proker_id INTEGER NOT NULL UNIQUE REFERENCES proker(id),
    judul TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draf',
    catatan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    disetujui_oleh INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rab_item (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    rab_id INTEGER NOT NULL REFERENCES rab(id),
    uraian TEXT NOT NULL,
    volume REAL NOT NULL DEFAULT 1,
    satuan TEXT NOT NULL DEFAULT 'paket',
    harga_satuan INTEGER NOT NULL,
    jumlah INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS arsip (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    judul TEXT NOT NULL,
    kategori TEXT NOT NULL DEFAULT 'umum',
    proker_id INTEGER REFERENCES proker(id),
    file_id INTEGER REFERENCES files(id),
    diunggah_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ofa_pemasukan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tanggal TEXT NOT NULL,
    sumber TEXT NOT NULL,
    jumlah INTEGER NOT NULL,
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS ofa_pembagian (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tanggal TEXT NOT NULL,
    penerima TEXT NOT NULL,
    proker_id INTEGER REFERENCES proker(id),
    mode TEXT NOT NULL DEFAULT 'nominal',
    persen REAL,
    jumlah INTEGER,
    status TEXT NOT NULL DEFAULT 'rencana',
    keterangan TEXT NOT NULL DEFAULT '',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS spj (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    proker_id INTEGER NOT NULL REFERENCES proker(id),
    periode TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draf',
    versi INTEGER NOT NULL DEFAULT 1,
    ringkasan_json TEXT NOT NULL DEFAULT '{}',
    dibuat_oleh INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_kegiatan_tanggal ON kegiatan(tanggal);
CREATE INDEX IF NOT EXISTS idx_kas_tanggal ON kas_transaksi(tanggal);
CREATE INDEX IF NOT EXISTS idx_kas_proker ON kas_transaksi(proker_id);
CREATE INDEX IF NOT EXISTS idx_absensi_kegiatan ON absensi(kegiatan_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity, entity_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
"#;

#[derive(Clone)]
pub struct Db {
    conn: Arc<Mutex<Connection>>,
}

impl Db {
    pub fn open(path: &str) -> Result<Self, rusqlite::Error> {
        if let Some(parent) = Path::new(path).parent().filter(|p| !p.as_os_str().is_empty()) {
            std::fs::create_dir_all(parent).map_err(|e| {
                rusqlite::Error::SqliteFailure(
                    rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CANTOPEN),
                    Some(format!("cannot create database directory: {e}")),
                )
            })?;
        }
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    /// In-memory database used by tests via `AppState::new`.
    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, rusqlite::Error> {
        let conn = Connection::open_in_memory()?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    /// Lock the connection. Poisoning is treated as recoverable.
    pub fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Run pending migrations. Safe to call on every startup; each
    /// version is applied once, in order, so an existing v1 database
    /// picks up v2 without losing data.
    pub fn migrate(&self) -> Result<(), rusqlite::Error> {
        let conn = self.lock();
        for (version, sql) in MIGRATIONS {
            let applied: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM schema_migrations WHERE version = ?1",
                    params![version],
                    |row| row.get(0),
                )
                .unwrap_or(0);
            if applied == 0 {
                conn.execute_batch(sql)?;
                conn.execute(
                    "INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                    params![version, epoch_seconds() as i64],
                )?;
            }
        }
        Ok(())
    }

    /// Append one audit row. Failures are swallowed: auditing must never
    /// break the operation it records.
    pub fn audit(
        &self,
        user_id: Option<i64>,
        action: &str,
        entity: &str,
        entity_id: i64,
        detail: &str,
    ) {
        let conn = self.lock();
        let _ = conn.execute(
            "INSERT INTO audit_logs (user_id, action, entity, entity_id, detail, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![user_id, action, entity, entity_id, detail, epoch_seconds() as i64],
        );
    }
}

/// Seed the very first admin user when the users table is empty.
///
/// Credentials come from `ADMIN_EMAIL` / `ADMIN_PASSWORD` when set,
/// otherwise the documented temporary password is used and the caller
/// must print a loud warning. Returns the seeded (email, password) pair
/// only when a user was actually created, so the caller can report it.
pub fn seed_admin(db: &Db) -> Option<(String, String)> {
    let count: i64 = {
        let conn = db.lock();
        conn.query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))
            .unwrap_or(0)
    };
    if count > 0 {
        return None;
    }
    let email = std::env::var("ADMIN_EMAIL").unwrap_or_else(|_| "admin@risti.local".to_string());
    let password = std::env::var("ADMIN_PASSWORD")
        .unwrap_or_else(|_| crate::auth::TEMP_ADMIN_PASSWORD.to_string());
    let hash = crate::auth::hash_password(&password).ok()?;
    {
        let conn = db.lock();
        let now = epoch_seconds() as i64;
        conn.execute(
            "INSERT INTO users (name, email, password_hash, role, active, created_at, updated_at) VALUES (?1, ?2, ?3, 'admin', 1, ?4, ?4)",
            params!["Administrator", email, hash, now],
        )
        .ok()?;
    }
    Some((email, password))
}
