"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUp,
  ChevronDown,
  Info,
  Menu,
  Search,
  X,
} from "lucide-react";
import type {
  NavLink,
  SearchResults,
  ShellPayload,
} from "@/lib/types";
import { searchCatalogClient, submitInquiryClient } from "@/lib/api";

interface SiteActionsContextValue {
  openSearch: () => void;
  openInquiry: (defaultProgram?: string) => void;
}

const SiteActionsContext = createContext<SiteActionsContextValue>({
  openSearch: () => {},
  openInquiry: () => {},
});

export function useSiteActions() {
  return useContext(SiteActionsContext);
}

export function ActionNavItem({
  item,
  className,
  onAfterAction,
}: {
  item: NavLink;
  className: string;
  onAfterAction?: () => void;
}) {
  const { openInquiry } = useSiteActions();
  if (item.href === "#get-info") {
    return (
      <button
        type="button"
        onClick={() => {
          onAfterAction?.();
          openInquiry();
        }}
        className={className}
      >
        {item.label}
      </button>
    );
  }
  return (
    <Link href={item.href} onClick={onAfterAction} className={className}>
      {item.label}
    </Link>
  );
}

interface SiteShellProps {
  data: ShellPayload;
  showStickyHeader?: boolean;
  children: React.ReactNode;
}

