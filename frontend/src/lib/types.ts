export interface AlertItem {
  id: string;
  severity: string;
  message: string;
  cta_label: string;
  cta_href: string;
}

export interface NavLink {
  label: string;
  href: string;
  external: boolean;
}

export interface NavGroup {
  title: string;
  href: string | null;
  items: NavLink[];
}

export interface HeroData {
  wordmark: string;
  edition: string;
  headline: string;
  subtitle: string;
  primary_cta_label: string;
  primary_cta_href: string;
  secondary_cta_label: string;
  secondary_cta_href: string;
  art_key: string;
  ambient_label: string;
}

export interface AnnouncementCard {
  id: string;
  badge: string;
  title: string;
  summary: string;
  cta_label: string;
  cta_href: string;
  accent: string;
  art_key: string;
}

export interface CtaAction {
  label: string;
  href: string;
}

export interface CtaSpotlight {
  heading: string;
  lead: string;
  explore_label: string;
  actions: CtaAction[];
  rank_number: string;
  rank_title: string;
  rank_context: string;
  rank_source: string;
  rank_link_label: string;
  rank_link_href: string;
}

export interface CampusFeature {
  eyebrow: string;
  heading: string;
  body: string;
  cta_label: string;
  cta_href: string;
  art_key: string;
  image_alt: string;
}

export interface CarouselCard {
  id: string;
  eyebrow: string;
  title: string;
  summary: string;
  href: string;
  art_key: string;
  accent: string;
}

export interface CarouselSection {
  id: string;
  eyebrow: string;
  heading: string;
  description: string;
  cta_label: string | null;
  cta_href: string | null;
  cards: CarouselCard[];
}

export interface VideoTestimonial {
  id: string;
  name: string;
  discipline: string;
  quote: string;
  full_story: string;
  duration: string;
  art_key: string;
  accent: string;
}

export interface MagazineTab {
  id: string;
  tab_title: string;
  category: string;
  headline: string;
  author: string;
  excerpt: string;
  href: string;
  art_key: string;
  accent: string;
}

export interface MagazineIssue {
  id: string;
  issue_label: string;
  title: string;
  summary: string;
  href: string;
  art_key: string;
}

export interface MagazineExplorer {
  heading: string;
  intro: string;
  issue_slug: string;
  cover_art_key: string;
  cover_caption: string;
  tabs: MagazineTab[];
  back_issues: MagazineIssue[];
}

export interface EventItem {
  slug: string;
  title: string;
  category: string;
  date_label: string;
  time_label: string;
  location: string;
  summary: string;
  description: string;
  rsvp_note: string;
  art_key: string;
  accent: string;
}

export interface NewsItem {
  slug: string;
  title: string;
  category: string;
  published_at: string;
  author: string;
  read_time: string;
  summary: string;
  body: string[];
  art_key: string;
  accent: string;
}

export interface ProgramItem {
  slug: string;
  code: string;
  title: string;
  level: string;
  degree: string;
  department: string;
  duration: string;
  format: string;
  summary: string;
  highlights: string[];
  accent: string;
}

export interface CreditItem {
  section: string;
  title: string;
  attribution: string;
}

export interface ShellPayload {
  alerts: AlertItem[];
  utility_links: NavLink[];
  utility_menus: NavGroup[];
  primary_nav: NavGroup[];
  footer_columns: NavGroup[];
  image_credits: CreditItem[];
}

export interface HomepagePayload extends ShellPayload {
  hero: HeroData;
  announcements: AnnouncementCard[];
  cta_spotlight: CtaSpotlight;
  campus_feature: CampusFeature;
  heritage_carousel: CarouselSection;
  video_testimonials: VideoTestimonial[];
  careers_carousel: CarouselSection;
  magazine_explorer: MagazineExplorer;
  featured_events: EventItem[];
  latest_news: NewsItem[];
}

export interface SearchResults {
  query: string;
  programs: ProgramItem[];
  news: NewsItem[];
  events: EventItem[];
  magazine_stories: MagazineTab[];
}

export interface InquiryInput {
  name: string;
  email: string;
  level: "undergraduate" | "graduate" | "continuing";
  program?: string;
  message?: string;
}

export interface InquiryRecord {
  id: number;
  name: string;
  email: string;
  level: string;
  program: string;
  message: string;
  created_at_epoch_s: number;
}

