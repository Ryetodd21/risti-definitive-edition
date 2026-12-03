//! PDF rendering for SPJ (Surat Pertanggungjawaban) using `printpdf`
//! (pure Rust, no system dependencies).
//!
//! The PDF contains exactly the same data as the SPJ JSON snapshot:
//! proker, periode, RAB items with realisasi, kas transactions,
//! attendance recap, totals, and a signature / approval block.
//! Built-in Helvetica only supports WinAnsi text, so all strings are
//! sanitised to plain ASCII first.

use chrono::{DateTime, Utc};
use printpdf::*;

use crate::bendum::SpjOut;

const PAGE_W: f32 = 210.0;
const PAGE_H: f32 = 297.0;
const MARGIN: f32 = 18.0;
const RIGHT: f32 = PAGE_W - MARGIN;
const TOP: f32 = 278.0;
const BOTTOM: f32 = 18.0;

/// "Rp 1.500.000" — thousands separated by dots, Indonesian style.
pub fn rupiah(n: i64) -> String {
    let neg = n < 0;
    let digits: Vec<char> = n.unsigned_abs().to_string().chars().collect();
    let mut grouped = String::new();
    for (i, c) in digits.iter().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            grouped.push('.');
        }
        grouped.push(*c);
    }
    let grouped: String = grouped.chars().rev().collect();
    format!("Rp {}{}", if neg { "-" } else { "" }, grouped)
}

/// Keep only ASCII; map common punctuation, drop the rest. Built-in
/// Helvetica (WinAnsi) cannot render arbitrary Unicode.
fn clean_text(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '—' | '–' => '-',
            '’' | '‘' => '\'',
            '“' | '”' => '"',
            '…' => '.',
            c if (c as u32) < 128 => c,
            'é' | 'è' | 'ê' => 'e',
            'á' | 'à' => 'a',
            'ó' | 'ò' => 'o',
            'í' | 'ì' => 'i',
            'ú' | 'ù' => 'u',
            'ñ' => 'n',
            'ç' => 'c',
            _ => ' ',
        })
        .collect()
}

fn trunc(s: &str, max_chars: usize) -> String {
    let c = clean_text(s);
    if c.chars().count() <= max_chars {
        c
    } else {
        let mut t: String = c.chars().take(max_chars.saturating_sub(1)).collect();
        t.push('.');
        t
    }
}

fn date_str(epoch: i64) -> String {
    DateTime::<Utc>::from_timestamp(epoch, 0)
        .map(|d| d.format("%d-%m-%Y").to_string())
        .unwrap_or_default()
}

/// Rough text width estimate for Helvetica: ~0.5 * font size per char.
fn text_width_mm(text: &str, size: f32) -> f32 {
    text.chars().count() as f32 * size * 0.5 * 0.3528
}

struct Pdf {
    doc: PdfDocumentReference,
    page: PdfPageIndex,
    layer: PdfLayerIndex,
    y: f32,
    page_no: usize,
    font: IndirectFontRef,
    bold: IndirectFontRef,
    spj_id: i64,
    spj_versi: i64,
}

impl Pdf {
    fn new(spj_id: i64, spj_versi: i64) -> Result<Self, String> {
        let (doc, page, layer) = PdfDocument::new(
            "Surat Pertanggungjawaban (SPJ)",
            Mm(PAGE_W),
            Mm(PAGE_H),
            "Layer 1",
        );
        let font = doc
            .add_builtin_font(BuiltinFont::Helvetica)
            .map_err(|e| e.to_string())?;
        let bold = doc
            .add_builtin_font(BuiltinFont::HelveticaBold)
            .map_err(|e| e.to_string())?;
        Ok(Self {
            doc,
            page,
            layer,
            y: TOP,
            page_no: 1,
            font,
            bold,
            spj_id,
            spj_versi,
        })
    }

    fn layer(&self) -> PdfLayerReference {
        self.doc.get_page(self.page).get_layer(self.layer)
    }

    fn footer(&self) {
        let text = format!(
            "SPJ #{} - v{} - RisTI Definitive Edition",
            self.spj_id, self.spj_versi
        );
        self.layer().use_text(
            text,
            8.0,
            Mm(MARGIN),
            Mm(11.0),
            &self.font,
        );
        let page = format!("Halaman {}", self.page_no);
        let w = text_width_mm(&page, 8.0);
        self.layer().use_text(
            page,
            8.0,
            Mm(RIGHT - w),
            Mm(11.0),
            &self.font,
        );
    }

    fn new_page(&mut self) {
        self.footer();
        let (page, layer) = self.doc.add_page(Mm(PAGE_W), Mm(PAGE_H), "Layer 1");
        self.page = page;
        self.layer = layer;
        self.y = TOP;
        self.page_no += 1;
    }

