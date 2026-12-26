"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { decideProjectLifecycleGate, startProjectLifecycleGates } from "@/features/delegation/server/lifecycle-actions";
import type { DelegationPhase } from "../domain/lifecycle";
import type { LifecycleGateDecision } from "@/features/delegation/domain/lifecycle";
import { PHASE_GATE_POLICIES } from "@/features/delegation/domain/phase-policy";

const DECISIONS: { value: LifecycleGateDecision; label: string; kind: string }[] = [
  { value: "APPROVE", label: "Approve gate", kind: "btn-primary" },
  { value: "REVISE", label: "Request revision", kind: "btn-outline" },
  { value: "HOLD", label: "Hold", kind: "btn-outline" },
  { value: "REJECT", label: "Reject route", kind: "btn-outline text-clay-800" },
  { value: "CANCEL", label: "Cancel", kind: "btn-outline" },
];

export function StartProjectLifecycleButton({ runId }: { runId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <button className="btn btn-primary btn-sm" disabled={pending} onClick={() => {
        setError(null);
        startTransition(async () => {
          const result = await startProjectLifecycleGates({ runId });
          if (!result.ok) setError(result.error);
          else router.refresh();
        });
      }}>{pending ? "Opening PH01…" : "Start PH lifecycle gates"}</button>
      {error && <p role="alert" className="mt-2 text-[12px] text-clay-800">{error}</p>}
    </div>
  );
}

export function ProjectLifecycleGateActions({
  runId, phase, gateVersion, held = false,
}: { runId: string; phase: DelegationPhase; gateVersion: number; held?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState("");
  const [evidenceReferencesText, setEvidenceReferencesText] = useState("");
  const [acknowledgedCriteria, setAcknowledgedCriteria] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const policy = PHASE_GATE_POLICIES[phase];
  const references = evidenceReferencesText.split("\\n").map((item) => item.trim()).filter(Boolean);
  const checklistComplete = policy.reviewCriteria.every((criterion) => acknowledgedCriteria.includes(criterion));
  return (
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      <section className="rounded-lg border border-line bg-paper p-3" aria-label={`${phase} review criteria`}>
        <p className="text-[12px] font-semibold text-ink">{policy.title} · generic engineering review</p>
        <p className="mt-1 text-[11px] text-ink-3">{policy.intent} Each checked item is a reviewer attestation, not an automated check.</p>
        <ul className="mt-2 space-y-1.5">
          {policy.reviewCriteria.map((criterion) => (
            <li key={criterion}>
              <label className="flex items-start gap-2 text-[12px] text-ink-2">
                <input type="checkbox" className="mt-0.5" checked={acknowledgedCriteria.includes(criterion)} disabled={pending}
                  onChange={(event) => setAcknowledgedCriteria((current) => event.target.checked ? [...current, criterion] : current.filter((item) => item !== criterion))} />
                <span>{criterion}</span>
              </label>
            </li>
          ))}
        </ul>
        <label className="mt-2 block text-[11px] font-medium text-ink-2">
          Evidence/source references (one per line; references are recorded, not fetched or independently validated)
          <textarea className="field mt-1 min-h-16" maxLength={2_900} value={evidenceReferencesText} disabled={pending}
            onChange={(event) => setEvidenceReferencesText(event.target.value)} placeholder="e.g. issue:ABC-123 or document title and revision" />
        </label>
      </section>
      <label className="block text-[12px] font-medium text-ink-2">
        Human review note (optional)
        <textarea className="field mt-1 min-h-16" maxLength={500} value={note} disabled={pending} onChange={(event) => setNote(event.target.value)} />
      </label>
      <div className="flex flex-wrap gap-2">
        {DECISIONS.map((decision) => (
          <button key={decision.value} className={`btn ${decision.kind} btn-sm`} disabled={pending || (decision.value === "APPROVE" && (!checklistComplete || references.length < policy.requiredReferenceCount))} title={decision.value === "APPROVE" ? "Complete every phase review criterion and provide at least one evidence reference." : undefined} onClick={() => {
            const confirm = window.confirm(`${decision.label} ${phase}? This records a gate decision only; it does not run tests or external work.`);
            if (!confirm) return;
            setError(null);
            startTransition(async () => {
              const result = await decideProjectLifecycleGate({
                runId, phase, gateVersion, decision: decision.value, note,
                ...(decision.value === "APPROVE" ? { review: { acknowledgedCriteria, evidenceReferences: references } } : {}),
              });
              if (!result.ok) setError(result.error);
              else { setNote(""); setEvidenceReferencesText(""); setAcknowledgedCriteria([]); router.refresh(); }
            });
          }}>{pending ? "Recording…" : decision.label}</button>
        ))}
      </div>
      {error && <p role="alert" className="text-[12px] font-medium text-clay-800">{error}</p>}
      <p className="text-[11px] text-ink-3">The configured generic engineering checklist is a human attestation. References are recorded but not fetched or verified. Approval records only this gate decision; it does not claim tests ran, compliance was assessed, or external work occurred.</p>
    </div>
  );
}
