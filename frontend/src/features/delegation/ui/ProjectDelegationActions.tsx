"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Check, X } from "lucide-react";
import { decideProjectDelegation } from "@/features/delegation/server/actions";

export function ProjectDelegationActions({ runId, projectCode }: { runId: string; projectCode: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const decide = (decision: "approved" | "rejected") => {
    const verb = decision === "approved" ? "approve" : "reject";
    if (!window.confirm(`${verb === "approve" ? "Approve" : "Reject"} the kickoff document for ${projectCode}?`)) return;
    setError(null);
    startTransition(async () => {
      const result = await decideProjectDelegation({ runId, decision });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn btn-primary btn-sm" onClick={() => decide("approved")} disabled={pending}>
        <Check size={14} aria-hidden="true" />
        {pending ? "Recording…" : "Approve document"}
      </button>
      <button type="button" className="btn btn-outline btn-sm text-clay-800" onClick={() => decide("rejected")} disabled={pending}>
        <X size={14} aria-hidden="true" />
        Reject
      </button>
      {error && <p role="alert" className="text-[12px] font-medium text-clay-800">{error}</p>}
    </div>
  );
}