    /// Make room for `needed` mm of content; start a new page if needed.
    fn ensure(&mut self, needed: f32) {
        if self.y - needed < BOTTOM {
            self.new_page();
        }
    }

    fn text(&mut self, s: &str, size: f32, bold: bool) {
        let lh = size * 0.5;
        self.ensure(lh + 1.0);
        let font = if bold { self.bold.clone() } else { self.font.clone() };
        self.layer()
            .use_text(clean_text(s), size, Mm(MARGIN), Mm(self.y), &font);
        self.y -= lh;
    }

    fn text_at(&mut self, s: &str, size: f32, bold: bool, x: f32) {
        let font = if bold { self.bold.clone() } else { self.font.clone() };
        self.layer()
            .use_text(clean_text(s), size, Mm(x), Mm(self.y), &font);
    }

    fn text_right(&mut self, s: &str, size: f32, bold: bool, right_x: f32) {
        let w = text_width_mm(s, size);
        self.text_at(s, size, bold, right_x - w);
    }

    fn gap(&mut self, mm: f32) {
        self.y -= mm;
        if self.y < BOTTOM {
            self.new_page();
        }
    }

    fn hline(&mut self) {
        self.ensure(4.0);
        self.layer().add_line(Line {
            points: vec![
                (Point::new(Mm(MARGIN), Mm(self.y)), false),
                (Point::new(Mm(RIGHT), Mm(self.y)), false),
            ],
            is_closed: false,
        });
        self.y -= 4.0;
    }

    fn heading(&mut self, s: &str) {
        self.gap(3.0);
        self.text(s, 12.0, true);
        self.y -= 1.0;
    }

    /// One table row. Cells are (x, width_mm, text, right_aligned).
    fn row(&mut self, cells: &[(f32, f32, String, bool)], size: f32) {
        let lh = size * 0.55;
        self.ensure(lh + 1.0);
        for (x, width, text, right) in cells {
            let max_chars = ((*width / (size * 0.5 * 0.3528)) as usize).max(1);
            let t = trunc(text, max_chars);
            if *right {
                self.text_right(&t, size, false, x + width);
            } else {
                self.text_at(&t, size, false, *x);
            }
        }
        self.y -= lh;
    }

    fn finish(self) -> Result<Vec<u8>, String> {
        self.footer();
        let mut out = Vec::new();
        self.doc
            .save(&mut std::io::BufWriter::new(&mut out))
            .map_err(|e| e.to_string())?;
        Ok(out)
    }
}

