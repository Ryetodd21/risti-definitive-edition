"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
import {
  faAnglesLeft,
  faAnglesRight,
  faArrowLeft,
  faArrowUp,
  faBars,
  faBoxesStacked,
  faBriefcase,
  faBuildingColumns,
  faChevronRight,
  faClipboardCheck,
  faEnvelope,
  faEnvelopeOpenText,
  faEye,
  faEyeSlash,
  faGaugeHigh,
  faGraduationCap,
  faHouse,
  faKey,
  faLock,
  faRightFromBracket,
  faRightToBracket,
  faSackDollar,
  faShieldHalved,
  faSpinner,
  faUserShield,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import {
  changeAdminPassword,
  getAdminMe,
  loadAdminSession,
  loginAccount,
  logoutAccount,
  saveAdminSession,
} from "@/lib/api";
import type { AuthSession } from "@/lib/types";
import {
  AdminShellSkeleton,
  BTN_MAROON,
  BTN_SECONDARY,
  CARD_CLASS,
  ConfirmDialog,
  FaIcon,
  FeedbackBanner,
  type FeedbackMessage,
  INPUT_CLASS,
  LABEL_CLASS,
  ModalDialog,
  clearAdminCache,
  extractErrorMessage,
} from "@/components/admin/AdminUI";
import { SekumOverviewTab, type SekumTabKey } from "@/components/admin/SekumOverviewTab";
import { SekumProkerKegiatanTab } from "@/components/admin/SekumProkerKegiatanTab";
import {
  type PersuratanSubTab,
  SekumPersuratanTab,
} from "@/components/admin/SekumPersuratanTab";
import { SekumAbsensiTab } from "@/components/admin/SekumAbsensiTab";
import { SekumInventarisPedomanTab } from "@/components/admin/SekumInventarisPedomanTab";

type WorkspaceTab = SekumTabKey | "bendum-placeholder";

interface NavItem {
  key: WorkspaceTab;
  label: string;
  shortDesc: string;
  shortcutLabel: string;
  icon: IconDefinition;
}

const SEKUM_NAV_ITEMS: NavItem[] = [
  {
    key: "ringkasan",
    label: "Ringkasan & Kalender",
    shortDesc: "KPI & jadwal bulanan",
    shortcutLabel: "Alt+1",
    icon: faGaugeHigh,
  },
  {
    key: "proker-kegiatan",
    label: "Proker & Kegiatan",
    shortDesc: "Perencanaan & jadwal",
    shortcutLabel: "Alt+2",
    icon: faBriefcase,
  },
  {
    key: "persuratan",
    label: "Persuratan & Template",
    shortDesc: "Masuk, keluar, disposisi",
    shortcutLabel: "Alt+3",
    icon: faEnvelopeOpenText,
  },
  {
    key: "absensi",
    label: "Absensi & QR",
    shortDesc: "Presensi & rekap CSV",
    shortcutLabel: "Alt+4",
    icon: faClipboardCheck,
  },
  {
    key: "inventaris-pedoman",
    label: "Inventaris & Pedoman",
    shortDesc: "Stok aset & versi SOP",
    shortcutLabel: "Alt+5",
    icon: faBoxesStacked,
  },
];

const ROLE_LABELS: Record<string, string> = {
  admin: "Administrator Utama",
  sekum: "Sekretaris Umum",
  bendum: "Bendahara Umum",
  ketua: "Ketua Umum",
  anggota: "Pengurus Internal",
};

interface SidebarFlyoutMeta {
  id: string;
  category: string;
  label: string;
  shortDesc: string;
  shortcutLabel?: string;
  active?: boolean;
  top: number;
}

const SIDEBAR_COLLAPSED_STORAGE_KEY = "risti_admin_sidebar_collapsed";

// Security policy: auto-lock and revoke active session after 30 minutes idle.
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;

export default function AdminDashboardPage() {
  const [hydrating, setHydrating] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);

  // Login form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<FeedbackMessage | null>(null);

  // Workspace navigation, collapsible desktop sidebar & cursor-tracked menu flyout
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("ringkasan");
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.sessionStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [hoveredFlyout, setHoveredFlyout] = useState<SidebarFlyoutMeta | null>(null);
  const [targetKegiatanId, setTargetKegiatanId] = useState<number | null>(null);
  const [persuratanSubTab, setPersuratanSubTab] = useState<PersuratanSubTab>("masuk");

  // Scroll viewport state (sticky header elevation, progress bar, & back-to-top)
  const [isScrolled, setIsScrolled] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showScrollTop, setShowScrollTop] = useState(false);

  // Logout confirmation & Password Change Modal
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwdBusy, setPwdBusy] = useState(false);
  const [globalFeedback, setGlobalFeedback] = useState<FeedbackMessage | null>(null);

  // Lock body scroll when mobile drawer is open
  useEffect(() => {
    if (!mobileSidebarOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileSidebarOpen]);

  // Smooth rAF scroll listener for sticky header elevation, progress bar & back-to-top button
  useEffect(() => {
    if (!session) return;
    let rafId = 0;
    function updateScrollMetrics() {
      rafId = 0;
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const docHeight =
        document.documentElement.scrollHeight - document.documentElement.clientHeight;
      const pct = docHeight > 24 ? Math.min(100, Math.max(0, Math.round((y / docHeight) * 100))) : 0;
      setIsScrolled(y > 8);
      setShowScrollTop(y > 260);
      setScrollProgress(pct);
    }
    function onScroll() {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateScrollMetrics);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    rafId = window.requestAnimationFrame(updateScrollMetrics);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [session]);

  function toggleDesktopSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      if (!next) setHoveredFlyout(null);
      try {
        window.sessionStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  }

  function selectTabAndScrollTop(nextTab: WorkspaceTab) {
    setActiveTab(nextTab);
    setMobileSidebarOpen(false);
    setHoveredFlyout(null);
    if (typeof window !== "undefined" && window.scrollY > 40) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }
  useEffect(() => {
    let active = true;
    async function verifyStoredSession() {
      await Promise.resolve();
      const stored = loadAdminSession();
      if (!stored) {
        if (active) setHydrating(false);
        return;
      }
      if (stored.expires_at && stored.expires_at * 1000 <= Date.now()) {
        clearAdminCache();
        saveAdminSession(null);
        if (active) setHydrating(false);
        return;
      }
      try {
        const me = await getAdminMe(stored.token);
        if (!active) return;
        const verified: AuthSession = { ...stored, user: me };
        saveAdminSession(verified);
        setSession(verified);
      } catch {
        if (!active) return;
        clearAdminCache();
        saveAdminSession(null);
        setSession(null);
      } finally {
        if (active) setHydrating(false);
      }
    }
    void verifyStoredSession();
    return () => {
      active = false;
    };
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearAdminCache();
    saveAdminSession(null);
    setSession(null);
    setAuthFeedback({
      kind: "warning",
      text: "Sesi login Anda telah berakhir. Silakan masuk kembali.",
    });
  }, []);

  // Security: 30-minute idle auto-logout + HCI Alt+1..5 module accelerators
  useEffect(() => {
    if (!session) return;
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    let lastReset = 0;

    function triggerIdleLock() {
      const tokenToRevoke = session?.token;
      clearAdminCache();
      saveAdminSession(null);
      setSession(null);
      setMobileSidebarOpen(false);
      setAuthFeedback({
        kind: "warning",
        text: "Sesi dikunci otomatis karena tidak ada aktivitas selama 30 menit demi keamanan data.",
      });
      if (tokenToRevoke) {
        void logoutAccount(tokenToRevoke).catch(() => undefined);
      }
    }

    function resetIdleTimer() {
      const now = Date.now();
      if (now - lastReset < 2000 && idleTimer) return;
      lastReset = now;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(triggerIdleLock, IDLE_TIMEOUT_MS);
    }

    function onShortcutKey(e: KeyboardEvent) {
      resetIdleTimer();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleDesktopSidebar();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < SEKUM_NAV_ITEMS.length) {
          e.preventDefault();
          selectTabAndScrollTop(SEKUM_NAV_ITEMS[idx].key);
        }
      }
    }

    resetIdleTimer();
    window.addEventListener("pointerdown", resetIdleTimer, { passive: true });
    window.addEventListener("keydown", onShortcutKey);
    window.addEventListener("touchstart", resetIdleTimer, { passive: true });

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      window.removeEventListener("pointerdown", resetIdleTimer);
      window.removeEventListener("keydown", onShortcutKey);
      window.removeEventListener("touchstart", resetIdleTimer);
    };
  }, [session]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoginBusy(true);
    setAuthFeedback(null);
    try {
      clearAdminCache();
      const auth = await loginAccount(email.trim(), password);
      if (auth.user.role === "pendaftar") {
        await logoutAccount(auth.token).catch(() => undefined);
        setAuthFeedback({
          kind: "error",
          text: "Akun pendaftar tidak memiliki akses ke Dashboard Pengurus Internal.",
        });
        return;
      }
      saveAdminSession(auth);
      setSession(auth);
      setPassword("");
      setActiveTab("ringkasan");
    } catch (err) {
      setAuthFeedback({
        kind: "error",
        text: extractErrorMessage(err, "Email atau kata sandi tidak sesuai."),
      });
    } finally {
      setLoginBusy(false);
    }
  }

  async function executeLogout() {
    const current = session;
    setLogoutConfirmOpen(false);
    clearAdminCache();
    saveAdminSession(null);
    setSession(null);
    setMobileSidebarOpen(false);
    if (current) {
      await logoutAccount(current.token).catch(() => undefined);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!session) return;
    if (newPassword !== confirmNewPassword) {
      setGlobalFeedback({
        kind: "error",
        text: "Konfirmasi kata sandi baru tidak cocok.",
      });
      return;
    }
    if (newPassword === currentPassword) {
      setGlobalFeedback({
        kind: "warning",
        text: "Kata sandi baru harus berbeda dari kata sandi saat ini.",
      });
      return;
    }
    setPwdBusy(true);
    setGlobalFeedback(null);
    try {
      await changeAdminPassword(session.token, currentPassword, newPassword);
      setPwdModalOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      clearAdminCache();
      saveAdminSession(null);
      setSession(null);
      setAuthFeedback({
        kind: "success",
        text: "Kata sandi berhasil diperbarui. Seluruh sesi lama dicabut, silakan masuk kembali.",
      });
    } catch (err) {
      setGlobalFeedback({ kind: "error", text: extractErrorMessage(err) });
    } finally {
      setPwdBusy(false);
    }
  }

  function handleNavigateSekum(
    tab: SekumTabKey,
    options?: { kegiatanId?: number; subTab?: string },
  ) {
    if (options?.kegiatanId !== undefined) {
      setTargetKegiatanId(options.kegiatanId);
    }
    if (
      options?.subTab === "masuk" ||
      options?.subTab === "keluar" ||
      options?.subTab === "template"
    ) {
      setPersuratanSubTab(options.subTab);
    }
    selectTabAndScrollTop(tab);
  }

  // 1. Flat Solid Skeleton while verifying session
  if (hydrating) {
    return <AdminShellSkeleton />;
  }

  // 2. Flat Solid Maroon Red Login Screen (0 Gradients)
  if (!session) {
    return (
      <main
        id="main-content"
        className="admin-theme min-h-screen bg-stone-100 px-4 py-10 flex items-center justify-center"
      >
        <div className="w-full max-w-md">
          <div className={`${CARD_CLASS} overflow-hidden shadow-md`}>
            <div className="border-b border-red-950 bg-red-900 px-6 py-6 text-white">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-950 text-red-50">
                  <FaIcon icon={faShieldHalved} className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-xs font-semibold tracking-wider text-red-200 uppercase">
                    Sistem Informasi Internal RisTI
                  </p>
                  <h1 className="text-lg sm:text-xl font-bold">
                    Dashboard Administrasi & Pengurus
                  </h1>
                </div>
              </div>
              <p className="mt-3 text-xs sm:text-[13px] leading-relaxed text-red-100">
                Masuk dengan akun pengurus internal. Token sesi diamankan di memori tab aktif dan
                dikunci otomatis saat tidak digunakan.
              </p>
            </div>

            <div className="p-6 space-y-4">
              <FeedbackBanner
                feedback={authFeedback}
                onDismiss={() => setAuthFeedback(null)}
              />

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label htmlFor="admin-login-email" className={LABEL_CLASS}>
                    Email Pengurus
                  </label>
                  <div className="relative">
                    <FaIcon
                      icon={faEnvelope}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400"
                    />
                    <input
                      id="admin-login-email"
                      required
                      autoFocus
                      type="email"
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="sekum@risti.local"
                      className={`${INPUT_CLASS} pl-10`}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="admin-login-password" className={LABEL_CLASS}>
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <FaIcon
                      icon={faLock}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400"
                    />
                    <input
                      id="admin-login-password"
                      required
                      type={showPassword ? "text" : "password"}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi..."
                      className={`${INPUT_CLASS} pl-10 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? "Sembunyikan sandi" : "Tampilkan sandi"}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-stone-500 hover:bg-stone-100 hover:text-red-900"
                    >
                      <FaIcon icon={showPassword ? faEyeSlash : faEye} className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loginBusy}
                  className={`${BTN_MAROON} w-full`}
                >
                  {loginBusy ? (
                    <FaIcon icon={faSpinner} spin className="h-4 w-4" />
                  ) : (
                    <FaIcon icon={faRightToBracket} className="h-4 w-4" />
                  )}
                  {loginBusy ? "Memverifikasi Akun..." : "Masuk ke Dashboard"}
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-stone-200 pt-4 text-xs sm:text-[13px]">
                <Link
                  href="/"
                  className="inline-flex items-center gap-1.5 font-semibold text-stone-600 hover:text-red-900"
                >
                  <FaIcon icon={faArrowLeft} className="h-3.5 w-3.5" />
                  Beranda Publik
                </Link>
                <Link
                  href="/elearning"
                  className="inline-flex items-center gap-1.5 font-semibold text-red-900 hover:underline"
                >
                  <FaIcon icon={faGraduationCap} className="h-3.5 w-3.5" />
                  Portal E-Learning
                </Link>
              </div>
            </div>
          </div>
        </div>
      </main>
    );
  }

  // 3. Authenticated Flat Maroon Red Dashboard Shell
  const activeUser = session.user;
  const userRole = activeUser.role;
  const canWriteSekum = userRole === "admin" || userRole === "sekum";
  const canSeeFinance = userRole === "admin" || userRole === "bendum" || userRole === "ketua";
  const activeNavMeta = SEKUM_NAV_ITEMS.find((n) => n.key === activeTab);

  // Metadata lookup for cursor-tracked collapsed sidebar menu detection
  const flyoutCatalog: Record<string, Omit<SidebarFlyoutMeta, "top">> = {
    "toggle-expand": {
      id: "toggle-expand",
      category: "Navigasi Sidebar",
      label: "Perluas Sidebar",
      shortDesc: "Tampilkan teks menu lengkap",
      shortcutLabel: "Ctrl+B",
    },
    ...Object.fromEntries(
      SEKUM_NAV_ITEMS.map((item) => [
        item.key,
        {
          id: item.key,
          category: "Sekretaris Umum",
          label: item.label,
          shortDesc: item.shortDesc,
          shortcutLabel: item.shortcutLabel,
          active: activeTab === item.key,
        },
      ]),
    ),
    "bendum-placeholder": {
      id: "bendum-placeholder",
      category: "Bendahara Umum",
      label: "Perbendaharaan",
      shortDesc: "Kas, RAB, OFA & SPJ",
      active: activeTab === "bendum-placeholder",
    },
    "ext-elearning": {
      id: "ext-elearning",
      category: "Ekosistem RisTI",
      label: userRole === "admin" ? "Studio Admin E-Learning" : "Portal E-Learning",
      shortDesc: "Buka modul pembelajaran interaktif",
    },
    "ext-home": {
      id: "ext-home",
      category: "Ekosistem RisTI",
      label: "Website Utama RisTI",
      shortDesc: "Kembali ke halaman publik",
    },
    "acct-profile": {
      id: "acct-profile",
      category: "Akun Aktif",
      label: session.user.name,
      shortDesc: `${ROLE_LABELS[userRole] ?? userRole} (${session.user.email})`,
    },
    "acct-pwd": {
      id: "acct-pwd",
      category: "Keamanan Akun",
      label: "Ubah Kata Sandi",
      shortDesc: "Perbarui sandi & cabut sesi lama",
    },
    "acct-logout": {
      id: "acct-logout",
      category: "Keamanan Akun",
      label: "Keluar dari Sesi",
      shortDesc: "Hapus token sesi & kunci dashboard",
    },
  };

  function updateFlyoutFromElement(el: HTMLElement | null) {
    if (!el) {
      setHoveredFlyout(null);
      return;
    }
    const itemId = el.getAttribute("data-sidebar-id");
    if (!itemId || !flyoutCatalog[itemId]) {
      setHoveredFlyout(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    const maxTop = typeof window !== "undefined" ? Math.max(24, window.innerHeight - 104) : 600;
    const clampedTop = Math.min(maxTop, Math.max(12, Math.round(rect.top + rect.height / 2 - 36)));
    const meta = flyoutCatalog[itemId];
    setHoveredFlyout((prev) =>
      prev && prev.id === meta.id && Math.abs(prev.top - clampedTop) < 2
        ? prev
        : { ...meta, top: clampedTop },
    );
  }

  function handleCollapsedSidebarMouseMove(e: React.MouseEvent<HTMLElement>) {
    if (!sidebarCollapsed) return;
    const direct = (e.target as HTMLElement | null)?.closest(
      "[data-sidebar-id]",
    ) as HTMLElement | null;
    if (direct) {
      updateFlyoutFromElement(direct);
      return;
    }
    // Detect closest menu item by vertical cursor position within the sidebar menu area
    const candidates = e.currentTarget.querySelectorAll<HTMLElement>("[data-sidebar-id]");
    let nearest: HTMLElement | null = null;
    let minDist = 18;
    candidates.forEach((node) => {
      const r = node.getBoundingClientRect();
      const dist =
        e.clientY < r.top ? r.top - e.clientY : e.clientY > r.bottom ? e.clientY - r.bottom : 0;
      if (dist <= minDist) {
        minDist = dist;
        nearest = node;
      }
    });
    updateFlyoutFromElement(nearest);
  }

  function renderSidebarContent(compact: boolean) {
    return (
      <div className="flex h-full flex-col bg-red-950 text-red-50">
        {/* Brand Header + Desktop Collapse ("Sembunyikan") / Expand Toggle */}
        <div
          className={`flex items-center border-b border-red-900 ${
            compact ? "flex-col gap-2 px-2 py-3" : "justify-between px-4 py-3.5"
          }`}
        >
          {compact ? (
            <>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-800 bg-red-900 text-white">
                <FaIcon icon={faBuildingColumns} className="h-4 w-4" />
              </span>
              <button
                type="button"
                data-sidebar-id="toggle-expand"
                onFocus={(e) => updateFlyoutFromElement(e.currentTarget)}
                onClick={toggleDesktopSidebar}
                aria-label="Perluas sidebar"
                className="flex h-9 w-11 items-center justify-center rounded-lg border border-red-800 bg-red-900 text-red-100 transition-colors hover:bg-red-800 hover:text-white"
              >
                <FaIcon icon={faAnglesRight} className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-800 bg-red-900 text-white">
                  <FaIcon icon={faBuildingColumns} className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm sm:text-base font-extrabold tracking-tight text-white">
                    RisTI Admin
                  </p>
                  <p className="truncate text-xs text-red-200">Panel Pengurus Inti</p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleDesktopSidebar}
                title="Sembunyikan sidebar (Ctrl+B)"
                aria-label="Sembunyikan sidebar"
                className="hidden lg:inline-flex items-center gap-1 rounded-lg border border-red-800 bg-red-900 px-2 py-1.5 text-[11px] font-bold text-red-100 transition-colors hover:bg-red-800 hover:text-white"
              >
                <FaIcon icon={faAnglesLeft} className="h-3 w-3" />
                <span>Sembunyikan</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                aria-label="Tutup menu navigasi"
                className="rounded-lg p-2 text-red-200 hover:bg-red-900 lg:hidden"
              >
                <FaIcon icon={faXmark} className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {/* Navigation List */}
        <nav
          aria-label="Menu Utama Dashboard"
          onScroll={() => {
            if (compact) setHoveredFlyout(null);
          }}
          className={`admin-scroll-dark flex-1 overflow-y-auto overscroll-contain ${
            compact ? "space-y-3 px-2 py-3" : "space-y-5 px-3 py-4"
          }`}
        >
          <div>
            {!compact ? (
              <p className="px-2.5 pb-2 text-[11px] font-bold tracking-wider text-red-300 uppercase">
                Sekretaris Umum (Sekum)
              </p>
            ) : null}
            <div className={compact ? "flex flex-col items-center space-y-1.5" : "space-y-1"}>
              {SEKUM_NAV_ITEMS.map((item) => {
                const active = activeTab === item.key;
                return compact ? (
                  <button
                    key={item.key}
                    type="button"
                    data-sidebar-id={item.key}
                    aria-label={item.label}
                    aria-current={active ? "page" : undefined}
                    onFocus={(e) => updateFlyoutFromElement(e.currentTarget)}
                    onClick={() => selectTabAndScrollTop(item.key)}
                    className={`relative flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                      active
                        ? "border-red-700 bg-red-800 text-white"
                        : "border-transparent text-red-200 hover:border-red-800 hover:bg-red-900 hover:text-white"
                    }`}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        className="absolute -left-2 h-6 w-1 rounded-r bg-white"
                      />
                    ) : null}
                    <FaIcon icon={item.icon} className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    key={item.key}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => selectTabAndScrollTop(item.key)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                      active
                        ? "bg-red-800 text-white border border-red-700"
                        : "border border-transparent text-red-100 hover:bg-red-900 hover:text-white"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        active ? "bg-red-950 text-white" : "bg-red-900 text-red-200"
                      }`}
                    >
                      <FaIcon icon={item.icon} className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1">
                        <span className="truncate text-sm font-bold leading-tight">
                          {item.label}
                        </span>
                        <span className="hidden xl:inline-block rounded bg-red-950/80 px-1.5 py-0.5 font-mono text-[10px] text-red-200">
                          {item.shortcutLabel}
                        </span>
                      </span>
                      <span className="block truncate text-xs text-red-200">
                        {item.shortDesc}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {canSeeFinance ? (
            <div className={compact ? "border-t border-red-900 pt-3 flex flex-col items-center" : ""}>
              {!compact ? (
                <p className="px-2.5 pb-2 text-[11px] font-bold tracking-wider text-red-300 uppercase">
                  Bendahara Umum (Bendum)
                </p>
              ) : null}
              {compact ? (
                <button
                  type="button"
                  data-sidebar-id="bendum-placeholder"
                  aria-label="Perbendaharaan"
                  aria-current={activeTab === "bendum-placeholder" ? "page" : undefined}
                  onFocus={(e) => updateFlyoutFromElement(e.currentTarget)}
                  onClick={() => selectTabAndScrollTop("bendum-placeholder")}
                  className={`relative flex h-11 w-11 items-center justify-center rounded-xl border transition-colors ${
                    activeTab === "bendum-placeholder"
                      ? "border-red-700 bg-red-800 text-white"
                      : "border-transparent text-red-200 hover:border-red-800 hover:bg-red-900 hover:text-white"
                  }`}
                >
                  {activeTab === "bendum-placeholder" ? (
                    <span
                      aria-hidden="true"
                      className="absolute -left-2 h-6 w-1 rounded-r bg-white"
                    />
                  ) : null}
                  <FaIcon icon={faSackDollar} className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-current={activeTab === "bendum-placeholder" ? "page" : undefined}
                  onClick={() => selectTabAndScrollTop("bendum-placeholder")}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${
                    activeTab === "bendum-placeholder"
                      ? "bg-red-800 text-white border border-red-700"
                      : "border border-transparent text-red-100 hover:bg-red-900 hover:text-white"
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-900 text-red-200">
                    <FaIcon icon={faSackDollar} className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold leading-tight">
                      Perbendaharaan
                    </span>
                    <span className="block truncate text-xs text-red-200">
                      Kas, RAB, OFA & SPJ
                    </span>
                  </span>
                </button>
              )}
            </div>
          ) : null}

          <div className={compact ? "border-t border-red-900 pt-3" : ""}>
            {!compact ? (
              <p className="px-2.5 pb-2 text-[11px] font-bold tracking-wider text-red-300 uppercase">
                Ekosistem RisTI
              </p>
            ) : null}
            <div className={compact ? "flex flex-col items-center space-y-1.5" : "space-y-1"}>
              <Link
                href={userRole === "admin" ? "/elearning/studio" : "/elearning"}
                data-sidebar-id={compact ? "ext-elearning" : undefined}
                aria-label={userRole === "admin" ? "Studio Admin E-Learning" : "Portal E-Learning"}
                onFocus={(e) => (compact ? updateFlyoutFromElement(e.currentTarget) : undefined)}
                className={
                  compact
                    ? "flex h-11 w-11 items-center justify-center rounded-xl border border-transparent text-red-200 transition-colors hover:border-red-800 hover:bg-red-900 hover:text-white"
                    : "flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-red-100 transition-colors hover:bg-red-900 hover:text-white"
                }
              >
                <FaIcon icon={faGraduationCap} className="h-4 w-4 text-red-200" />
                {!compact
                  ? userRole === "admin"
                    ? "Studio Admin E-Learning"
                    : "Portal E-Learning"
                  : null}
              </Link>
              <Link
                href="/"
                data-sidebar-id={compact ? "ext-home" : undefined}
                aria-label="Website Utama RisTI"
                onFocus={(e) => (compact ? updateFlyoutFromElement(e.currentTarget) : undefined)}
                className={
                  compact
                    ? "flex h-11 w-11 items-center justify-center rounded-xl border border-transparent text-red-200 transition-colors hover:border-red-800 hover:bg-red-900 hover:text-white"
                    : "flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold text-red-100 transition-colors hover:bg-red-900 hover:text-white"
                }
              >
                <FaIcon icon={faHouse} className="h-4 w-4 text-red-200" />
                {!compact ? "Website Utama RisTI" : null}
              </Link>
            </div>
          </div>
        </nav>

        {/* User & Security Footer */}
        <div
          className={`border-t border-red-900 bg-red-950 ${
            compact ? "flex flex-col items-center gap-2 p-2.5" : "space-y-2.5 p-3.5"
          }`}
        >
          {compact ? (
            <>
              <div
                data-sidebar-id="acct-profile"
                className="flex h-10 w-10 cursor-default items-center justify-center rounded-xl border border-red-800 bg-red-900 text-xs font-extrabold uppercase text-white"
              >
                {activeUser.name.slice(0, 2)}
              </div>
              <button
                type="button"
                data-sidebar-id="acct-pwd"
                aria-label="Ubah Sandi"
                onFocus={(e) => updateFlyoutFromElement(e.currentTarget)}
                onClick={() => {
                  setHoveredFlyout(null);
                  setGlobalFeedback(null);
                  setPwdModalOpen(true);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-800 bg-red-900 text-red-100 transition-colors hover:bg-red-800 hover:text-white"
              >
                <FaIcon icon={faKey} className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                data-sidebar-id="acct-logout"
                aria-label="Keluar"
                onFocus={(e) => updateFlyoutFromElement(e.currentTarget)}
                onClick={() => {
                  setHoveredFlyout(null);
                  setLogoutConfirmOpen(true);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-red-800 bg-red-900 text-red-100 transition-colors hover:bg-rose-800 hover:text-white"
              >
                <FaIcon icon={faRightFromBracket} className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-red-800 bg-red-900 text-xs font-extrabold uppercase text-white">
                  {activeUser.name.slice(0, 2)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs sm:text-sm font-bold text-white">
                    {activeUser.name}
                  </p>
                  <p className="truncate text-xs text-red-200">
                    {ROLE_LABELS[userRole] ?? userRole}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setGlobalFeedback(null);
                    setPwdModalOpen(true);
                  }}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-red-800 bg-red-900 px-2.5 py-1.5 text-xs font-semibold text-red-50 transition-colors hover:bg-red-800"
                >
                  <FaIcon icon={faKey} className="h-3 w-3" />
                  Ubah Sandi
                </button>
                <button
                  type="button"
                  onClick={() => setLogoutConfirmOpen(true)}
                  className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-red-800 bg-red-900 px-2.5 py-1.5 text-xs font-semibold text-red-50 transition-colors hover:bg-rose-800 hover:text-white"
                >
                  <FaIcon icon={faRightFromBracket} className="h-3 w-3" />
                  Keluar
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="admin-theme flex min-h-screen bg-stone-100 text-stone-900">
      {/* Desktop Sidebar (Collapsible to Icon-Only Rail + Cursor Position Menu Detection) */}
      <aside
        onMouseMove={handleCollapsedSidebarMouseMove}
        onMouseLeave={() => setHoveredFlyout(null)}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setHoveredFlyout(null);
          }
        }}
        className={`hidden shrink-0 border-r border-red-950 transition-[width] duration-200 lg:block ${
          sidebarCollapsed ? "w-[76px]" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{renderSidebarContent(sidebarCollapsed)}</div>
      </aside>

      {/* Cursor-Tracked Floating Menu Card for Collapsed Desktop Sidebar (Flat Solid Maroon/White) */}
      {sidebarCollapsed && hoveredFlyout ? (
        <div
          role="tooltip"
          style={{ top: `${hoveredFlyout.top}px` }}
          className="pointer-events-none fixed left-[84px] z-50 hidden w-60 overflow-hidden rounded-xl border border-stone-300 bg-white shadow-lg transition-[top] duration-75 lg:block"
        >
          <div className="flex items-center justify-between gap-2 border-b border-red-950 bg-red-900 px-3 py-1.5 text-white">
            <span className="truncate text-[11px] font-bold tracking-wider uppercase text-red-100">
              {hoveredFlyout.category}
            </span>
            {hoveredFlyout.shortcutLabel ? (
              <span className="rounded bg-red-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-red-100">
                {hoveredFlyout.shortcutLabel}
              </span>
            ) : null}
          </div>
          <div className="px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm font-bold text-stone-900">
                {hoveredFlyout.label}
              </p>
              {hoveredFlyout.active ? (
                <span className="shrink-0 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                  Aktif
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-stone-600">{hoveredFlyout.shortDesc}</p>
          </div>
        </div>
      ) : null}

      {/* Mobile Slide-Over Sidebar (Always Full Width with Labels) */}
      {mobileSidebarOpen ? (
        <div className="fixed inset-0 z-50 flex overscroll-contain lg:hidden">
          <div
            className="fixed inset-0 bg-stone-950/60"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <aside className="relative z-10 h-full w-72 max-w-[85vw] shadow-2xl">
            {renderSidebarContent(false)}
          </aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Sticky Bar (Flat Solid White + Scroll Elevation & Solid Maroon Progress Bar) */}
        <header
          className={`sticky top-0 z-30 bg-white transition-shadow ${
            isScrolled
              ? "border-b border-stone-300 shadow-sm"
              : "border-b border-stone-200"
          }`}
        >
          <div className="flex h-14 sm:h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Buka menu navigasi"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-stone-300 text-red-900 hover:bg-red-50 lg:hidden"
              >
                <FaIcon icon={faBars} className="h-4 w-4" />
              </button>
              <nav aria-label="Lokasi halaman" className="flex items-center gap-2 truncate text-xs sm:text-sm">
                <span className="hidden sm:inline font-semibold text-stone-500">
                  {activeNavMeta ? "Sekretaris Umum" : "Bendahara Umum"}
                </span>
                <FaIcon
                  icon={faChevronRight}
                  className="hidden sm:inline-block h-3 w-3 text-stone-400"
                />
                <span className="truncate text-sm sm:text-base font-bold text-stone-900">
                  {activeNavMeta?.label ?? "Perbendaharaan Umum"}
                </span>
              </nav>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-semibold ${
                  canWriteSekum
                    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
                    : "border-stone-300 bg-stone-100 text-stone-700"
                }`}
              >
                <FaIcon icon={faLock} className="h-3 w-3" />
                {canWriteSekum ? "Akses Tulis" : "Akses Baca"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-900">
                <FaIcon icon={faUserShield} className="h-3 w-3" />
                <span className="capitalize">{userRole}</span>
              </span>
            </div>
          </div>

          {/* Solid Flat Maroon Scroll Progress Indicator */}
          {scrollProgress > 0 ? (
            <div aria-hidden="true" className="h-0.5 w-full bg-stone-200">
              <div
                className="h-full bg-red-900 transition-[width] duration-100"
                style={{ width: `${scrollProgress}%` }}
              />
            </div>
          ) : null}
        </header>

        {/* Mobile Quick Horizontal Tab Switcher (Sticky Below Header, Clean Snap Scroll) */}
        <div className="admin-tabs-scroll sticky top-14 sm:top-16 z-20 flex gap-1.5 overflow-x-auto border-b border-stone-200 bg-stone-50 px-3 py-2 lg:hidden">
          {SEKUM_NAV_ITEMS.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => selectTabAndScrollTop(item.key)}
                className={`inline-flex min-h-9 shrink-0 snap-start items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? "border-red-900 bg-red-900 text-white"
                    : "border-stone-300 bg-white text-stone-700 hover:border-red-900 hover:text-red-900"
                }`}
              >
                <FaIcon icon={item.icon} className="h-3 w-3" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Workspace Body */}
        <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 p-4 pb-16 sm:p-6 sm:pb-16 lg:p-7 lg:pb-16">
          {!canWriteSekum && activeTab !== "bendum-placeholder" ? (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs sm:text-sm text-red-950">
              Anda masuk sebagai <strong className="uppercase">{userRole}</strong> (Mode Baca
              Sekretariat). Kewenangan pencatatan dan perubahan data kesekretariatan khusus{" "}
              <strong>Sekretaris Umum</strong> dan <strong>Admin</strong>.
            </div>
          ) : null}

          {activeTab === "ringkasan" ? (
            <SekumOverviewTab
              token={session.token}
              canWrite={canWriteSekum}
              onUnauthorized={handleUnauthorized}
              onNavigate={handleNavigateSekum}
            />
          ) : null}

          {activeTab === "proker-kegiatan" ? (
            <SekumProkerKegiatanTab
              token={session.token}
              canWrite={canWriteSekum}
              onUnauthorized={handleUnauthorized}
              onOpenAbsensi={(kegiatanId) =>
                handleNavigateSekum("absensi", { kegiatanId })
              }
            />
          ) : null}

          {activeTab === "persuratan" ? (
            <SekumPersuratanTab
              key={persuratanSubTab}
              token={session.token}
              canWrite={canWriteSekum}
              initialSubTab={persuratanSubTab}
              onUnauthorized={handleUnauthorized}
            />
          ) : null}

          {activeTab === "absensi" ? (
            <SekumAbsensiTab
              token={session.token}
              canWrite={canWriteSekum}
              initialKegiatanId={targetKegiatanId}
              onUnauthorized={handleUnauthorized}
            />
          ) : null}

          {activeTab === "inventaris-pedoman" ? (
            <SekumInventarisPedomanTab
              token={session.token}
              canWrite={canWriteSekum}
              onUnauthorized={handleUnauthorized}
            />
          ) : null}

          {activeTab === "bendum-placeholder" ? (
            <div className={`${CARD_CLASS} p-6 sm:p-8 text-center space-y-3`}>
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-red-900 text-white">
                <FaIcon icon={faSackDollar} className="h-5 w-5" />
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-stone-900">
                Modul UI Bendahara Umum (Tahap Berikutnya)
              </h2>
              <p className="mx-auto max-w-lg text-xs sm:text-sm text-stone-600 leading-relaxed">
                Fondasi sistem desain Merah Maron tanpa gradasi, prinsip HCI 12 faktor, Skeleton,
                FontAwesome, dan relasi <strong>Program Kerja</strong> dari Sekum siap dihubungkan
                ke Kas Umum, RAB, OFA, dan SPJ PDF pada tahap berikutnya.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("proker-kegiatan")}
                  className={BTN_MAROON}
                >
                  Lihat Program Kerja Terhubung
                </button>
              </div>
            </div>
          ) : null}
        </main>
      </div>

      {/* Floating Back-to-Top Button (Flat Solid Maroon, HCI Quick Scroll Control) */}
      {showScrollTop ? (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          aria-label="Kembali ke atas halaman"
          title="Kembali ke atas"
          className="fixed right-4 bottom-4 z-40 inline-flex min-h-10 items-center gap-2 rounded-xl border border-red-950 bg-red-900 px-3.5 py-2 text-xs sm:text-sm font-bold text-white shadow-md transition-colors hover:bg-red-800 active:bg-red-950"
        >
          <FaIcon icon={faArrowUp} className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Ke Atas</span>
        </button>
      ) : null}

      {/* Konfirmasi Keluar Sesi (HCI Error Prevention) */}
      <ConfirmDialog
        open={logoutConfirmOpen}
        title="Keluar dari Sesi Dashboard?"
        description="Token sesi aktif akan dicabut dari server dan memori peramban akan dibersihkan demi keamanan akun."
        confirmLabel="Ya, Keluar Sekarang"
        danger={false}
        onConfirm={() => void executeLogout()}
        onCancel={() => setLogoutConfirmOpen(false)}
      />

      {/* Modal Ubah Kata Sandi */}
      <ModalDialog
        open={pwdModalOpen}
        title="Ubah Kata Sandi Akun"
        subtitle="Mengganti kata sandi mencabut seluruh sesi login lama demi keamanan akun."
        icon={faKey}
        maxWidthClass="max-w-md"
        onClose={() => (pwdBusy ? undefined : setPwdModalOpen(false))}
      >
        <form onSubmit={handleChangePassword} className="space-y-4">
          <FeedbackBanner
            feedback={globalFeedback}
            onDismiss={() => setGlobalFeedback(null)}
          />
          <div>
            <label htmlFor="pwd-current" className={LABEL_CLASS}>
              Kata Sandi Saat Ini *
            </label>
            <input
              id="pwd-current"
              required
              autoFocus
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="pwd-new" className={LABEL_CLASS}>
              Kata Sandi Baru (8–72 karakter) *
            </label>
            <input
              id="pwd-new"
              required
              type="password"
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label htmlFor="pwd-confirm" className={LABEL_CLASS}>
              Ulangi Kata Sandi Baru *
            </label>
            <input
              id="pwd-confirm"
              required
              type="password"
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={pwdBusy}
              onClick={() => setPwdModalOpen(false)}
              className={BTN_SECONDARY}
            >
              Batal
            </button>
            <button type="submit" disabled={pwdBusy} className={BTN_MAROON}>
              {pwdBusy ? <FaIcon icon={faSpinner} spin className="h-4 w-4" /> : null}
              Simpan Kata Sandi
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
