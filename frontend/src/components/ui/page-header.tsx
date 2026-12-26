"use client";

import type { ReactNode } from "react";

export function PageHeader({
  eyebrow,
  title,
  children,
  aside,
}: {
  eyebrow: string;
  title: string;
  children?: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-2 font-display text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.05] font-bold tracking-tight text-balance">
          {title}
        </h1>
        {children && <div><p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-2"/><br/>{children}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </header>
  );
}
