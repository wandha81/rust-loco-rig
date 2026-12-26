"use client";

import type { ReactNode } from "react";

export type Tone = "mint" | "sun" | "lake" | "clay" | "plum" | "neutral" | "ink";

const TONE: Record<Tone, string> = {
  mint: "bg-mint-100 text-mint-800",
  sun: "bg-sun-100 text-sun-800",
  lake: "bg-lake-100 text-lake-800",
  clay: "bg-clay-100 text-clay-800",
  plum: "bg-plum-100 text-plum-800",
  neutral: "bg-paper text-ink-2 ring-1 ring-inset ring-line",
  ink: "bg-ink text-on-ink",
};

const DOT: Record<Tone, string> = {
  mint: "bg-mint-500",
  sun: "bg-sun-500",
  lake: "bg-lake-500",
  clay: "bg-clay-500",
  plum: "bg-plum-500",
  neutral: "bg-line-2",
  ink: "bg-ink",
};

export function Chip({ tone = "neutral", dot, children }: { tone?: Tone; dot?: boolean; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] leading-none font-semibold whitespace-nowrap ${TONE[tone]}`}
    >
      {dot && <span className={`size-1.5 rounded-full ${DOT[tone]}`} aria-hidden="true" />}
      {children}
    </span>
  );
}
