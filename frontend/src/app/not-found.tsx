import React from "react";
import Link from "next/link";

export default function NotFoundPage() {
  return (
    <div className="flex min-h-[75vh] items-center justify-center bg-[var(--saic-paper)] p-6">
      <div className="w-full max-w-lg border-2 border-black bg-white p-8">
        <p className="text-xs font-bold uppercase tracking-widest text-[var(--saic-magenta)]">
          404 &middot; Archive Entry Missing
        </p>
        <h1 className="mt-2 font-display text-5xl font-extrabold uppercase">
          Page Not Found
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[var(--saic-slate)]">
          The requested exhibition, program, or editorial dispatch does not exist in the
          RisTI Definitive Edition archive.
        </p>
        <div className="mt-6 flex gap-3">
          <Link
            href="/"
            className="bg-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white hover:bg-[var(--saic-yellow)] hover:text-black"
          >
            Back to Homepage
          </Link>
          <Link
            href="/programs"
            className="border border-black px-5 py-2.5 text-xs font-bold uppercase tracking-wider"
          >
            Explore Programs
          </Link>
        </div>
      </div>
    </div>
  );
}
