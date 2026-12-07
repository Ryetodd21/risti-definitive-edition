"use client";

import { useEffect, useState } from "react";
import { fetchAuthorizedBlob } from "@/lib/elearning-api";

export default function AuthImage({
  url,
  token,
  alt,
  className = "",
}: {
  url: string;
  token: string;
  alt: string;
  className?: string;
}) {
  const [src, setSrc] = useState<string>("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl = "";
    fetchAuthorizedBlob(url, token)
      .then(({ blob }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
        setFailed(false);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, token]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center border border-black/20 bg-neutral-100 p-4 text-xs text-neutral-600 ${className}`}>
        Gagal memuat pratinjau gambar.
      </div>
    );
  }
  if (!src) {
    return (
      <div className={`flex items-center justify-center border border-black/15 bg-neutral-50 p-4 text-xs text-neutral-500 ${className}`}>
        Memuat gambar…
      </div>
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} className={className} />;
}
