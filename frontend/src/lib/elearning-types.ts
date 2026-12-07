export type LabType = "network" | "cinema" | "programming" | "design";
export type VideoPlatform = "instagram" | "tiktok";
export type ModeAktivitas = "form_only" | "lab_and_form";
export type GateStatus = "locked" | "unlocked" | "rejected";
export type ProofStatus = "pending" | "approved" | "rejected";
export type SubmissionStatus = "dikirim" | "lulus" | "revisi";

export interface ElearningUser {
  id: number;
  name: string;
  email: string;
  role: string;
  active: boolean;
}

export interface ElearningSession {
  token: string;
  expires_at: number;
  user: ElearningUser;
}

export interface KelasItem {
  id: number;
  slug: string;
  nama: string;
  deskripsi: string;
  lab_type: LabType;
  aktif: boolean;
  materi_count: number;
  default_template?: Record<string, unknown>;
}

export interface FormQuestion {
  id: string;
  type: "text" | "number" | "choice" | "essay";
  question: string;
  options?: string[];
  answer?: string | number;
  tolerance?: number;
}

export interface NetworkNode {
  id: string;
  type: "router" | "switch" | "pc" | "server" | "ap";
  label: string;
  x: number;
  y: number;
  ip: string;
  mask: string;
  gateway: string;
  vlan?: number;
}

export interface NetworkLink {
  from: string;
  to: string;
  cable: "straight" | "crossover" | "fiber" | "serial";
}

export interface NetworkTemplateConfig {
  allowed_devices?: NetworkNode["type"][];
  allowed_cables?: NetworkLink["cable"][];
  initial_nodes?: NetworkNode[];
  initial_links?: NetworkLink[];
  objectives?: { id: string; label: string }[];
  expected_config?: Record<string, unknown>;
}

export interface CameraSettings {
  iso: number;
  shutter: string;
  aperture: number;
  kelvin: number;
  focal_mm: number;
  grid: "none" | "thirds" | "golden" | "cross";
}

export interface CinemaClip {
  id: string;
  track: "video" | "text" | "audio";
  label: string;
  start: number;
  duration: number;
  transition: "none" | "cut" | "fade" | "dissolve" | "slide";
  text: string;
}

export interface CinemaTemplateConfig {
  enabled_modes?: ("virtual_camera" | "timeline_editor")[];
  camera_defaults?: Partial<CameraSettings>;
  camera_options?: {
    iso_values?: number[];
    shutter_values?: string[];
    aperture_values?: number[];
    kelvin_min?: number;
    kelvin_max?: number;
    focal_values?: number[];
  };
  camera_challenge?: string;
  camera_target?: Record<string, unknown>;
  timeline_challenge?: string;
  starter_clips?: CinemaClip[];
  timeline_target?: Record<string, unknown>;
}

export interface ProgrammingTemplateConfig {
  enabled_tracks?: ("html" | "css" | "js")[];
  include_bootstrap_css?: boolean;
  require_bootstrap?: boolean;
  challenge?: string;
  starter_files?: {
    html?: string;
    css?: string;
    js?: string;
  };
  code_checks?: Record<string, unknown>[];
}

