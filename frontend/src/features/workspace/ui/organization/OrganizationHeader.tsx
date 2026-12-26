"use client";

import { PageHeader } from "@/components/ui";
import type { OrganizationViewModel } from "./use-organization-view";

/**
 The page header and the organization statistics strip.
 */
export function OrganizationHeader({ panel }: { panel: OrganizationViewModel }) {
  const { stats } = panel;
  return (
    <>
    <PageHeader eyebrow="Company" title="Organization hierarchy">
      Every bot has a place on the ladder — CEO, CFO, CTO, COO, Director, Vice President, General Manager, Manager,
      Officer, Staff. A meeting is convened by the acting view&apos;s own bot — the sitting CTO in the CTO view, the
      manager in the IT Management view — and the server checks every invitee against that bot&apos;s rung. When no
      CTO-rank bot exists, the owner-CEO convenes instead and the composer says so. In unauthenticated development
      demo mode there is no acting view, so the owner-CEO convenes and the CEO gate is advisory.
    </PageHeader>

    <dl className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
      {stats.map((s) => (
        <div key={s.label} className="rounded-2xl border border-line bg-surface px-3 py-3 text-center">
          <dd className="font-display text-2xl leading-none font-bold tabular-nums">{s.value}</dd>
          <dt className="mt-1.5 text-[11px] leading-tight font-medium text-ink-3">{s.label}</dt>
        </div>
      ))}
    </dl>
    </>
  );
}
