"use client";

import React from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-[70vh] items-center justify-center bg-[var(--saic-paper)] p-6">
      <div className="w-full max-w-lg border-2 border-black bg-white p-8 shadow-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-vermilion)]">
          Service Interrupted
        </p>
        <h1 className="mt-2 font-display text-4xl font-extrabold uppercase">
          Unable to Load Studio Data
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--saic-slate)]">
          {error.message ||
            "Ensure the RisTI Definitive Edition Rust API server is running on port 8080."}
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={reset}
            className="bg-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-[var(--saic-cyan)] hover:text-black"
          >
            Retry Request
          </button>
          <Link
            href="/"
            className="border border-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            Return Home
          </Link>
        </div>
      </div>
    </div>
  );
}
