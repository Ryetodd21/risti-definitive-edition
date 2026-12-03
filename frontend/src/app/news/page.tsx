import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getNewsServer, getShellData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { ArtworkFrame } from "@/components/ArtworkFrame";

export const dynamic = "force-dynamic";

interface NewsPageProps {
  searchParams: Promise<{ category?: string }>;
}

export default async function NewsPage({ searchParams }: NewsPageProps) {
  const sp = await searchParams;
  const activeCat = sp.category || "All";
  const [shellData, allNews] = await Promise.all([
    getShellData(),
    getNewsServer(),
  ]);

  const categories = ["All", ...Array.from(new Set(allNews.map((n) => n.category)))];
  const filteredNews =
    activeCat === "All"
      ? allNews
      : allNews.filter((n) => n.category.toLowerCase() === activeCat.toLowerCase());

  return (
    <SiteShell data={shellData} showStickyHeader>
      <section className="border-b border-black bg-[var(--saic-paper)] py-16">
        <div className="saic-container space-y-5">
          <p className="eyebrow-bar text-[var(--saic-magenta)]">Dispatches &amp; Press</p>
          <h1 className="font-display text-5xl font-extrabold uppercase sm:text-6xl">
            News &amp; Editorial Stories
          </h1>
          <div className="flex flex-wrap gap-2 pt-2">
            {categories.map((cat) => (
              <Link
                key={cat}
                href={cat === "All" ? "/news" : `/news?category=${encodeURIComponent(cat)}`}
                className={`border border-black px-4 py-2 text-xs font-bold uppercase tracking-wider ${
                  activeCat === cat
                    ? "bg-black text-white"
                    : "bg-white text-black hover:bg-[var(--saic-muted)]"
                }`}
              >
                {cat}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16">
        <div className="saic-container grid gap-8 md:grid-cols-3">
          {filteredNews.map((item) => (
            <article
              key={item.slug}
              className="flex flex-col justify-between border border-black/15 bg-white p-6 transition hover:border-black"
            >
              <div className="space-y-3">
                <Link href={`/news/${item.slug}`} className="block aspect-video overflow-hidden">
                  <ArtworkFrame
                    artKey={item.art_key}
                    label={item.title}
                    accent={item.accent}
                    className="h-full w-full"
                  />
                </Link>
                <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
                  {item.category} &middot; {item.published_at}
                </p>
                <h2 className="font-display text-2xl leading-tight font-extrabold uppercase">
                  <Link href={`/news/${item.slug}`} className="hover:underline">
                    {item.title}
                  </Link>
                </h2>
                <p className="text-sm leading-relaxed text-black/75">
                  {item.summary}
                </p>
              </div>
              <Link
                href={`/news/${item.slug}`}
                className="mt-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider underline underline-offset-4"
              >
                Read Full Story
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}