fn str_val(v: &serde_json::Value, key: &str) -> String {
    v.get(key).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

fn i64_val(v: &serde_json::Value, key: &str) -> i64 {
    v.get(key).and_then(|x| x.as_i64()).unwrap_or(0)
}

fn f64_val(v: &serde_json::Value, key: &str) -> f64 {
    v.get(key).and_then(|x| x.as_f64()).unwrap_or(0.0)
}

/// Render the SPJ snapshot (same data as the JSON `ringkasan`) as a PDF.
pub fn render_spj_pdf(spj: &SpjOut) -> Result<Vec<u8>, String> {
    let r = &spj.ringkasan;
    let mut pdf = Pdf::new(spj.id, spj.versi)?;

    pdf.text("SURAT PERTANGGUNGJAWABAN (SPJ)", 16.0, true);
    pdf.gap(1.0);
    pdf.hline();
    pdf.text(
        &format!("Program Kerja: {}", str_val(r, "proker_nama")),
        11.0,
        true,
    );
    pdf.text(&format!("Periode: {}", spj.periode), 10.0, false);
    pdf.text(
        &format!(
            "Status: {}    Versi: {}    Dibuat: {}",
            spj.status,
            spj.versi,
            date_str(spj.created_at)
        ),
        10.0,
        false,
    );
    pdf.text(
        &format!("Total masuk: {}", rupiah(i64_val(r, "total_masuk"))),
        10.0,
        false,
    );
    pdf.text(
        &format!("Total keluar: {}", rupiah(i64_val(r, "total_keluar"))),
        10.0,
        false,
    );
    pdf.text(
        &format!("Saldo proker: {}", rupiah(i64_val(r, "saldo_proker"))),
        10.0,
        true,
    );

    // --- RAB ---
    pdf.heading("1. RAB (Rencana Anggaran Biaya)");
    if let Some(rab) = r.get("rab").filter(|v| !v.is_null()) {
        pdf.text(&format!("Judul: {}", str_val(rab, "judul")), 10.0, false);
        pdf.text(
            &format!(
                "Status RAB: {}    Total anggaran: {}    Total realisasi: {}",
                str_val(rab, "status"),
                rupiah(i64_val(rab, "total_anggaran")),
                rupiah(i64_val(rab, "total_realisasi"))
            ),
            10.0,
            false,
        );
        pdf.gap(2.0);
        let x = [MARGIN, 70.0, 82.0, 98.0, 122.0, 146.0, 170.0];
        let w = [52.0, 12.0, 16.0, 24.0, 24.0, 24.0, 22.0];
        let head = ["Uraian", "Vol", "Satuan", "Harga", "Jumlah", "Realisasi", "Sisa"];
        let header: Vec<(f32, f32, String, bool)> = head
            .iter()
            .enumerate()
            .map(|(i, h)| (x[i], w[i], h.to_string(), i >= 3))
            .collect();
        pdf.row(&header, 9.0);
        pdf.hline();
        if let Some(items) = rab.get("items").and_then(|v| v.as_array()) {
            for it in items {
                let cells: Vec<(f32, f32, String, bool)> = vec![
                    (x[0], w[0], str_val(it, "uraian"), false),
                    (
                        x[1],
                        w[1],
                        format!("{}", f64_val(it, "volume")),
                        true,
                    ),
                    (x[2], w[2], str_val(it, "satuan"), false),
                    (x[3], w[3], rupiah(i64_val(it, "harga_satuan")), true),
                    (x[4], w[4], rupiah(i64_val(it, "jumlah")), true),
                    (x[5], w[5], rupiah(i64_val(it, "realisasi")), true),
                    (x[6], w[6], rupiah(i64_val(it, "sisa")), true),
                ];
                pdf.row(&cells, 9.0);
            }
        }
    } else {
        pdf.text("Tidak ada RAB untuk proker ini.", 10.0, false);
    }

    // --- Transaksi kas ---
    pdf.heading("2. Transaksi Kas");
    let x = [MARGIN, 44.0, 62.0, 90.0, 118.0, 172.0];
    let w = [26.0, 18.0, 28.0, 28.0, 54.0, 20.0];
    let head = ["Tanggal", "Jenis", "Jumlah", "Kategori", "Keterangan", "Bukti"];
    let header: Vec<(f32, f32, String, bool)> = head
        .iter()
        .enumerate()
        .map(|(i, h)| (x[i], w[i], h.to_string(), i == 2))
        .collect();
    pdf.row(&header, 9.0);
    pdf.hline();
    if let Some(list) = r.get("transaksi").and_then(|v| v.as_array()) {
        if list.is_empty() {
            pdf.text("Tidak ada transaksi.", 10.0, false);
        }
        for t in list {
            let bukti = t
                .get("bukti_file_id")
                .and_then(|v| v.as_i64())
                .map(|id| format!("file #{id}"))
                .unwrap_or_else(|| "-".to_string());
            let cells: Vec<(f32, f32, String, bool)> = vec![
                (x[0], w[0], str_val(t, "tanggal"), false),
                (x[1], w[1], str_val(t, "jenis"), false),
                (x[2], w[2], rupiah(i64_val(t, "jumlah")), true),
                (x[3], w[3], str_val(t, "kategori"), false),
                (x[4], w[4], str_val(t, "keterangan"), false),
                (x[5], w[5], bukti, false),
            ];
            pdf.row(&cells, 9.0);
        }
    }

    // --- Absensi ---
    pdf.heading("3. Kehadiran Kegiatan");
    if let Some(list) = r.get("absensi_per_kegiatan").and_then(|v| v.as_array()) {
        if list.is_empty() {
            pdf.text("Tidak ada kegiatan tercatat.", 10.0, false);
        }
        for a in list {
            pdf.text(
                &format!(
                    "{} - {} peserta, {} hadir",
                    str_val(a, "nama"),
                    i64_val(a, "total_peserta"),
                    i64_val(a, "hadir")
                ),
                10.0,
                false,
            );
        }
    }

    // --- Signature block ---
    pdf.heading("4. Persetujuan");
    pdf.text(
        &format!("Dibuat pada {}.", date_str(spj.created_at)),
        10.0,
        false,
    );
    pdf.gap(4.0);
    let sig_y = pdf.y;
    pdf.text_at("Disusun oleh,", 10.0, false, MARGIN);
    pdf.text_at("Diketahui,", 10.0, false, 112.0);
    pdf.y = sig_y - 22.0;
    pdf.ensure(12.0);
    pdf.text_at("Bendahara", 10.0, true, MARGIN);
    pdf.text_at("Ketua", 10.0, true, 112.0);
    pdf.y -= 1.0;
    pdf.text_at("(................................)", 10.0, false, MARGIN);
    pdf.text_at("(................................)", 10.0, false, 112.0);
    pdf.y -= 1.0;
    pdf.text_at("Nama terang", 9.0, false, MARGIN);
    pdf.text_at("Nama terang", 9.0, false, 112.0);

    pdf.finish()
}
