"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Pause, Play, Search } from "lucide-react";
import type { HeroData, NavGroup } from "@/lib/types";
import { ArtworkFrame } from "./ArtworkFrame";
import { ActionNavItem, useSiteActions } from "./SiteShell";

interface HeroSectionProps {
  hero: HeroData;
  primaryNav: NavGroup[];
}

export function HeroSection({ hero, primaryNav }: HeroSectionProps) {
  const [motionPaused, setMotionPaused] = useState(false);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const { openSearch, openInquiry } = useSiteActions();

  useEffect(() => {
    if (!activeSubmenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) {
        setActiveSubmenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveSubmenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeSubmenu]);

  return (
    <section
      aria-label="Editorial hero"
      className="relative flex min-h-[78vh] flex-col justify-between overflow-hidden bg-[var(--saic-black)] text-[var(--saic-white)]"
    >
      {/* Kinetic Generative Backdrop */}
      <div className="pointer-events-none absolute inset-0 opacity-80">
        <ArtworkFrame
          artKey={hero.art_key}
          label={hero.ambient_label}
          aspect="hero"
          paused={motionPaused}
          className="h-full w-full"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/45 to-black/35" />
      </div>

      {/* Top Row: Animated Wordmark + Video/Motion Toggle */}
      <div className="saic-container relative z-10 flex items-start justify-between pt-8">
        <div className="inline-flex items-center gap-4">
          <div className="border-2 border-white bg-black/80 px-4 py-2.5 backdrop-blur-xs">
            <span className="font-display text-4xl font-extrabold tracking-tight uppercase sm:text-5xl">
              {hero.wordmark}
            </span>
          </div>
          <div className="hidden sm:block">
            <p className="text-xs font-bold tracking-[0.26em] uppercase text-[var(--saic-yellow)]">
              {hero.edition}
            </p>
            <p className="text-xs font-medium text-white/75">
              Art, Architecture &amp; Systems Institute
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMotionPaused((p) => !p)}
          aria-label={motionPaused ? "Play Background Video" : "Pause Background Video"}
          className="inline-flex items-center gap-2 border border-white/40 bg-black/60 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:border-[var(--saic-yellow)] hover:text-[var(--saic-yellow)]"
        >
          {motionPaused ? (
            <>
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Play Motion</span>
            </>
          ) : (
            <>
              <Pause className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pause Motion</span>
            </>
          )}
        </button>
      </div>

      {/* Center Display Headline & CTAs */}
      <div className="saic-container relative z-10 my-auto py-12">
        <div className="max-w-3xl space-y-5">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">
            School of Visual Systems &amp; Studio Practice
          </p>
          <h1 className="font-display text-5xl leading-[0.95] font-extrabold tracking-tight uppercase sm:text-7xl">
            {hero.headline}
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
            {hero.subtitle}
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href={hero.primary_cta_href}
              className="inline-flex items-center gap-2 bg-[var(--saic-yellow)] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-black transition hover:bg-white"
            >
              {hero.primary_cta_label}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href={hero.secondary_cta_href}
              className="inline-flex items-center gap-2 border border-white bg-black/50 px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-white transition hover:bg-white hover:text-black"
            >
              {hero.secondary_cta_label}
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom-Anchored SAIC Primary Navigation Bar */}
      <div className="relative z-20 border-t border-white/25 bg-black/85 backdrop-blur-sm">
        <div className="saic-container flex items-center justify-between gap-4 py-3">
          <nav
            ref={navRef}
            aria-label="Primary Homepage Navigation"
            className="hidden flex-wrap items-center gap-6 lg:flex"
          >
            {primaryNav.map((group) => {
              const isOpen = activeSubmenu === group.title;
              return (
                <div
                  key={group.title}
                  className="relative"
                  onMouseLeave={() => setActiveSubmenu(null)}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setActiveSubmenu(isOpen ? null : group.title)}
                    onMouseEnter={() => setActiveSubmenu(group.title)}
                    className="inline-flex items-center gap-1 py-1.5 text-xs font-bold uppercase tracking-wider text-white transition hover:text-[var(--saic-cyan)]"
                  >
                    {group.title}
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>

                  {isOpen && (
                    <div className="absolute bottom-full left-0 z-50 mb-3 w-64 border-2 border-black bg-[var(--saic-white)] p-2 text-[var(--saic-black)] shadow-2xl">
                      {group.items.map((item) => (
                        <ActionNavItem
                          key={item.label}
                          item={item}
                          onAfterAction={() => setActiveSubmenu(null)}
                          className="block w-full px-3 py-2 text-left text-xs font-semibold hover:bg-[var(--saic-muted)]"
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          <div className="flex w-full items-center justify-between gap-3 lg:w-auto lg:justify-end">
            <button
              type="button"
              onClick={openSearch}
              className="inline-flex items-center gap-2 border border-white/30 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-white hover:border-[var(--saic-cyan)] hover:text-[var(--saic-cyan)]"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Search Site</span>
            </button>
            <button
              type="button"
              onClick={() => openInquiry()}
              className="bg-[var(--saic-cyan)] px-4 py-2 text-xs font-extrabold uppercase tracking-wider text-black hover:bg-[var(--saic-yellow)]"
            >
              Get Info
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
