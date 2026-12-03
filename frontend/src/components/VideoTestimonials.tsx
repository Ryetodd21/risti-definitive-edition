"use client";

import React, { useEffect, useState } from "react";
import { Play, X } from "lucide-react";
import type { VideoTestimonial } from "@/lib/types";
import { ArtworkFrame } from "./ArtworkFrame";

interface VideoTestimonialsProps {
  items: VideoTestimonial[];
}

export function VideoTestimonials({ items }: VideoTestimonialsProps) {
  const [active, setActive] = useState<VideoTestimonial | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <section
      id="testimonials"
      aria-labelledby="testimonials-heading"
      className="bg-[var(--saic-white)] py-20 text-[var(--saic-black)]"
    >
      <div className="saic-container">
        <div className="mb-10 max-w-2xl space-y-3">
          <p className="eyebrow-bar text-[var(--saic-magenta)]">Student Voices</p>
          <h2
            id="testimonials-heading"
            className="font-display text-4xl font-extrabold uppercase sm:text-5xl"
          >
            Why RisTI?
          </h2>
          <p className="text-[var(--saic-slate)]">
            Hear how fellows combine studio fabrication, archive research, and urban life.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {items.map((item) => (
            <article
              key={item.id}
              className="group relative overflow-hidden border border-black bg-black text-white"
            >
              <div className="aspect-[9/14] w-full">
                <ArtworkFrame
                  artKey={item.art_key}
                  label={`${item.name}, ${item.discipline}`}
                  accent={item.accent}
                  aspect="portrait"
                  className="h-full w-full transition duration-500 group-hover:scale-[1.03]"
                />
              </div>
              <div className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black via-black/35 to-transparent p-6">
                <div className="flex items-center justify-between">
                  <span className="bg-black/75 px-2.5 py-1 text-[11px] font-bold tracking-widest uppercase">
                    {item.duration}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActive(item)}
                    aria-label={`Play Video for ${item.name}`}
                    className="inline-flex h-12 w-12 items-center justify-center rounded-full border-2 border-white bg-black/75 text-white transition hover:scale-105 hover:border-[var(--saic-yellow)] hover:bg-[var(--saic-yellow)] hover:text-black"
                  >
                    <Play className="ml-0.5 h-5 w-5" aria-hidden="true" />
                  </button>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-yellow)]">
                    {item.discipline}
                  </p>
                  <h3 className="font-display text-3xl font-extrabold uppercase">
                    {item.name}
                  </h3>
                  <p className="text-sm leading-relaxed text-white/90">{item.quote}</p>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>

      {/* Video Story Modal */}
      {active && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Studio spotlight: ${active.name}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-xl border-2 border-white bg-[#101214] text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/15 px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--saic-cyan)]">
                  {active.discipline} &middot; {active.duration}
                </p>
                <h3 className="font-display text-2xl font-extrabold uppercase">
                  {active.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close video spotlight"
                onClick={() => setActive(null)}
                className="p-1.5 hover:bg-white/15"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="aspect-video w-full border-b border-white/15">
              <ArtworkFrame
                artKey={active.art_key}
                label={active.name}
                accent={active.accent}
                aspect="hero"
                className="h-full w-full"
              />
            </div>
            <div className="space-y-3 p-6">
              <blockquote className="text-lg font-bold leading-snug text-[var(--saic-yellow)]">
                {active.quote}
              </blockquote>
              <p className="text-sm leading-relaxed text-white/85">{active.full_story}</p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