export interface WireframeBlock {
  id: string;
  type: "header" | "hero" | "grid" | "sidebar" | "form" | "cta" | "footer";
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface DesignTemplateConfig {
  tool_policy?: "figma" | "canva" | "choice";
  figma_template_url?: string;
  canva_template_url?: string;
  brief?: {
    canvas_size?: string;
    palette?: string[];
    typography?: string;
    deliverables?: string[];
  };
  rubric?: string[];
  wireframe_template?: {
    canvas_width?: number;
    canvas_height?: number;
    blocks?: WireframeBlock[];
  };
}

export interface ProgressRecord {
  id: number;
  user_id: number;
  materi_id: number;
  social_username: string;
  like_proof_file_id: number | null;
  gate_status: GateStatus;
  proof_status: ProofStatus;
  audit_note: string;
  absen_at: number | null;
  updated_at: number;
}

export interface AutoCheckItem {
  id?: string;
  key?: string;
  question?: string;
  label?: string;
  type?: string;
  manual: boolean;
  passed: boolean;
  detail: string;
}

export interface AutoCheckReport {
  form_checks: AutoCheckItem[];
  lab_checks: AutoCheckItem[];
  auto_passed_count: number;
  auto_total_count: number;
  manual_items_count: number;
  manual_review_required: boolean;
}

export interface SubmissionRecord {
  id: number;
  user_id: number;
  materi_id: number;
  form_answers: Record<string, string | number>;
  lab_payload: Record<string, unknown>;
  selected_tool: string;
  design_url: string;
  lampiran_file_id: number | null;
  auto_check: AutoCheckReport;
  auto_score: number | null;
  final_score: number | null;
  status: SubmissionStatus;
  feedback: string;
  submitted_at: number;
  updated_at: number;
}

export interface SertifikatRecord {
  id: number;
  kode: string;
  user_id: number;
  kelas_id: number;
  nama_peserta: string;
  nama_kelas: string;
  file_id: number;
  catatan: string;
  issued_at: number;
}

export interface LearnerMePayload {
  user_id: number;
  name: string;
  role: string;
  enrolled_at: number | null;
  kelas: KelasItem | null;
  total_materi: number;
  unlocked_count: number;
  submitted_count: number;
  lulus_count: number;
  sertifikat: SertifikatRecord | null;
}

export interface LearnerMateriSummary {
  id: number;
  kelas_id: number;
  kelas_nama?: string;
  urutan: number;
  judul: string;
  ringkasan: string;
  platform: VideoPlatform;
  video_url: string;
  mode_aktivitas: ModeAktivitas;
  wajib: boolean;
  gate_status: GateStatus;
  proof_status: ProofStatus;
  audit_note: string;
  absen_at: number | null;
  submission_status: SubmissionStatus | null;
  auto_score: number | null;
  final_score: number | null;
  feedback: string;
}

export interface LearnerMateriDetail {
  id: number;
  kelas: KelasItem;
  urutan: number;
  judul: string;
  ringkasan: string;
  platform: VideoPlatform;
  video_url: string;
  mode_aktivitas: ModeAktivitas;
  wajib: boolean;
  template_config: Record<string, unknown>;
  form_schema: FormQuestion[];
  progress: ProgressRecord | null;
  submission: SubmissionRecord | null;
}

export interface AdminTemplateItem {
  id: number;
  kelas_id: number;
  nama: string;
  lab_type: LabType;
  config: Record<string, unknown>;
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface AdminMateriItem {
  id: number;
  kelas_id: number;
  kelas_nama: string;
  lab_type: LabType;
  urutan: number;
  judul: string;
  ringkasan: string;
  platform: VideoPlatform;
  video_url: string;
  mode_aktivitas: ModeAktivitas;
  template_id: number | null;
  template_override: Record<string, unknown> | null;
  resolved_template: Record<string, unknown>;
  form_schema: FormQuestion[];
  wajib: boolean;
  published: boolean;
  dibuat_oleh: number;
  created_at: number;
  updated_at: number;
}

export interface AdminProofItem {
  progress_id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  materi_id: number;
  materi_judul: string;
  platform: VideoPlatform;
  kelas_id: number;
  kelas_nama: string;
  social_username: string;
  like_proof_file_id: number | null;
  gate_status: GateStatus;
  proof_status: ProofStatus;
  audit_note: string;
  absen_at: number | null;
  updated_at: number;
}

export interface AdminSubmissionItem {
  id: number;
  user_id: number;
  user_name: string;
  user_email: string;
  materi_id: number;
  materi_judul: string;
  kelas_id: number;
  kelas_nama: string;
  lab_type: LabType;
  form_answers: Record<string, unknown>;
  lab_payload: Record<string, unknown>;
  selected_tool: string;
  design_url: string;
  lampiran_file_id: number | null;
  auto_check: AutoCheckReport;
  auto_score: number | null;
  final_score: number | null;
  status: SubmissionStatus;
  feedback: string;
  submitted_at: number;
  updated_at: number;
}

export interface AdminEnrollmentItem {
  user_id: number;
  user_name: string;
  user_email: string;
  user_role: string;
  kelas_id: number;
  kelas_nama: string;
  enrolled_at: number;
  lulus_count: number;
}