// ---------------------------------------------------------------------------
// Phase 2: Organisasi, Open Recruitment, Portal Mandiri & Unified Admin
// ---------------------------------------------------------------------------

export interface AuthUserAccount {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
  created_at?: number;
}

export interface AuthSession {
  token: string;
  expires_at: number;
  user: AuthUserAccount;
}

export interface FileRecord {
  id: number;
  original_name: string;
  stored_name: string;
  size_bytes: number;
  mime: string;
  visibility: string;
  entity_type: string;
  entity_id: number;
  uploaded_by: number;
  created_at: number;
}

export interface ProfilOrganisasi {
  nama_organisasi: string;
  akronim: string;
  logo_file_id: number | null;
  logo_url: string | null;
  visi: string;
  misi: string[];
  sejarah: string;
  visi_kepengurusan: string;
  misi_kepengurusan: string[];
  periode_sekarang: string;
  periode_kepengurusan: string;
  pendaftaran_dibuka: string;
  pendaftaran_ditutup: string;
  pendaftaran_buka: boolean;
  updated_at: number;
}

export interface ProfilOrganisasiPatch {
  nama_organisasi?: string;
  akronim?: string;
  logo_file_id?: number | null;
  visi?: string;
  misi?: string[];
  sejarah?: string;
  visi_kepengurusan?: string;
  misi_kepengurusan?: string[];
  periode_sekarang?: string;
  periode_kepengurusan?: string;
  pendaftaran_dibuka?: string;
  pendaftaran_ditutup?: string;
}

export interface JabatanItem {
  id: number;
  nama_jabatan: string;
  urutan: number;
  created_at: number;
  updated_at: number;
}

export interface DivisiItem {
  id: number;
  nama_divisi: string;
  slug: string;
  kategori: "bidang" | "divisi" | string;
  deskripsi: string;
  logo_file_id: number | null;
  logo_url: string | null;
  pengurus_count: number;
  created_at: number;
  updated_at: number;
}

export interface PengurusPublicItem {
  id: number;
  nama_lengkap: string;
  nim: string;
  angkatan_akademik: number;
  angkatan_risti: number;
  jurusan: string;
  fakultas: string;
  jabatan_id: number;
  nama_jabatan: string;
  divisi_id: number | null;
  nama_divisi: string | null;
  divisi_slug: string | null;
  foto_file_id: number | null;
  foto_url: string | null;
}

export interface DivisiDetail extends DivisiItem {
  pengurus: PengurusPublicItem[];
}

export interface DivisiStrukturItem {
  id: number;
  nama_divisi: string;
  slug: string;
  kategori: "bidang" | "divisi" | string;
  deskripsi: string;
  logo_file_id: number | null;
  logo_url: string | null;
  pengurus: PengurusPublicItem[];
}

export interface StrukturOrganisasi {
  filter: string;
  bph: PengurusPublicItem[];
  bidangs: DivisiStrukturItem[];
  divisis: DivisiStrukturItem[];
}

export interface PengurusAdminItem extends PengurusPublicItem {
  user_id: number | null;
  email: string | null;
  role: string | null;
  created_at: number;
  updated_at: number;
}

export interface CreatePengurusInput {
  user_id?: number | null;
  email?: string;
  password?: string;
  role?: string;
  nama_lengkap: string;
  nim: string;
  angkatan_akademik: number;
  angkatan_risti: number;
  jurusan: string;
  fakultas: string;
  jabatan_id: number;
  divisi_id?: number | null;
  foto_file_id?: number | null;
}

export interface PatchPengurusInput {
  nama_lengkap?: string;
  nim?: string;
  angkatan_akademik?: number;
  angkatan_risti?: number;
  jurusan?: string;
  fakultas?: string;
  jabatan_id?: number;
  divisi_id?: number | null;
  foto_file_id?: number | null;
  role?: string;
}

export interface PatchPengurusMeInput {
  nama_lengkap?: string;
  nim?: string;
  angkatan_akademik?: number;
  angkatan_risti?: number;
  jurusan?: string;
  fakultas?: string;
  foto_file_id?: number | null;
}

export interface ArtikelSummary {
  id: number;
  judul: string;
  slug: string;
  ringkasan: string;
  tanggal_pelaksanaan: string;
  thumbnail_file_id: number | null;
  thumbnail_url: string | null;
  author_id: number | null;
  author_name: string | null;
  published: boolean;
  created_at: number;
  updated_at: number;
}

