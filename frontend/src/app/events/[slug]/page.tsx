import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Calendar, Clock, MapPin } from "lucide-react";
import { getEventDetailServer, getShellData } from "@/lib/api";
import { SiteShell } from "@/components/SiteShell";
import { ArtworkFrame } from "@/components/ArtworkFrame";

export const dynamic = "force-dynamic";

interface EventDetailProps {
  params: Promise<{ slug: string }>;
}

export default async function EventDetailPage({ params }: EventDetailProps) {
  const { slug } = await params;
  const [shellData, event] = await Promise.all([
    getShellData(),
    getEventDetailServer(slug),
  ]);

  if (!event) {
    notFound();
  }

  return (
    <SiteShell data={shellData} showStickyHeader>
      <article className="py-14">
        <div className="saic-container max-w-4xl space-y-8">
          <Link
            href="/events"
            className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider hover:text-[var(--saic-marigold)]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Public Calendar
          </Link>

          <header className="space-y-4 border-b border-black pb-6">
            <span
              className="inline-block px-3 py-1 text-xs font-extrabold uppercase tracking-wider text-black"
              style={{ backgroundColor: event.accent }}
            >
              {event.category}
            </span>
            <h1 className="font-display text-4xl leading-none font-extrabold uppercase sm:text-6xl">
              {event.title}
            </h1>
            <div className="flex flex-wrap gap-5 pt-2 text-xs font-bold uppercase tracking-wider text-[var(--saic-slate)]">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-black" aria-hidden="true" />
                {event.date_label}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-black" aria-hidden="true" />
                {event.time_label}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-black" aria-hidden="true" />
                {event.location}
              </span>
            </div>
          </header>

          <div className="aspect-video overflow-hidden border border-black">
            <ArtworkFrame
              artKey={event.art_key}
              label={event.title}
              accent={event.accent}
              className="h-full w-full"
            />
          </div>

          <div className="space-y-5">
            <p className="text-xl font-semibold leading-relaxed text-black">
              {event.summary}
            </p>
            <p className="text-base leading-relaxed text-black/85">
              {event.description}
            </p>
            <div className="border-2 border-black bg-[var(--saic-yellow)] p-5 text-sm font-semibold">
              {event.rsvp_note}
            </div>
          </div>
        </div>
      </article>
    </SiteShell>
  );
}
