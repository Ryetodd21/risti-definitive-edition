"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Calendar, MapPin } from "lucide-react";
import type { EventItem, NewsItem } from "@/lib/types";
import { ArtworkFrame } from "./ArtworkFrame";

interface EventsAndNewsProps {
  events: EventItem[];
  news: NewsItem[];
}

export function EventsAndNews({ events, news }: EventsAndNewsProps) {
  const categories = ["All", ...Array.from(new Set(events.map((e) => e.category)))];
  const [selectedCategory, setSelectedCategory] = useState("All");

  const visibleEvents =
    selectedCategory === "All"
      ? events
      : events.filter((e) => e.category === selectedCategory);

  return (
    <>
      {/* Marigold Upcoming Events Band (SAIC cc--featured-events color-marigold) */}
      <section
        aria-labelledby="events-heading"
        className="bg-[var(--saic-marigold)] py-20 text-[var(--saic-black)]"
      >
        <div className="saic-container">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
            <div className="space-y-3">
              <p className="eyebrow-bar">Public Calendar</p>
              <h2
                id="events-heading"
                className="font-display text-4xl font-extrabold uppercase sm:text-6xl"
              >
                Upcoming Events
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`border border-black px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider transition ${
                    selectedCategory === cat
                      ? "bg-black text-white"
                      : "bg-white/60 text-black hover:bg-white"
                  }`}
                >
                  {cat}
                </button>
              ))}
              <Link
                href="/events"
                className="ml-2 inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider underline underline-offset-4"
              >
                All Events
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
            {visibleEvents.map((ev) => (
              <article
                key={ev.slug}
                className="flex flex-col justify-between border-2 border-black bg-[var(--saic-white)] p-5"
              >
                <div className="space-y-3">
                  <div className="aspect-video overflow-hidden">
                    <ArtworkFrame
                      artKey={ev.art_key}
                      label={ev.title}
                      accent={ev.accent}
                      className="h-full w-full"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
                    <span>{ev.category}</span>
                    <span className="inline-flex items-center gap-1 text-black">
                      <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                      {ev.date_label}
                    </span>
                  </div>
                  <h3 className="font-display text-2xl leading-tight font-extrabold uppercase">
                    <Link href={`/events/${ev.slug}`} className="hover:underline">
                      {ev.title}
                    </Link>
                  </h3>
                  <p className="text-sm leading-relaxed text-black/75">
                    {ev.summary}
                  </p>
                </div>

                <div className="mt-5 space-y-2 border-t border-black/15 pt-3 text-xs">
                  <p className="inline-flex items-center gap-1.5 font-semibold text-[var(--saic-slate)]">
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    {ev.location}
                  </p>
                  <div>
                    <Link
                      href={`/events/${ev.slug}`}
                      className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-vermilion)]"
                    >
                      Event Details
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Latest News Three-Up (SAIC cc--news-cards-three-up) */}
      <section
        aria-labelledby="news-heading"
        className="bg-[var(--saic-white)] py-20 text-[var(--saic-black)]"
      >
        <div className="saic-container">
          <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-3">
              <p className="eyebrow-bar text-[var(--saic-magenta)]">Dispatches</p>
              <h2
                id="news-heading"
                className="font-display text-4xl font-extrabold uppercase sm:text-5xl"
              >
                Latest News
              </h2>
            </div>
            <Link
              href="/news"
              className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-cyan)]"
            >
              Read more
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="grid gap-8 md:grid-cols-3">
            {news.map((item) => (
              <article key={item.slug} className="group flex flex-col justify-between">
                <div className="space-y-3">
                  <Link href={`/news/${item.slug}`} className="block aspect-video overflow-hidden border border-black/15">
                    <ArtworkFrame
                      artKey={item.art_key}
                      label={item.title}
                      accent={item.accent}
                      className="h-full w-full transition duration-500 group-hover:scale-[1.03]"
                    />
                  </Link>
                  <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-slate)]">
                    {item.category} &middot; {item.published_at}
                  </p>
                  <h3 className="font-display text-2xl leading-tight font-extrabold uppercase">
                    <Link href={`/news/${item.slug}`} className="hover:underline">
                      {item.title}
                    </Link>
                  </h3>
                  <p className="text-sm leading-relaxed text-black/75">
                    {item.summary}
                  </p>
                </div>

                <Link
                  href={`/news/${item.slug}`}
                  className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-magenta)]"
                >
                  Read Article
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Social Media Promo Strip (SAIC cc--social-media-promo) */}
      <section className="border-t border-[var(--saic-border)] bg-[var(--saic-muted)] py-12">
        <div className="saic-container flex flex-wrap items-center justify-between gap-6">
          <div>
            <h2 className="font-display text-3xl font-extrabold uppercase">Follow Us</h2>
            <p className="text-sm text-[var(--saic-slate)]">
              Daily studio critiques, open foundry reels, and student exhibition dispatches.
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-bold uppercase tracking-wider">
            <Link href="/news" className="border border-black bg-white px-4 py-2.5 hover:bg-black hover:text-white">
              Instagram Dispatch
            </Link>
            <Link href="/events" className="border border-black bg-white px-4 py-2.5 hover:bg-black hover:text-white">
              YouTube Studios
            </Link>
            <Link href="/programs" className="border border-black bg-white px-4 py-2.5 hover:bg-black hover:text-white">
              Alumni LinkedIn
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