export function SiteShell({
  data,
  showStickyHeader = true,
  children,
}: SiteShellProps) {
  const {
    alerts,
    utility_links: utilityLinks,
    utility_menus: utilityMenus,
    primary_nav: primaryNav,
    footer_columns: footerColumns,
    image_credits: imageCredits,
  } = data;
  const [dismissedAlerts, setDismissedAlerts] = useState<string[]>([]);
  const [openUtilityMenu, setOpenUtilityMenu] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResults | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [inqName, setInqName] = useState("");
  const [inqEmail, setInqEmail] = useState("");
  const [inqLevel, setInqLevel] = useState<"undergraduate" | "graduate" | "continuing">("undergraduate");
  const [inqProgram, setInqProgram] = useState("");
  const [inqMessage, setInqMessage] = useState("");
  const [inqSubmitting, setInqSubmitting] = useState(false);
  const [inqError, setInqError] = useState<string | null>(null);
  const [inqSuccessId, setInqSuccessId] = useState<number | null>(null);

  const [creditsOpen, setCreditsOpen] = useState(false);
  const [cookieDismissed, setCookieDismissed] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const openSearch = () => {
    setSearchOpen(true);
    setMobileMenuOpen(false);
  };

  const openInquiry = (defaultProgram?: string) => {
    setInqProgram(defaultProgram ?? "");
    setInqError(null);
    setInqSuccessId(null);
    setInquiryOpen(true);
    setMobileMenuOpen(false);
    setOpenUtilityMenu(null);
  };

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setInquiryOpen(false);
        setCreditsOpen(false);
        setOpenUtilityMenu(null);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) return;

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSearchLoading(true);
      setSearchError(null);
      try {
        const res = await searchCatalogClient(trimmed);
        if (!cancelled) setSearchResults(res);
      } catch (err) {
        if (!cancelled) {
          setSearchError(
            err instanceof Error ? err.message : "Unable to search catalog right now.",
          );
        }
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, searchOpen]);

  const handleInquirySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqSubmitting(true);
    setInqError(null);
    try {
      const created = await submitInquiryClient({
        name: inqName,
        email: inqEmail,
        level: inqLevel,
        program: inqProgram,
        message: inqMessage,
      });
      setInqSuccessId(created.id);
      setInqName("");
      setInqEmail("");
      setInqMessage("");
    } catch (err) {
      setInqError(
        err instanceof Error ? err.message : "Failed to submit inquiry.",
      );
    } finally {
      setInqSubmitting(false);
    }
  };

  const visibleAlerts = alerts.filter((a) => !dismissedAlerts.includes(a.id));

  return (
    <SiteActionsContext.Provider value={{ openSearch, openInquiry }}>
      {/* Live Alert Banner (from GET /api/alerts) */}
      {visibleAlerts.map((alert) => (
        <div
          key={alert.id}
          role="region"
          aria-label="Institutional alert"
          className="border-b border-black bg-[var(--saic-yellow)] text-[var(--saic-black)]"
        >
          <div className="saic-container flex flex-wrap items-center justify-between gap-3 py-2.5 text-xs font-semibold sm:text-sm">
            <div className="flex items-center gap-2.5">
              <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{alert.message}</span>
              <Link
                href={alert.cta_href}
                className="underline decoration-2 underline-offset-4 hover:opacity-75"
              >
                {alert.cta_label}
              </Link>
            </div>
            <button
              type="button"
              aria-label="Dismiss announcement"
              onClick={() =>
                setDismissedAlerts((prev) => [...prev, alert.id])
              }
              className="p-1 hover:bg-black/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      ))}

      {/* Top Utility Navigation Bar (SAIC cc--header) */}
      <header className="relative z-40 border-b border-black/15 bg-[var(--saic-black)] text-[var(--saic-white)]">
        <div className="saic-container flex min-h-11 flex-wrap items-center justify-between gap-4 py-2 text-xs">
          <nav aria-label="Audience quick links" className="hidden items-center gap-5 lg:flex">
            {utilityLinks.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="font-medium tracking-wide text-white/85 transition hover:text-[var(--saic-yellow)]"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="flex w-full items-center justify-between gap-3 lg:w-auto lg:justify-end">
            <Link
              href="/"
              className="font-display text-lg font-extrabold tracking-wider uppercase lg:hidden"
            >
              RisTI <span className="text-[var(--saic-cyan)]">DE</span>
            </Link>

            <nav aria-label="Utility Menu" className="hidden items-center gap-4 sm:flex">
              {utilityMenus.map((group) => {
                const isOpen = openUtilityMenu === group.title;
                return (
                  <div key={group.title} className="relative">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => {
                        if (group.href === "#get-info") {
                          openInquiry();
                          return;
                        }
                        setOpenUtilityMenu(isOpen ? null : group.title);
                      }}
                      className="inline-flex items-center gap-1 py-1 font-bold uppercase tracking-wider text-white hover:text-[var(--saic-cyan)]"
                    >
                      {group.title}
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    {isOpen && (
                      <div className="absolute right-0 top-full z-50 mt-2 w-60 border border-black bg-[var(--saic-white)] p-2 text-[var(--saic-black)] shadow-xl">
                        {group.items.map((sub) => (
                          <ActionNavItem
                            key={sub.label}
                            item={sub}
                            onAfterAction={() => setOpenUtilityMenu(null)}
                            className="block w-full px-3 py-2 text-left text-xs font-semibold hover:bg-[var(--saic-muted)]"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={openSearch}
                aria-label="Open site search"
                className="inline-flex items-center gap-1.5 border border-white/25 px-2.5 py-1 text-xs font-semibold uppercase tracking-wider hover:border-[var(--saic-cyan)] hover:text-[var(--saic-cyan)]"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Search</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-expanded={mobileMenuOpen}
                aria-label="Toggle navigation menu"
                className="inline-flex items-center border border-white/25 p-1.5 lg:hidden"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Sticky Primary Nav on inner pages */}
        {showStickyHeader && (
          <div className="border-t border-white/15 bg-[var(--saic-white)] text-[var(--saic-black)]">
            <div className="saic-container flex items-center justify-between gap-6 py-3.5">
              <Link href="/" className="flex items-baseline gap-2.5">
                <span className="font-display text-3xl font-extrabold tracking-tight uppercase">
                  RisTI
                </span>
                <span className="border-l-2 border-black pl-2.5 text-[11px] font-bold tracking-[0.18em] uppercase text-[var(--saic-slate)]">
                  Definitive Edition
                </span>
              </Link>
              <nav aria-label="Main navigation" className="hidden items-center gap-5 lg:flex">
                {primaryNav.map((group) => (
                  <Link
                    key={group.title}
                    href={group.href || "/programs"}
                    className="text-xs font-bold uppercase tracking-wider text-black transition hover:text-[var(--saic-vermilion)]"
                  >
                    {group.title}
                  </Link>
                ))}
              </nav>
            </div>
          </div>
        )}

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="border-t border-white/15 bg-[#111314] px-6 py-5 text-white lg:hidden">
            <div className="grid gap-3">
              {primaryNav.map((g) => (
                <Link
                  key={g.title}
                  href={g.href || "/programs"}
                  onClick={() => setMobileMenuOpen(false)}
                  className="border-b border-white/10 pb-2 text-sm font-bold uppercase tracking-wide"
                >
                  {g.title}
                </Link>
              ))}
              <button
                type="button"
                onClick={() => openInquiry()}
                className="mt-2 bg-[var(--saic-yellow)] px-4 py-2.5 text-center text-xs font-bold uppercase tracking-wider text-black"
              >
                Get Info / Request Prospectus
              </button>
            </div>
          </div>
        )}
      </header>

      <main id="main-content">{children}</main>

      {/* Back to Top Strip */}
      <div className="border-t border-[var(--saic-border)] bg-[var(--saic-paper)]">
        <div className="saic-container flex items-center justify-between py-4">
          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--saic-slate)]">
            RisTI Definitive Edition &middot; Pattern Lab Reconstructed
          </span>
          <a
            href="#main-content"
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider hover:text-[var(--saic-vermilion)]"
          >
            Back to Top
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Swiss Editorial 4-Column Site Footer (SAIC cc--footer) */}
      <footer className="bg-[var(--saic-black)] text-[var(--saic-white)]">
        <div className="saic-container py-16">
          <div className="grid gap-12 lg:grid-cols-12">
            {/* Institutional Address & Utility Block */}
            <div className="space-y-5 lg:col-span-4">
              <div>
                <p className="font-display text-4xl font-extrabold tracking-tight uppercase">
                  RisTI
                </p>
                <p className="text-xs font-bold tracking-[0.22em] uppercase text-[var(--saic-cyan)]">
                  Definitive Edition
                </p>
              </div>
              <address className="space-y-2 text-sm not-italic leading-relaxed text-white/80">
                <p>36 S. Wabash Studio District &middot; Research Campus</p>
                <p>
                  Admissions Desk:{" "}
                  <a
                    href="mailto:admissions@risti-edition.edu"
                    className="underline decoration-white/40 underline-offset-4 hover:text-[var(--saic-yellow)]"
                  >
                    admissions@risti-edition.edu
                  </a>
                </p>
                <p>Telephone: 800.232.7242 &middot; 312.629.6100</p>
              </address>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => openInquiry()}
                  className="bg-[var(--saic-white)] px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-black transition hover:bg-[var(--saic-yellow)]"
                >
                  Get Info
                </button>
                <Link
                  href="/events"
                  className="border border-white/40 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:border-[var(--saic-cyan)] hover:text-[var(--saic-cyan)]"
                >
                  Visit Us
                </Link>
              </div>
            </div>

            {/* 4-Column Nav Grid */}
            <div className="grid gap-8 sm:grid-cols-2 lg:col-span-8 lg:grid-cols-4">
              {footerColumns.map((col) => (
                <nav key={col.title} aria-label={col.title}>
                  <h2 className="mb-4 border-b border-white/20 pb-2 text-xs font-bold uppercase tracking-[0.16em] text-[var(--saic-yellow)]">
                    {col.title}
                  </h2>
                  <ul className="space-y-2.5 text-sm">
                    {col.items.map((item) => (
                      <li key={item.label}>
                        <ActionNavItem
                          item={item}
                          className="text-left text-white/80 transition hover:text-white hover:underline"
                        />
                      </li>
                    ))}
                  </ul>
                </nav>
              ))}
            </div>
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/20 pt-6 text-xs text-white/70">
            <p>&copy; 2026 RisTI Definitive Edition &middot; Built with Next.js &amp; Rust</p>
            <div className="flex flex-wrap items-center gap-5">
              <Link href="/programs" className="hover:text-white">
                Accreditation
              </Link>
              <Link href="/news" className="hover:text-white">
                Editorial Policy
              </Link>
              <button
                type="button"
                onClick={() => setCreditsOpen(true)}
                className="font-semibold underline underline-offset-4 hover:text-[var(--saic-cyan)]"
              >
                See Image/Video Credit
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* Cookie Notice Banner */}
      {!cookieDismissed && (
        <div
          role="alertdialog"
          aria-label="Cookie compliance banner"
          className="fixed right-4 bottom-4 left-4 z-40 mx-auto max-w-4xl border-2 border-black bg-[var(--saic-white)] p-4 text-[var(--saic-black)] shadow-2xl sm:flex sm:items-center sm:justify-between sm:gap-6"
        >
          <p className="text-xs leading-relaxed text-black/80">
            RisTI Definitive Edition stores minimal interface preferences locally and runs zero
            third-party advertising trackers.{" "}
            <Link href="/programs" className="font-bold underline">
              Institutional Notice
            </Link>
          </p>
          <button
            type="button"
            onClick={() => setCookieDismissed(true)}
            className="mt-3 shrink-0 bg-[var(--saic-black)] px-5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[var(--saic-cyan)] hover:text-black sm:mt-0"
          >
            Accept
          </button>
        </div>
      )}

      {/* Search Dialog */}
      {searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search RisTI Definitive Edition"
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-16 backdrop-blur-xs"
        >
          <div className="w-full max-w-3xl border-2 border-black bg-[var(--saic-white)] text-[var(--saic-black)] shadow-2xl">
            <div className="flex items-center justify-between border-b border-black/15 px-5 py-4">
              <div className="flex flex-1 items-center gap-3">
                <Search className="h-5 w-5 text-[var(--saic-slate)]" aria-hidden="true" />
                <label htmlFor="site-search-input" className="sr-only">
                  Search programs, news, events, and magazine stories
                </label>
                <input
                  id="site-search-input"
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => {
                    const next = e.target.value;
                    setSearchQuery(next);
                    if (!next.trim()) {
                      setSearchLoading(false);
                      setSearchResults(null);
                      setSearchError(null);
                    }
                  }}
                  placeholder="Search programs, design, events, faculty..."
                  className="w-full bg-transparent text-base font-medium outline-none placeholder:text-black/40"
                />
              </div>
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Close search"
                className="p-1.5 hover:bg-black/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-5">
              {!searchQuery.trim() && (
                <p className="text-sm text-[var(--saic-slate)]">
                  Type a keyword such as <strong>design</strong>, <strong>architecture</strong>, or{" "}
                  <strong>graduate</strong> to query the Rust backend live.
                </p>
              )}
              {searchLoading && (
                <p className="text-sm font-medium text-[var(--saic-slate)]">
                  Searching catalog...
                </p>
              )}
              {searchError && (
                <p className="border border-[var(--saic-vermilion)] bg-red-50 p-3 text-sm font-semibold text-[var(--saic-vermilion)]">
                  {searchError}
                </p>
              )}
              {searchResults && !searchLoading && (
                <div className="space-y-6">
                  {searchResults.programs.length === 0 &&
                  searchResults.news.length === 0 &&
                  searchResults.events.length === 0 &&
                  searchResults.magazine_stories.length === 0 ? (
                    <p className="text-sm text-[var(--saic-slate)]">
                      No matches found for &ldquo;{searchResults.query}&rdquo;.
                    </p>
                  ) : (
                    <>
                      {searchResults.programs.length > 0 && (
                        <div>
                          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--saic-cyan)]">
                            Programs ({searchResults.programs.length})
                          </h3>
                          <ul className="space-y-2">
                            {searchResults.programs.map((p) => (
                              <li key={p.slug}>
                                <Link
                                  href={`/programs?level=${p.level}`}
                                  onClick={() => setSearchOpen(false)}
                                  className="block border border-black/10 p-3 hover:border-black"
                                >
                                  <span className="text-xs font-bold text-[var(--saic-slate)]">
                                    {p.code} &middot; {p.degree}
                                  </span>
                                  <p className="font-bold">{p.title}</p>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {searchResults.events.length > 0 && (
                        <div>
                          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--saic-marigold)]">
                            Events ({searchResults.events.length})
                          </h3>
                          <ul className="space-y-2">
                            {searchResults.events.map((ev) => (
                              <li key={ev.slug}>
                                <Link
                                  href={`/events/${ev.slug}`}
                                  onClick={() => setSearchOpen(false)}
                                  className="block border border-black/10 p-3 hover:border-black"
                                >
                                  <span className="text-xs font-bold text-[var(--saic-slate)]">
                                    {ev.date_label} &middot; {ev.category}
                                  </span>
                                  <p className="font-bold">{ev.title}</p>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {searchResults.news.length > 0 && (
                        <div>
                          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--saic-magenta)]">
                            News &amp; Stories ({searchResults.news.length})
                          </h3>
                          <ul className="space-y-2">
                            {searchResults.news.map((n) => (
                              <li key={n.slug}>
                                <Link
                                  href={`/news/${n.slug}`}
                                  onClick={() => setSearchOpen(false)}
                                  className="block border border-black/10 p-3 hover:border-black"
                                >
                                  <span className="text-xs font-bold text-[var(--saic-slate)]">
                                    {n.published_at} &middot; {n.category}
                                  </span>
                                  <p className="font-bold">{n.title}</p>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {searchResults.magazine_stories.length > 0 && (
                        <div>
                          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-[var(--saic-teal)]">
                            Magazine ({searchResults.magazine_stories.length})
                          </h3>
                          <ul className="space-y-2">
                            {searchResults.magazine_stories.map((m) => (
                              <li key={m.id}>
                                <Link
                                  href={m.href}
                                  onClick={() => setSearchOpen(false)}
                                  className="block border border-black/10 p-3 hover:border-black"
                                >
                                  <p className="font-bold">{m.headline}</p>
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Request Info / Admissions Inquiry Modal (POST /api/inquiries) */}
      {inquiryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Request Studio Information"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg border-2 border-black bg-[var(--saic-white)] p-6 text-[var(--saic-black)] shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-4 border-b border-black/15 pb-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-cyan)]">
                  Admissions &amp; Advising
                </p>
                <h2 className="font-display text-3xl font-extrabold uppercase">
                  Get Info / Prospectus
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close inquiry modal"
                onClick={() => setInquiryOpen(false)}
                className="p-1.5 hover:bg-black/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {inqSuccessId ? (
              <div className="space-y-4 border border-[var(--saic-teal)] bg-[#f0fbfa] p-5">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-teal)]">
                  Inquiry Recorded &middot; Ref #{inqSuccessId}
                </p>
                <p className="text-sm font-medium">
                  Your prospectus request has been logged with the RisTI Definitive Edition Rust
                  admissions service. An advisor will follow up with portfolio dates.
                </p>
                <button
                  type="button"
                  onClick={() => setInquiryOpen(false)}
                  className="bg-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleInquirySubmit} className="space-y-4">
                {inqError && (
                  <p className="border border-[var(--saic-vermilion)] bg-red-50 p-3 text-xs font-semibold text-[var(--saic-vermilion)]">
                    {inqError}
                  </p>
                )}

                <div>
                  <label htmlFor="inq-name" className="mb-1 block text-xs font-bold uppercase">
                    Full Name *
                  </label>
                  <input
                    id="inq-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={inqName}
                    onChange={(e) => setInqName(e.target.value)}
                    className="w-full border border-black px-3 py-2 text-sm"
                    placeholder="Jordan Rivera"
                  />
                </div>

                <div>
                  <label htmlFor="inq-email" className="mb-1 block text-xs font-bold uppercase">
                    Email Address *
                  </label>
                  <input
                    id="inq-email"
                    type="email"
                    required
                    value={inqEmail}
                    onChange={(e) => setInqEmail(e.target.value)}
                    className="w-full border border-black px-3 py-2 text-sm"
                    placeholder="jordan@studio.edu"
                  />
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="inq-level" className="mb-1 block text-xs font-bold uppercase">
                      Study Level *
                    </label>
                    <select
                      id="inq-level"
                      value={inqLevel}
                      onChange={(e) =>
                        setInqLevel(
                          e.target.value as "undergraduate" | "graduate" | "continuing",
                        )
                      }
                      className="w-full border border-black bg-white px-3 py-2 text-sm"
                    >
                      <option value="undergraduate">Undergraduate</option>
                      <option value="graduate">Graduate</option>
                      <option value="continuing">Continuing Studies</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="inq-program" className="mb-1 block text-xs font-bold uppercase">
                      Program Interest
                    </label>
                    <input
                      id="inq-program"
                      type="text"
                      maxLength={120}
                      value={inqProgram}
                      onChange={(e) => setInqProgram(e.target.value)}
                      className="w-full border border-black px-3 py-2 text-sm"
                      placeholder="BFA-SYS or MFA-CA"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="inq-message" className="mb-1 block text-xs font-bold uppercase">
                    Questions or Studio Focus
                  </label>
                  <textarea
                    id="inq-message"
                    rows={3}
                    maxLength={1000}
                    value={inqMessage}
                    onChange={(e) => setInqMessage(e.target.value)}
                    className="w-full border border-black px-3 py-2 text-sm"
                    placeholder="Tell us about your creative focus or portfolio review questions..."
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setInquiryOpen(false)}
                    className="border border-black px-4 py-2 text-xs font-bold uppercase tracking-wider"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={inqSubmitting}
                    className="bg-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-[var(--saic-cyan)] hover:text-black disabled:opacity-60"
                  >
                    {inqSubmitting ? "Submitting..." : "Submit Request"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Image/Video Credits Modal */}
      {creditsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image and Artwork Credits"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-lg border-2 border-black bg-[var(--saic-white)] p-6 text-[var(--saic-black)] shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-black/15 pb-3">
              <h2 className="font-display text-2xl font-extrabold uppercase">
                Image &amp; Studio Credits
              </h2>
              <button
                type="button"
                aria-label="Close credits"
                onClick={() => setCreditsOpen(false)}
                className="p-1.5 hover:bg-black/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="space-y-3 text-sm">
              {imageCredits.map((c) => (
                <li key={c.section} className="border-b border-black/10 pb-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                    {c.section}
                  </p>
                  <p className="font-bold">{c.title}</p>
                  <p className="text-xs text-black/70">{c.attribution}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </SiteActionsContext.Provider>
  );
}
