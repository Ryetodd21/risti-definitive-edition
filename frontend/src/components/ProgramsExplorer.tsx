"use client";

import React, { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import type { ProgramItem } from "@/lib/types";
import { filterProgramsClient } from "@/lib/api";
import { useSiteActions } from "./SiteShell";

interface ProgramsExplorerProps {
  initialPrograms: ProgramItem[];
  initialLevel?: string;
  initialQuery?: string;
}

const LEVELS = [
  { id: "all", label: "All Programs" },
  { id: "undergraduate", label: "Undergraduate" },
  { id: "graduate", label: "Graduate" },
  { id: "continuing", label: "Youth & Continuing" },
];

export function ProgramsExplorer({
  initialPrograms,
  initialLevel = "all",
  initialQuery = "",
}: ProgramsExplorerProps) {
  const [level, setLevel] = useState(
    LEVELS.some((l) => l.id === initialLevel) ? initialLevel : "all",
  );
  const [query, setQuery] = useState(initialQuery);
  const [programs, setPrograms] = useState<ProgramItem[]>(initialPrograms);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const didMount = useRef(false);
  const { openInquiry } = useSiteActions();

  useEffect(() => {
    if (!didMount.current) {
      didMount.current = true;
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await filterProgramsClient(level, query);
        if (!cancelled) setPrograms(res);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Unable to filter programs.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [level, query]);

  return (
    <div className="space-y-8">
      {/* Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-y border-black py-5">
        <div className="flex flex-wrap gap-2">
          {LEVELS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setLevel(item.id)}
              className={`border border-black px-4 py-2 text-xs font-bold uppercase tracking-wider transition ${
                level === item.id
                  ? "bg-black text-white"
                  : "bg-white text-black hover:bg-[var(--saic-muted)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--saic-slate)]"
            aria-hidden="true"
          />
          <label htmlFor="program-filter-search" className="sr-only">
            Filter programs by title or department
          </label>
          <input
            id="program-filter-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by title, BFA, MFA, architecture..."
            className="w-full border border-black bg-white py-2 pr-3 pl-9 text-sm"
          />
        </div>
      </div>

      {error && (
        <p className="border border-[var(--saic-vermilion)] bg-red-50 p-4 text-sm font-semibold text-[var(--saic-vermilion)]">
          {error}
        </p>
      )}

      {loading && (
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
          Refreshing academic catalog...
        </p>
      )}

      {programs.length === 0 && !loading ? (
        <div className="border border-black/20 bg-[var(--saic-paper)] p-10 text-center">
          <p className="font-display text-2xl font-extrabold uppercase">
            No matching programs
          </p>
          <p className="mt-2 text-sm text-[var(--saic-slate)]">
            Try clearing your search keyword or switching study levels.
          </p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {programs.map((prog) => (
            <article
              key={prog.slug}
              className="flex flex-col justify-between border-2 border-black bg-white p-7"
            >
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider text-black"
                    style={{ backgroundColor: prog.accent }}
                  >
                    {prog.code} &middot; {prog.degree}
                  </span>
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                    {prog.duration} &middot; {prog.format}
                  </span>
                </div>

                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
                    {prog.department}
                  </p>
                  <h2 className="mt-1 font-display text-3xl leading-tight font-extrabold uppercase">
                    {prog.title}
                  </h2>
                </div>

                <p className="text-sm leading-relaxed text-black/80">
                  {prog.summary}
                </p>

                <ul className="space-y-1.5 border-t border-black/10 pt-3 text-xs text-black/80">
                  {prog.highlights.map((h) => (
                    <li key={h} className="flex items-start gap-2">
                      <span
                        aria-hidden="true"
                        className="mt-1.5 inline-block h-1.5 w-1.5 shrink-0 bg-black"
                      />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex items-center justify-between border-t border-black/15 pt-4">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                  Level: {prog.level}
                </span>
                <button
                  type="button"
                  onClick={() => openInquiry(prog.code)}
                  className="bg-black px-4 py-2 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-[var(--saic-cyan)] hover:text-black"
                >
                  Request Prospectus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
