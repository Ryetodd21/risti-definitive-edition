import type { Metadata } from "next";
import { Barlow_Condensed, Montserrat } from "next/font/google";
import "./globals.css";

const montserrat = Montserrat({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  variable: "--font-sans",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-display",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RisTI Definitive Edition | Fine Arts, Architecture & Systems Institute",
  description:
    "RisTI Definitive Edition — interdisciplinary fine arts, design, and computational studio institute reverse-engineered from saic.edu Pattern Lab architecture with Next.js and Rust.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${montserrat.variable} ${barlowCondensed.variable}`}>
      <head>
        <script
          src="https://mcp.figma.com/mcp/html-to-design/capture.js"
          async
        />
      </head>
      <body className="min-h-screen bg-[var(--saic-white)] text-[var(--saic-black)] antialiased selection:bg-[var(--saic-yellow)] selection:text-[var(--saic-black)]">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-[var(--saic-black)] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:text-[var(--saic-white)]"
        >
          Skip to Content
        </a>
        {children}
      </body>
    </html>
  );
}
