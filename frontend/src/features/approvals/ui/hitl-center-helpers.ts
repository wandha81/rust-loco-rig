/**
 * Shared leaves for the HITL center: poll cadence, the seen-ids storage
 * key, stamp/age formatting, and seen-set persistence. Extracted
 * verbatim (slice 4ao).
 */
export const POLL_MS = 20_000;
export const SEEN_KEY = "rimora-hitl-seen-v1";

export function shortStamp(value: string | null): string {
  if (!value) return "no expiry";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return `${new Date(parsed).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function ageLabel(value: string): string {
  const created = Date.parse(value);
  if (!Number.isFinite(created)) return "unknown age";
  const elapsed = Math.max(0, Date.now() - created);
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m old`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h old`;
  return `${Math.floor(hours / 24)}d old`;
}

export function readSeen(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

export function persistSeen(seen: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    // Keep the marker bounded; only ids still pending or recently seen are useful.
    window.sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-200)));
  } catch {
    // Storage can be unavailable (private mode); the in-memory set still works.
  }
}

/**
 * The acting CEO's in-page decision inbox.
 *
 * It polls the read-only queue, auto-opens the dialog whenever an item has not been shown
 * before, and lists every pending item so the operator can pick one and act without leaving
 * the current page. The actual decision still goes through each feature's own guarded POST
 * endpoint; this component only orchestrates the two-phase (read, then decide) flow.
 */
