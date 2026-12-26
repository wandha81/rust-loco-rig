"use client";

import type { ReactNode } from "react";

/**
 * Small presentational leaves shared by every GuideView section:
 * the section frame, the bullet list, and the `<Key>` emphasis.
 * Extracted verbatim from GuideView (slice 4ac).
 */
export function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="card scroll-mt-24 p-4 sm:p-6">
      <p className="eyebrow">{eyebrow}</p>
      <h2 id={`${id}-title`} className="mt-1 font-display text-xl font-bold tracking-tight sm:text-2xl">
        {title}
      </h2>
      <div className="mt-3 space-y-3 text-[13px] leading-relaxed text-ink-2 sm:text-[14px]">{children}</div>
    </section>
  );
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return (
    <ul className="space-y-1.5">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2">
          <span className="mt-[7px] size-1.5 shrink-0 rounded-full bg-mint-500" aria-hidden="true" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

export function Key({ children }: { children: ReactNode }) {
  return <strong className="font-semibold text-ink">{children}</strong>;
}
