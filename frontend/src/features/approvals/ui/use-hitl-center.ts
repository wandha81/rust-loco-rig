"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { isHitlPendingResponse, type HitlFetchResult, type HitlItem, type HitlMeetingItem, type HitlPendingResponse, type HitlToolItem } from "@/features/approvals";
import { POLL_MS, readSeen, persistSeen } from "./hitl-center-helpers";

export type HitlCenterModel = ReturnType<typeof useHitlCenter>;

/**
 * HitlCenter state: pending-decision polling, seen tracking, selection,
 * and the decide actions. Extracted verbatim (slice 4ao); JSX lives in
 * HitlCenterView.
 */
export function useHitlCenter() {
  const router = useRouter();
  const [items, setItems] = useState<HitlItem[]>([]);
  const [csrfToken, setCsrfToken] = useState("");
  const [open, setOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const seenRef = useRef<Set<string> | null>(null);

  const seen = useCallback((): Set<string> => {
    if (!seenRef.current) seenRef.current = readSeen();
    return seenRef.current;
  }, []);

  const applyQueue = useCallback(
    (data: HitlPendingResponse) => {
      setItems(data.items);
      setCsrfToken(data.csrfToken);
      setLoading(false);

      const shown = seen();
      const unseen = data.items.filter((item) => !shown.has(item.id));
      if (unseen.length === 0) {
        setSelectedId((current) => (current && data.items.some((item) => item.id === current) ? current : data.items[0]?.id ?? null));
        return;
      }

      for (const item of data.items) shown.add(item.id);
      persistSeen(shown);
      setSelectedId(unseen[0].id);
      setNotice("");
      setError("");
      setOpen(true);
    },
    [seen],
  );

  const fetchPending = useCallback(async (): Promise<HitlPendingResponse | null> => {
    try {
      const res = await fetch("/api/hitl/pending", { cache: "no-store" });
      const data = (await res.json()) as HitlFetchResult;
      return isHitlPendingResponse(data) ? data : null;
    } catch {
      return null;
    }
  }, []);

  const load = useCallback(async () => {
    const data = await fetchPending();
    if (data) applyQueue(data);
    else setLoading(false);
  }, [applyQueue, fetchPending]);

  useEffect(() => {
    // Defer the first read so the effect does not synchronously set state.
    const timer = setTimeout(() => {
      void load();
    }, 0);
    const interval = setInterval(() => {
      void load();
    }, POLL_MS);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [load]);

  const selected = items.find((item) => item.id === selectedId) ?? null;

  function openQueue() {
    setNotice("");
    setError("");
    setOpen(true);
    const shown = seen();
    for (const item of items) shown.add(item.id);
    persistSeen(shown);
    if (!selectedId && items[0]) setSelectedId(items[0].id);
  }

  function selectItem(id: string) {
    setSelectedId(id);
    setNotice("");
    setError("");
  }

  function removeItem(id: string) {
    const remaining = items.filter((item) => item.id !== id);
    setItems(remaining);
    if (selectedId === id) setSelectedId(remaining[0]?.id ?? null);
  }

  async function postDecision(
    path: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: boolean; error?: string }> {
    // Refresh the token right before the mutation; the poll's token may be minutes old.
    const fresh = await fetchPending();
    const token = fresh?.csrfToken || csrfToken;
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { "x-csrf-token": token } : {}),
      },
      body: JSON.stringify({ ...body, ...(token ? { csrf_token: token } : {}) }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      return { ok: false, error: typeof data.error === "string" ? data.error : "The decision could not be recorded." };
    }
    return { ok: true };
  }

  async function decideMeeting(item: HitlMeetingItem, action: "approve" | "stop" | "deep_dive", extra?: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await postDecision(`/api/meetings/${encodeURIComponent(item.id)}/resume`, { action, ...extra });
      if (!result.ok) {
        setError(result.error ?? "The meeting decision could not be recorded.");
        return;
      }
      removeItem(item.id);
      setNotice(
        action === "approve"
          ? "Approved. The worker will hold the meeting shortly."
          : action === "deep_dive"
            ? "Deeper dive queued. The worker will redraft the meeting."
            : "Rejected. The worker will close the run shortly.",
      );
      router.refresh();
      void load();
    } catch {
      setError("The decision could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function decideTool(item: HitlToolItem, decision: "approved" | "rejected") {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await postDecision(`/api/tool-approvals/${encodeURIComponent(item.id)}`, { decision });
      if (!result.ok) {
        setError(result.error ?? "The tool decision could not be recorded.");
        return;
      }
      removeItem(item.id);
      setNotice(
        decision === "approved"
          ? "Approved. The tool runs once and the result is on the request record."
          : "Rejected. Nothing ran and the requester sees the refusal.",
      );
      router.refresh();
      void load();
    } catch {
      setError("The decision could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return {
    items, setItems, csrfToken, setCsrfToken, open, setOpen, selectedId, setSelectedId,
    loading, setLoading, busy, setBusy, error, setError, notice, setNotice, router, seenRef,
    seen, applyQueue, fetchPending, load, selected, openQueue, selectItem, removeItem,
    postDecision, decideMeeting, decideTool,
  };
}
