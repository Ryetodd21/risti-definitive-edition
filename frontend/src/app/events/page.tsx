import React from "react";
import Link from "next/link";
import { ArrowRight, Calendar, MapPin } from "lucide-react";
import { getEventsServer, getShellData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { ArtworkFrame } from "@/components/ArtworkFrame";

export const dynamic = "force-dynamic";

interface EventsPageProps {
  searchParams: Promise<{ category?: string }>;
}

export default async function EventsPage({ searchParams }: EventsPageProps) {
  const sp = await searchParams;
  const activeCat = sp.category || "All";
  const [shellData, allEvents] = await Promise.all([
    getShellData(),
    getEventsServer(),
  ]);

  const categories = ["All", ...Array.from(new Set(allEvents.map((e) => e.category)))];
  const filteredEvents =
    activeCat === "All"
      ? allEvents
      : allEvents.filter((e) => e.category.toLowerCase() === activeCat.toLowerCase());

  return (
    <SiteShell data={shellData} showStickyHeader>
      <section className="border-b border-black bg-[var(--saic-marigold)] py-16">
        <div className="saic-container space-y-5">
          <p className="eyebrow-bar">Public Programs</p>
          <h1 className="font-display text-5xl font-extrabold uppercase sm:text-6xl">
            Exhibitions, Lectures &amp; Open Studios
          </h1>
          <div className="flex flex-wrap gap-2 pt-2">
            {categories.map((cat) => (
              <Link
                key={cat}
                href={cat === "All" ? "/events" : `/events?category=${encodeURIComponent(cat)}`}
                className={`border border-black px-4 py-2 text-xs font-bold uppercase tracking-wider ${
                  activeCat === cat
                    ? "bg-black text-white"
                    : "bg-white/75 text-black hover:bg-white"
                }`}
              >
                {cat}
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section className="py-16">
        <div className="saic-container grid gap-6 md:grid-cols-2">
          {filteredEvents.map((ev) => (
            <article
              key={ev.slug}
              className="grid overflow-hidden border-2 border-black bg-white sm:grid-cols-12"
            >
              <div className="aspect-video sm:col-span-5 sm:aspect-auto">
                <ArtworkFrame
                  artKey={ev.art_key}
                  label={ev.title}
                  accent={ev.accent}
                  className="h-full w-full"
                />
              </div>
              <div className="flex flex-col justify-between p-6 sm:col-span-7">
                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                    {ev.category} &middot; {ev.date_label}
                  </p>
                  <h2 className="font-display text-2xl leading-tight font-extrabold uppercase">
                    <Link href={`/events/${ev.slug}`} className="hover:underline">
                      {ev.title}
                    </Link>
                  </h2>
                  <p className="text-sm text-black/80">{ev.summary}</p>
                </div>
                <div className="mt-4 space-y-2 border-t border-black/10 pt-3 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--saic-slate)]">
                    <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                    {ev.time_label}
                  </p>
                  <p className="flex items-center gap-1.5 font-semibold text-[var(--saic-slate)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {ev.location}
                  </p>
                  <Link
                    href={`/events/${ev.slug}`}
                    className="inline-flex items-center gap-1.5 pt-1 font-bold uppercase tracking-wider underline underline-offset-4"
                  >
                    Event Details
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>
    </SiteShell>
  );
}
