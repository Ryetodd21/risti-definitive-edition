import React from "react";
import { getProgramsServer, getShellData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { ProgramsExplorer } from "@/components/ProgramsExplorer";

export const dynamic = "force-dynamic";

interface ProgramsPageProps {
  searchParams: Promise<{ level?: string; q?: string }>;
}

export default async function ProgramsPage({ searchParams }: ProgramsPageProps) {
  const sp = await searchParams;
  const initialLevel = sp.level || "all";
  const [shellData, initialPrograms] = await Promise.all([
    getShellData(),
    getProgramsServer(initialLevel === "all" ? "" : initialLevel, sp.q || ""),
  ]);

  return (
    <SiteShell data={shellData} showStickyHeader>
      <section className="border-b border-black bg-[var(--saic-paper)] py-16">
        <div className="saic-container space-y-4">
          <p className="eyebrow-bar text-[var(--saic-cyan)]">Academics</p>
          <h1 className="font-display text-5xl font-extrabold uppercase sm:text-6xl">
            Degrees &amp; Studio Fellowships
          </h1>
          <p className="max-w-2xl text-base text-[var(--saic-slate)]">
            Filter undergraduate, graduate, and continuing studies tracks directly from the
            RisTI Definitive Edition Rust catalog API.
          </p>
        </div>
      </section>

      <section id="support" className="py-14">
        <div className="saic-container">
          <ProgramsExplorer
            key={`${initialLevel}-${sp.q || ""}`}
            initialPrograms={initialPrograms}
            initialLevel={initialLevel}
            initialQuery={sp.q || ""}
          />
        </div>
      </section>
    </SiteShell>
  );
}
