"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { MagazineExplorer } from "@/lib/types";
import { ArtworkFrame } from "./ArtworkFrame";

interface MediaExplorerProps {
  magazine: MagazineExplorer;
}

export function MediaExplorer({ magazine }: MediaExplorerProps) {
  const [selectedId, setSelectedId] = useState(magazine.tabs[0]?.id || "");
  const activeTab =
    magazine.tabs.find((t) => t.id === selectedId) || magazine.tabs[0];

  return (
    <section
      id="magazine"
      aria-labelledby="magazine-heading"
      className="bg-[var(--saic-white)] py-20 text-[var(--saic-black)]"
    >
      <div className="saic-container space-y-12">
        <div className="grid gap-8 border-b border-black pb-10 lg:grid-cols-12 lg:items-end">
          <div className="space-y-3 lg:col-span-7">
            <p className="eyebrow-bar text-[var(--saic-cyan)]">Editorial Journal</p>
            <h2
              id="magazine-heading"
              className="font-display text-4xl font-extrabold uppercase sm:text-6xl"
            >
              {magazine.heading}
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-[var(--saic-slate)] lg:col-span-5 sm:text-base">
            {magazine.intro}
          </p>
        </div>

        {/* Interactive 5-Tab Magazine Explorer (SAIC cc--media-explorer-tabbed-carousel) */}
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
              Explore Stories
            </p>
            <div role="tablist" aria-label="Magazine issue chapters" className="divide-y divide-black/15 border-y border-black">
              {magazine.tabs.map((tab, idx) => {
                const selected = tab.id === activeTab?.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    aria-controls={`panel-${tab.id}`}
                    id={`tab-${tab.id}`}
                    onClick={() => setSelectedId(tab.id)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-4 text-left text-sm font-bold transition ${
                      selected
                        ? "bg-black text-white"
                        : "bg-white text-black hover:bg-[var(--saic-muted)]"
                    }`}
                  >
                    <span>
                      <span className="mr-2 font-mono text-xs opacity-65">
                        0{idx + 1}
                      </span>
                      {tab.tab_title}
                    </span>
                    <ArrowRight
                      className={`h-4 w-4 shrink-0 transition ${
                        selected ? "text-[var(--saic-yellow)]" : "opacity-40"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {activeTab && (
            <div
              role="tabpanel"
              id={`panel-${activeTab.id}`}
              aria-labelledby={`tab-${activeTab.id}`}
              className="grid overflow-hidden border border-black bg-[var(--saic-paper)] lg:col-span-8 md:grid-cols-12"
            >
              <div className="aspect-[4/3] md:col-span-6 md:aspect-auto">
                <ArtworkFrame
                  artKey={activeTab.art_key}
                  label={activeTab.headline}
                  accent={activeTab.accent}
                  className="h-full w-full"
                />
              </div>
              <div className="flex flex-col justify-between p-7 md:col-span-6">
                <div className="space-y-3">
                  <span
                    className="inline-block px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider text-black"
                    style={{ backgroundColor: activeTab.accent }}
                  >
                    {activeTab.category}
                  </span>
                  <h3 className="font-display text-3xl leading-tight font-extrabold uppercase">
                    {activeTab.headline}
                  </h3>
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--saic-slate)]">
                    By {activeTab.author}
                  </p>
                  <p className="text-sm leading-relaxed text-black/80">
                    {activeTab.excerpt}
                  </p>
                </div>

                <Link
                  href={activeTab.href}
                  className="mt-6 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-vermilion)]"
                >
                  Read Full Essay
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* 3-Up Promo Strip (Spring 2026 / Fall 2025 / Monograph) */}
        <div className="grid gap-6 pt-4 md:grid-cols-3">
          {magazine.back_issues.map((issue) => (
            <article
              key={issue.id}
              className="flex flex-col justify-between border border-black/15 bg-[var(--saic-paper)] p-6 transition hover:border-black"
            >
              <div className="space-y-3">
                <div className="aspect-video overflow-hidden">
                  <ArtworkFrame
                    artKey={issue.art_key}
                    label={issue.issue_label}
                    className="h-full w-full"
                  />
                </div>
                <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
                  {issue.issue_label}
                </p>
                <h3 className="font-display text-2xl font-extrabold uppercase">
                  {issue.title}
                </h3>
                <p className="text-sm leading-relaxed text-black/75">
                  {issue.summary}
                </p>
              </div>
              <Link
                href={issue.href}
                className="mt-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-cyan)]"
              >
                Explore Issue
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
