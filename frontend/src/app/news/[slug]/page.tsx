import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getNewsArticleServer, getShellData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { ArtworkFrame } from "@/components/ArtworkFrame";

export const dynamic = "force-dynamic";

interface NewsDetailProps {
  params: Promise<{ slug: string }>;
}

export default async function NewsDetailPage({ params }: NewsDetailProps) {
  const { slug } = await params;
  const [shellData, article] = await Promise.all([
    getShellData(),
    getNewsArticleServer(slug),
  ]);

  if (!article) {
    notFound();
  }

  return (
    <SiteShell data={shellData} showStickyHeader>
      <article className="py-14">
        <div className="saic-container max-w-4xl space-y-8">
          <Link
            href="/news"
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider hover:text-[var(--saic-magenta)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to News &amp; Stories
          </Link>

          <header className="space-y-4 border-b border-black pb-6">
            <span
              className="inline-block px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-black"
              style={{ backgroundColor: article.accent }}
            >
              {article.category}
            </span>
            <h1 className="font-display text-4xl leading-none font-extrabold uppercase sm:text-6xl">
              {article.title}
            </h1>
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
              {article.published_at} &middot; By {article.author} &middot; {article.read_time}
            </p>
          </header>

          <div className="aspect-video overflow-hidden border border-black">
            <ArtworkFrame
              artKey={article.art_key}
              label={article.title}
              accent={article.accent}
              className="h-full w-full"
            />
          </div>

          <p className="text-xl font-semibold leading-relaxed text-black">
            {article.summary}
          </p>

          <div className="space-y-5 text-base leading-relaxed text-black/85">
            {article.body.map((para, idx) => (
              <p key={idx}>{para}</p>
            ))}
          </div>
        </div>
      </article>
    </SiteShell>
  );
}
