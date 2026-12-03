import React, { useId } from "react";

interface ArtworkFrameProps {
  artKey: string;
  label: string;
  accent?: string;
  className?: string;
  aspect?: "hero" | "landscape" | "portrait" | "square";
  paused?: boolean;
}

const PALETTE = [
  "#00A1CA",
  "#F7DC05",
  "#EC0B88",
  "#00B0AB",
  "#F99D1E",
  "#EF4123",
  "#E1E327",
  "#FF7175",
];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function ArtworkFrame({
  artKey,
  label,
  accent,
  className = "",
  aspect = "landscape",
  paused = false,
}: ArtworkFrameProps) {
  const seed = hashSeed(artKey);
  const c1 = accent || PALETTE[seed % PALETTE.length];
  const c2 = PALETTE[(seed >> 3) % PALETTE.length];
  const c3 = PALETTE[(seed >> 6) % PALETTE.length];
  const shiftX = (seed % 140) + 40;
  const shiftY = ((seed >> 4) % 90) + 30;
  const radius = 60 + (seed % 95);
  const rotation = (seed % 5) * 15 - 30;

  const uid = useId();
  const patternId = `grid-${seed}-${uid.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const isPortrait = aspect === "portrait";
  const vbWidth = isPortrait ? 360 : 800;
  const vbHeight = isPortrait ? 640 : 450;

  return (
    <div
      role="img"
      aria-label={label}
      className={`relative overflow-hidden bg-[#111314] ${className}`}
    >
      <svg
        viewBox={`0 0 ${vbWidth} ${vbHeight}`}
        preserveAspectRatio="xMidYMid slice"
        className={`h-full w-full ${
          aspect === "hero"
            ? `hero-kinetic-layer ${paused ? "hero-kinetic-paused" : ""}`
            : ""
        }`}
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={patternId}
            width="40"
            height="40"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 40 0 L 0 0 0 40"
              fill="none"
              stroke="rgba(255,255,255,0.10)"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width={vbWidth} height={vbHeight} fill="#101214" />
        <rect width={vbWidth} height={vbHeight} fill={`url(#${patternId})`} />

        <g transform={`rotate(${rotation} ${vbWidth / 2} ${vbHeight / 2})`}>
          <rect
            x={shiftX}
            y={shiftY}
            width={isPortrait ? 220 : 340}
            height={isPortrait ? 280 : 210}
            fill={c1}
            opacity="0.88"
          />
          <circle
            cx={vbWidth - shiftX}
            cy={vbHeight - shiftY}
            r={radius}
            fill={c2}
            opacity="0.85"
          />
          <polygon
            points={`${vbWidth * 0.25},${vbHeight * 0.85} ${vbWidth * 0.65},${vbHeight * 0.15} ${vbWidth * 0.88},${vbHeight * 0.78}`}
            fill="none"
            stroke={c3}
            strokeWidth="10"
          />
        </g>

        <line
          x1="0"
          y1={vbHeight * 0.62}
          x2={vbWidth}
          y2={vbHeight * 0.62}
          stroke="#ffffff"
          strokeOpacity="0.32"
          strokeWidth="2"
        />
        <rect
          x={isPortrait ? 28 : 48}
          y={isPortrait ? 32 : 38}
          width={isPortrait ? 92 : 140}
          height="6"
          fill="#ffffff"
        />
        <circle
          cx={vbWidth - 48}
          cy={48}
          r="14"
          fill="none"
          stroke="#ffffff"
          strokeWidth="3"
        />
      </svg>
    </div>
  );
}