export interface ArtikelDetail {
  id: number;
  judul: string;
  slug: string;
  konten: string;
  tanggal_pelaksanaan: string;
  thumbnail_file_id: number | null;
  thumbnail_url: string | null;
  author_id: number | null;
  author_name: string | null;
  published: boolean;
  created_at: number;
  updated_at: number;
}

export interface ArtikelInput {
  judul?: string;
  konten?: string;
  tanggal_pelaksanaan?: string;
  thumbnail_file_id?: number | null;
  published?: boolean;
}

export interface RingkasanOrganisasi {
  total_pengurus: number;
  total_artikel: number;
  pendaftar_diproses: number;
  pendaftar_diterima: number;
  pendaftar_ditolak: number;
  total_pendaftar: number;
  pendaftaran_buka: boolean;
  anggota_per_divisi: {
    id: number;
    nama_divisi: string;
    slug: string;
    kategori: string;
    pengurus_count: number;
  }[];
}

export type PendaftarStatus = "diproses" | "diterima" | "ditolak";

export interface PendaftaranStatus {
  pendaftaran_buka: boolean;
  pendaftaran_dibuka: string;
  pendaftaran_ditutup: string;
  nama_organisasi: string;
  akronim: string;
}

export interface PendaftarItem {
  id: number;
  user_id: number;
  nama_lengkap: string;
  nim: string;
  jurusan: string;
  email: string;
  no_hp: string;
  alasan_bergabung: string;
  foto_file_id: number | null;
  cv_file_id: number | null;
  status: PendaftarStatus;
  kelengkapan_persen: number;
  belum_lengkap: string[];
  created_at: number;
  updated_at: number;
}

export interface PendaftarDashboard {
  pendaftar: PendaftarItem;
  kelengkapan_persen: number;
  belum_lengkap: string[];
}

export interface RegisterPendaftarInput {
  nama_lengkap: string;
  email: string;
  password: string;
  password_confirmation: string;
  nim: string;
  jurusan: string;
  no_hp: string;
  alasan_bergabung: string;
}

export interface RegisterPendaftarResult extends AuthSession {
  pendaftar: PendaftarItem;
}

