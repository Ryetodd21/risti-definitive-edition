import React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getHomepageData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { HeroSection } from "@/components/HeroSection";
import { CardCarousel } from "@/components/CardCarousel";
import { VideoTestimonials } from "@/components/VideoTestimonials";
import { MediaExplorer } from "@/components/MediaExplorer";
import { EventsAndNews } from "@/components/EventsAndNews";
import { ArtworkFrame } from "@/components/ArtworkFrame";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const data = await getHomepageData();

  return (
    <SiteShell data={data} showStickyHeader={false}>
      {/* Section 3: Fullscreen Editorial Hero + Primary Nav (SAIC cc--hp-hero) */}
      <HeroSection hero={data.hero} primaryNav={data.primary_nav} />

      {/* Section 4: Three-Column Deadline & Announcement Cards (SAIC cc--three-col-links) */}
      <section
        id="deadlines"
        aria-label="Key deadlines and announcements"
        className="border-b border-[var(--saic-border)] bg-[var(--saic-white)] py-16"
      >
        <div className="saic-container grid gap-6 md:grid-cols-3">
          {data.announcements.map((card) => (
            <article
              key={card.id}
              className="flex flex-col justify-between border-2 border-black bg-[var(--saic-paper)] p-6 transition hover:-translate-y-0.5"
            >
              <div className="space-y-4">
                <div className="aspect-[16/7] overflow-hidden border border-black/10">
                  <ArtworkFrame
                    artKey={card.art_key}
                    label={card.title}
                    accent={card.accent}
                    className="h-full w-full"
                  />
                </div>
                <span
                  className="inline-block px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-widest text-black"
                  style={{ backgroundColor: card.accent }}
                >
                  {card.badge}
                </span>
                <h2 className="font-display text-2xl leading-tight font-extrabold uppercase">
                  {card.title}
                </h2>
                <p className="text-sm leading-relaxed text-[var(--saic-slate)]">
                  {card.summary}
                </p>
              </div>
              <Link
                href={card.cta_href}
                className="mt-5 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-vermilion)]"
              >
                {card.cta_label}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </section>

      {/* Section 5: Full-Width CTA + #2 Ranking Accolade (SAIC cc--full-width-cta) */}
      <section
        id="accolades"
        aria-labelledby="cta-spotlight-heading"
        className="bg-[var(--saic-white)] py-20"
      >
        <div className="saic-container grid gap-12 lg:grid-cols-12 lg:items-center">
          <div className="space-y-6 lg:col-span-7">
            <p className="eyebrow-bar text-[var(--saic-cyan)]">Academic Studio</p>
            <h2
              id="cta-spotlight-heading"
              className="font-display text-5xl leading-[0.95] font-extrabold uppercase sm:text-7xl"
            >
              {data.cta_spotlight.heading}
            </h2>
            <p className="max-w-xl text-base leading-relaxed text-[var(--saic-slate)] sm:text-lg">
              {data.cta_spotlight.lead}
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <span className="text-xs font-extrabold uppercase tracking-widest text-black">
                {data.cta_spotlight.explore_label}
              </span>
              {data.cta_spotlight.actions.map((act, idx) => (
                <Link
                  key={act.label}
                  href={act.href}
                  className={
                    idx === 0
                      ? "bg-black px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-white transition hover:bg-[var(--saic-cyan)] hover:text-black"
                      : "border-2 border-black px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-black transition hover:bg-black hover:text-white"
                  }
                >
                  {act.label}
                </Link>
              ))}
            </div>
          </div>

          <div className="border-2 border-black bg-[var(--saic-yellow)] p-8 lg:col-span-5">
            <div className="flex items-baseline gap-4 border-b-2 border-black pb-4">
              <span className="font-display text-7xl font-black leading-none">
                {data.cta_spotlight.rank_number}
              </span>
              <div>
                <h3 className="font-display text-2xl font-extrabold uppercase">
                  {data.cta_spotlight.rank_title}
                </h3>
                <p className="text-xs font-semibold uppercase tracking-wider">
                  {data.cta_spotlight.rank_source}
                </p>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed">
              {data.cta_spotlight.rank_context}
            </p>
            <Link
              href={data.cta_spotlight.rank_link_href}
              className="mt-5 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider underline underline-offset-4"
            >
              {data.cta_spotlight.rank_link_label}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Section 6: Full-Width Campus Media & Text (SAIC cc--full-width-media-and-text) */}
      <section
        id="campus"
        aria-labelledby="campus-feature-heading"
        className="border-y border-black bg-[var(--saic-black)] text-[var(--saic-white)]"
      >
        <div className="grid lg:grid-cols-12">
          <div className="aspect-[16/10] lg:col-span-7 lg:aspect-auto lg:min-h-[420px]">
            <ArtworkFrame
              artKey={data.campus_feature.art_key}
              label={data.campus_feature.image_alt}
              accent="#00B0AB"
              className="h-full w-full"
            />
          </div>
          <div className="flex flex-col justify-center space-y-5 p-8 sm:p-14 lg:col-span-5">
            <p className="eyebrow-bar text-[var(--saic-teal)]">
              {data.campus_feature.eyebrow}
            </p>
            <h2
              id="campus-feature-heading"
              className="font-display text-4xl font-extrabold uppercase sm:text-5xl"
            >
              {data.campus_feature.heading}
            </h2>
            <p className="text-sm leading-relaxed text-white/80 sm:text-base">
              {data.campus_feature.body}
            </p>
            <div className="pt-2">
              <Link
                href={data.campus_feature.cta_href}
                className="inline-flex items-center gap-2 bg-[var(--saic-teal)] px-6 py-3 text-xs font-extrabold uppercase tracking-wider text-black transition hover:bg-[var(--saic-yellow)]"
              >
                {data.campus_feature.cta_label}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Heritage Carousel (160 Years in the Making) */}
      <CardCarousel section={data.heritage_carousel} />

      {/* Section 8: Video Testimonials (9:16 Portrait Cards + Modal) */}
      <VideoTestimonials items={data.video_testimonials} />

      {/* Section 9: Careers & Practice Carousel */}
      <CardCarousel section={data.careers_carousel} dark />

      {/* Section 10: Interactive 5-Tab Magazine Explorer */}
      <MediaExplorer magazine={data.magazine_explorer} />

      {/* Sections 11-13: Marigold Upcoming Events, Latest News 3-up & Follow Us */}
      <EventsAndNews events={data.featured_events} news={data.latest_news} />
    </SiteShell>
  );
}
