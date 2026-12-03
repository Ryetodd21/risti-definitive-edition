"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { CarouselSection } from "@/lib/types";
import { ArtworkFrame } from "./ArtworkFrame";

interface CardCarouselProps {
  section: CarouselSection;
  dark?: boolean;
}

export function CardCarousel({ section, dark = false }: CardCarouselProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const total = section.cards.length;
  const [activeIndex, setActiveIndex] = useState(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(total <= 1);

  const getStepWidth = (el: HTMLDivElement) => {
    const firstCard = el.firstElementChild as HTMLElement | null;
    return firstCard ? firstCard.getBoundingClientRect().width + 24 : 324;
  };

  const syncScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el || total === 0) return;
    const start = el.scrollLeft <= 2;
    const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
    const cardStep = getStepWidth(el);
    const idx = end
      ? total - 1
      : Math.min(total - 1, Math.max(0, Math.round(el.scrollLeft / cardStep)));
    setAtStart(start);
    setAtEnd(end);
    setActiveIndex(idx);
  }, [total]);

  useEffect(() => {
    const frame = requestAnimationFrame(syncScroll);
    window.addEventListener("resize", syncScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", syncScroll);
    };
  }, [syncScroll]);

  const step = (delta: number) => {
    const el = trackRef.current;
    if (!el || total === 0) return;
    const cardStep = getStepWidth(el);
    el.scrollBy({ left: delta * cardStep, behavior: "smooth" });
  };

  return (
    <section
      id={section.id}
      aria-labelledby={`${section.id}-heading`}
      className={
        dark
          ? "bg-[var(--saic-black)] py-20 text-[var(--saic-white)]"
          : "border-y border-[var(--saic-border)] bg-[var(--saic-paper)] py-20 text-[var(--saic-black)]"
      }
    >
      <div className="saic-container">
        <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl space-y-3">
            <p
              className={`eyebrow-bar ${
                dark ? "text-[var(--saic-cyan)]" : "text-[var(--saic-vermilion)]"
              }`}
            >
              {section.eyebrow}
            </p>
            <h2
              id={`${section.id}-heading`}
              className="font-display text-4xl font-extrabold uppercase sm:text-5xl"
            >
              {section.heading}
            </h2>
            <p className={dark ? "text-white/80" : "text-[var(--saic-slate)]"}>
              {section.description}
            </p>
            {section.cta_label && section.cta_href && (
              <Link
                href={section.cta_href}
                className="inline-flex items-center gap-2 pt-1 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:opacity-75"
              >
                {section.cta_label}
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-bold tracking-widest uppercase tabular-nums opacity-75">
              {total === 0 ? 0 : activeIndex + 1} / {total}
            </span>
            <button
              type="button"
              aria-label="Previous slide"
              disabled={atStart}
              onClick={() => step(-1)}
              className={`border p-2.5 transition disabled:opacity-35 ${
                dark
                  ? "border-white/40 hover:border-[var(--saic-yellow)] hover:text-[var(--saic-yellow)]"
                  : "border-black hover:bg-black hover:text-white"
              }`}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label="Next slide"
              disabled={atEnd}
              onClick={() => step(1)}
              className={`border p-2.5 transition disabled:opacity-35 ${
                dark
                  ? "border-white/40 hover:border-[var(--saic-yellow)] hover:text-[var(--saic-yellow)]"
                  : "border-black hover:bg-black hover:text-white"
              }`}
            >
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div
          ref={trackRef}
          onScroll={syncScroll}
          className="flex snap-x snap-mandatory gap-6 overflow-x-auto pb-4"
        >
          {section.cards.map((card) => (
            <article
              key={card.id}
              className={`group flex w-[85%] shrink-0 snap-start flex-col border sm:w-[46%] lg:w-[31%] ${
                dark
                  ? "border-white/20 bg-[#141718] text-white"
                  : "border-black/15 bg-white text-black"
              }`}
            >
              <div className="aspect-video overflow-hidden">
                <ArtworkFrame
                  artKey={card.art_key}
                  label={card.title}
                  accent={card.accent}
                  className="h-full w-full transition duration-500 group-hover:scale-[1.03]"
                />
              </div>
              <div className="flex flex-1 flex-col justify-between p-6">
                <div>
                  <p
                    className="mb-2 text-xs font-bold uppercase tracking-widest"
                    style={{ color: card.accent }}
                  >
                    {card.eyebrow}
                  </p>
                  <h3 className="font-display text-2xl font-extrabold uppercase">
                    {card.title}
                  </h3>
                  <p
                    className={`mt-2 text-sm leading-relaxed ${
                      dark ? "text-white/75" : "text-[var(--saic-slate)]"
                    }`}
                  >
                    {card.summary}
                  </p>
                </div>
                <Link
                  href={card.href}
                  className="mt-5 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider underline underline-offset-4 hover:text-[var(--saic-cyan)]"
                >
                  Read Story
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