export interface ProkerItem {
  id: number;
  nama: string;
  deskripsi: string;
  penanggung_jawab: string;
  periode: string;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface KegiatanItem {
  id: number;
  proker_id: number | null;
  nama: string;
  tanggal: string;
  jam_mulai: string;
  jam_selesai: string;
  lokasi: string;
  penanggung_jawab: string;
  deskripsi: string;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface KasItem {
  id: number;
  tanggal: string;
  jenis: "masuk" | "keluar" | string;
  jumlah: number;
  kategori: string;
  proker_id: number | null;
  rab_item_id: number | null;
  keterangan: string;
  bukti_file_id: number | null;
  status: string;
  batal_alasan: string;
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface SaldoKas {
  total_masuk: number;
  total_keluar: number;
  saldo: number;
}

export interface AdminDashboardSummary {
  saldo_kas: number | null;
  total_masuk_aktif: number | null;
  total_keluar_aktif: number | null;
  proker_aktif: number;
  kegiatan_mendatang: KegiatanItem[];
  transaksi_terbaru: KasItem[];
  peringatan_anggaran: {
    rab_id: number;
    rab_item_id: number;
    proker_id: number;
    uraian: string;
    anggaran: number;
    realisasi: number;
    selisih: number;
  }[];
  ofa: {
    total_masuk: number;
    total_dibagikan: number;
    sisa: number;
  } | null;
}

export interface SuratMasukItem {
  id: number;
  nomor: string;
  tanggal_terima: string;
  tanggal_surat: string;
  pengirim: string;
  perihal: string;
  klasifikasi: string;
  isi: string;
  file_id: number | null;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface DisposisiItem {
  id: number;
  surat_masuk_id: number;
  tujuan: string;
  instruksi: string;
  batas_waktu: string;
  status: string;
  dibuat_oleh: number;
  created_at: number;
}

export interface SuratKeluarItem {
  id: number;
  nomor: string;
  tanggal: string;
  tujuan: string;
  perihal: string;
  isi: string;
  penandatangan: string;
  template_id: number | null;
  file_id: number | null;
  status: string;
  created_at: number;
  updated_at: number;
}

export interface TemplateSuratItem {
  id: number;
  nama: string;
  jenis: string;
  isi: string;
  variabel: string[];
  versi: number;
  created_at: number;
  updated_at: number;
}

export interface AbsenItem {
  id: number;
  kegiatan_id: number;
  nama: string;
  status: "hadir" | "izin" | "sakit" | "alpa" | string;
  waktu: string;
  dicatat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface RekapAbsen {
  kegiatan_id: number;
  total: number;
  hadir: number;
  izin: number;
  sakit: number;
  alpa: number;
}

export interface AbsenLink {
  id: number;
  kegiatan_id: number;
  kegiatan_nama: string;
  token: string;
  absen_url: string;
  qr_svg: string;
  dibuka_pada_epoch: number;
  berlaku_sampai_epoch: number;
  dibuat_oleh: number;
  created_at: number;
}

export interface PublicAbsenInfo {
  token: string;
  kegiatan_id: number;
  kegiatan_nama: string;
  tanggal: string;
  jam_mulai: string;
  jam_selesai: string;
  terbuka: boolean;
  dibuka_pada_epoch: number;
  berlaku_sampai_epoch: number;
  sekarang_epoch: number;
}

export interface InventarisItem {
  id: number;
  kode: string;
  nama: string;
  kategori: string;
  jumlah: number;
  dipinjam: number;
  tersedia: number;
  kondisi: string;
  lokasi: string;
  tanggal_perolehan: string;
  sumber_dana: string;
  created_at: number;
  updated_at: number;
}

export interface InventarisRiwayatItem {
  id: number;
  inventaris_id: number;
  jenis: string;
  jumlah: number;
  keterangan: string;
  dibuat_oleh: number;
  created_at: number;
}

export interface PedomanItem {
  id: number;
  judul: string;
  kategori: string;
  versi: number;
  file_id: number | null;
  berlaku: boolean;
  status: string;
  tanggal_berlaku: string;
  created_at: number;
  updated_at: number;
}

export interface RabItemRecord {
  id: number;
  rab_id: number;
  uraian: string;
  volume: number;
  satuan: string;
  harga_satuan: number;
  jumlah: number;
  realisasi: number;
  sisa: number;
}

export interface RabRecord {
  id: number;
  proker_id: number;
  judul: string;
  status: string;
  catatan: string;
  total_anggaran: number;
  total_realisasi: number;
  dibuat_oleh: number;
  disetujui_oleh: number | null;
  items: RabItemRecord[];
  created_at: number;
  updated_at: number;
}

export interface ArsipItem {
  id: number;
  judul: string;
  kategori: string;
  proker_id: number | null;
  file_id: number | null;
  diunggah_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface OfaMasukItem {
  id: number;
  tanggal: string;
  sumber: string;
  jumlah: number;
  keterangan: string;
  dibuat_oleh: number;
  created_at: number;
}

export interface OfaBagiItem {
  id: number;
  tanggal: string;
  penerima: string;
  proker_id: number | null;
  mode: "nominal" | "persen" | string;
  persen: number | null;
  jumlah: number | null;
  status: string;
  keterangan: string;
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface OfaRekap {
  total_masuk: number;
  total_dibagikan: number;
  total_rencana: number;
  sisa: number;
  per_penerima: { penerima: string; total: number }[];
}

export interface OfaAturanItem {
  id?: number;
  penerima: string;
  proker_id: number | null;
  mode: "nominal" | "persen" | string;
  persen: number | null;
  jumlah: number | null;
}

export interface OfaAturan {
  id: number;
  nama: string;
  keterangan: string;
  items: OfaAturanItem[];
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface SpjItem {
  id: number;
  proker_id: number;
  periode: string;
  status: string;
  versi: number;
  ringkasan: Record<string, unknown>;
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface LaporanProker {
  proker_id: number;
  proker_nama: string;
  rab: RabRecord | null;
  total_masuk: number;
  total_keluar: number;
  saldo: number;
  transaksi: KasItem[];
  spj: SpjItem[];
}

export interface LaporanBendahara {
  dari: string;
  sampai: string;
  saldo_awal: number;
  total_masuk: number;
  total_keluar: number;
  saldo_akhir: number;
  per_proker: {
    proker_id: number | null;
    proker_nama: string;
    total_masuk: number;
    total_keluar: number;
  }[];
  per_kategori: {
    kategori: string;
    total_masuk: number;
    total_keluar: number;
  }[];
  spj: SpjItem[];
}
