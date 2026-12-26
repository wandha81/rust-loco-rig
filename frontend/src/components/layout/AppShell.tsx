"use client";

import {
  LogOut,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ThemeSwitcher } from "@/components/layout/ThemeSwitcher";
import { NAV_SECTIONS, isPathActive, type ActingRole, type NavItem, type NavSection } from "./nav-sections";
import { OperatingViewSwitch } from "@/features/projects/ui/ProjectAdmin";
import { HitlCenter } from "@/features/approvals/ui/HitlCenter";
import { signOutAction } from "@/features/identity/server/auth-actions";

function BrandMark({ size = 40 }: { size?: number }) {
  // The RIMORA glyph (cropped from the supplied lockup in public/rimora-logo.png).
  return <Image src="/rimora-mark.png" alt="" aria-hidden="true" width={Math.round(size * 1.56)} height={size} className="shrink-0 rounded-md" priority />;
}

function PrimaryLink({
  item,
  active,
  unread = 0,
  mobile = false,
}: {
  item: NavItem;
  active: boolean;
  unread?: number;
  mobile?: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={mobile
        ? `relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-semibold transition-colors ${active ? "text-mint-800" : "text-ink-3 hover:bg-paper"}`
        : `flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors ${active ? "bg-mint-100 text-mint-800" : "text-ink-3 hover:bg-paper hover:text-ink"}`}
    >
      <span className="relative shrink-0">
        <Icon size={mobile ? 20 : 19} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
        {unread > 0 && (
          <span
            className="absolute -right-2 -top-1 min-w-4 rounded-full bg-clay-500 px-1 text-center font-mono text-[9px] leading-4 font-bold text-white"
            aria-label={`${unread} unread notifications`}
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </span>
      <span className={mobile ? "max-w-full truncate" : "truncate"}>{item.label}</span>
      {active && !mobile && <span className="ml-auto size-1.5 rounded-full bg-mint-600" aria-hidden="true" />}
      {active && mobile && <span className="absolute inset-x-3 top-0 h-0.5 rounded-b-full bg-mint-500" aria-hidden="true" />}
    </Link>
  );
}

function SectionLinks({
  section,
  pathname,
  role,
}: {
  section: NavSection;
  pathname: string;
  role?: ActingRole;
}) {
  const items = section.items.filter((item) => !item.role || item.role === role);
  const visibleItems = items.filter((item) => !isPathActive(pathname, item.href));

  if (!visibleItems.length) return null;

  return (
    <div className="shrink-0 border-b border-line bg-surface/75 px-4 py-2.5 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-7xl">
        <div className="mb-1.5 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-ink-3">
          <span>{section.label}</span>
          <span aria-hidden="true" className="text-ink-3/60">/</span>
          <span className="normal-case tracking-normal">More in this area</span>
        </div>
        <nav aria-label={`${section.label} links`}>
          <ul
            className="flex gap-1.5 overflow-x-auto pb-0.5"
            style={{ scrollbarWidth: "none", WebkitOverflowScrolling: "touch" }}
          >
            {visibleItems.map(({ href, label, icon: Icon }) => {
              const active = isPathActive(pathname, href);
              return (
                <li key={href} className="shrink-0">
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={`flex min-h-9 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? "border-mint-300 bg-mint-100 text-mint-800"
                        : "border-line bg-paper/60 text-ink-3 hover:border-mint-300 hover:bg-mint-50 hover:text-ink"
                    }`}
                  >
                    <Icon size={14} strokeWidth={1.9} aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
    </div>
  );
}

export default function AppShell({
  children,
  inbox,
  role,
  account,
  demoMode = false,
  hitlEnabled = false,
}: {
  children: ReactNode;
  /** Selected bot's unread count, used for the Control section badge. */
  inbox?: { agentName: string; unread: number } | null;
  /** Acting role, used to filter any role-scoped navigation entries. */
  role?: ActingRole;
  /** Null in demo mode; no user or session is fabricated. */
  account: { username: string; enterpriseName: string; agentName: string } | null;
  demoMode?: boolean;
  /** Show the acting-CEO decision inbox. Only a real staff session may decide. */
  hitlEnabled?: boolean;
}) {
  const pathname = usePathname();
  const sections = NAV_SECTIONS.filter((section) => !section.role || section.role === role);
  const activeSection = sections.find((section) =>
    isPathActive(pathname, section.href) || section.items.some((item) => isPathActive(pathname, item.href)),
  ) ?? sections[0];

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh lg:overflow-hidden">
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-on-ink focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {demoMode && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="border-b border-clay-300 bg-clay-100 px-4 py-3 text-center text-[12px] font-semibold leading-relaxed text-clay-900 lg:pl-[232px]"
        >
          Demo mode — authentication is disabled. Role and CEO gates are advisory; do not use this mode with real or private data. Clean starts, audit/AI-call archiving and retention-policy changes, and enabling AI body capture are unavailable.
        </div>
      )}

      {/* Desktop navigation: five durable destinations; all secondary pages live in-page. */}
      <nav
        aria-label="Primary"
        className="fixed inset-y-0 left-0 z-40 hidden w-56 flex-col border-r border-line bg-surface px-3 py-5 backdrop-blur-xl lg:flex"
      >
        <Link href="/" aria-label="RIMORA workspace home" className="mx-1 flex items-center gap-3 rounded-2xl px-2 py-1">
          <BrandMark />
          <span className="font-display text-xl font-bold tracking-tight text-ink">RIMORA</span>
        </Link>
        <p className="mb-2 mt-8 px-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-ink-3">Main menu</p>
        <ul className="flex flex-1 flex-col gap-1">
          {sections.map((section) => (
            <li key={section.href}>
              <PrimaryLink
                item={section}
                active={Boolean(activeSection && activeSection.href === section.href)}
                unread={section.label === "Control" ? inbox?.unread ?? 0 : 0}
              />
            </li>
          ))}
        </ul>
        <div className="mb-3 flex items-center justify-between px-2">
          <span className="text-xs font-medium text-ink-3">Appearance</span>
          <ThemeSwitcher />
        </div>
        {role && (
          <div className="mb-3 px-2">
            <OperatingViewSwitch role={role} />
          </div>
        )}
        <Link
          href="/account"
          aria-label={account ? "Workspace account settings" : "Demo mode information"}
          title={account ? `${account.enterpriseName} · ${account.username} · ${account.agentName}` : "Unauthenticated development demo mode"}
          className="flex items-center gap-3 rounded-xl border border-line bg-paper/50 px-3 py-2.5 hover:bg-paper"
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-mint-400 px-1 font-display text-[10px] font-extrabold text-on-accent">
            {account ? "CEO" : "DEMO"}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-semibold text-ink">{account?.enterpriseName ?? "Demo mode"}</span>
            <span className="block truncate text-[10px] text-ink-3">{account ? `${account.agentName} · ${account.username}` : "Workspace account"}</span>
          </span>
        </Link>
        {account && (
          <form action={signOutAction} className="mt-2">
            <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-ink-3 hover:bg-paper hover:text-ink" aria-label="Sign out">
              <LogOut size={15} aria-hidden="true" />
              Sign out
            </button>
          </form>
        )}
      </nav>

      {/* Compact mobile header */}
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-line bg-surface px-4 backdrop-blur-xl lg:hidden">
        <Link href="/" className="flex items-center gap-2 rounded-lg">
          <BrandMark size={30} />
          <span className="font-display text-lg font-bold tracking-tight text-ink">RIMORA</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <Link
            href="/account"
            className="max-w-28 truncate rounded-full bg-mint-100 px-3 py-1.5 text-[12px] font-semibold text-mint-800 sm:max-w-40"
            title={account ? `${account.enterpriseName} · ${account.username} · ${account.agentName}` : "Unauthenticated development demo mode"}
          >
            {account?.agentName ?? "Demo mode"}
          </Link>
          {account && (
            <form action={signOutAction}>
              <button type="submit" className="grid size-9 place-items-center rounded-full text-ink-3 hover:bg-paper hover:text-ink" aria-label="Sign out">
                <LogOut size={17} aria-hidden="true" />
              </button>
            </form>
          )}
          <ThemeSwitcher />
        </div>
      </header>

      <main
        id="main"
        className="flex min-h-0 flex-1 flex-col pb-[calc(5.25rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-56"
      >
        {activeSection && <SectionLinks section={activeSection} pathname={pathname} role={role} />}
        <div className="min-w-0 flex-1 lg:min-h-0 lg:overflow-y-auto">
          {children}
        </div>
      </main>

      {/* The acting CEO's in-page decision dialog and launcher. Decisions are refused in demo mode. */}
      {hitlEnabled && <HitlCenter />}

      {/* Five-item mobile navigation; secondary links scroll within the page content above. */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-5 gap-0.5 px-1 py-1">
          {sections.map((section) => (
            <li key={section.href} className="min-w-0">
              <PrimaryLink
                item={section}
                active={Boolean(activeSection && activeSection.href === section.href)}
                unread={section.label === "Control" ? inbox?.unread ?? 0 : 0}
                mobile
              />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
