"use client";

import Link from "next/link";
import { ArrowLeft, Trash2 } from "lucide-react";
import { BotAvatar } from "@/features/agents/ui/BotAvatar";
import DirectiveEditor from "@/features/agents/ui/DirectiveEditor";
import EmployeeAccessCard from "@/features/agents/ui/EmployeeAccessCard";
import { TIER_LABEL } from "./tier-label";
import { useAgentEditor, type AgentEditorProps } from "./use-agent-editor";
import { AgentEditorAppearance } from "./AgentEditorAppearance";
import { AgentEditorIdentity } from "./AgentEditorIdentity";
import { AgentEditorModel } from "./AgentEditorModel";
import { AgentEditorSchedule } from "./AgentEditorSchedule";
import { AgentEditorSkills } from "./AgentEditorSkills";

export function AgentEditor(props: AgentEditorProps) {
  const editor = useAgentEditor(props);
  const { agent, dirty, draft, message, persona, remove, save, setPersona, status, touch } = editor;
  const { directive, dressStyle, employeeAccount, canManageEmployees, demoMode, onBack } = props;
  return (
    <form onSubmit={save} noValidate className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
        <button
          type="button"
          onClick={onBack}
          className="grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-paper hover:text-ink lg:hidden"
          aria-label="Back to the roster"
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </button>
        <BotAvatar agent={draft} size={48} />
        <div className="min-w-0 flex-1">
          <p className="eyebrow">
            {TIER_LABEL[agent.tier]}
            {agent.isOwner ? " · Owner" : ""}
          </p>
          <h2 className="truncate font-display text-2xl leading-tight font-bold">{agent.name}</h2>
        </div>
        <Link href={`/?agent=${agent.id}`} className="btn btn-sm btn-ghost hidden shrink-0 sm:inline-flex">
          See in office
        </Link>
        {!agent.isOwner && <button type="button" className="btn btn-sm btn-ghost shrink-0 text-clay-800" onClick={() => void remove()} disabled={status === "saving"} aria-label={`Remove ${agent.name}`}><Trash2 size={15} aria-hidden="true" /><span className="hidden sm:inline">Remove bot</span></button>}
      </div>
      <div className="space-y-7 p-4 sm:p-5">
        <AgentEditorAppearance editor={editor} dressStyle={dressStyle} />
        <AgentEditorIdentity editor={editor} />
        <AgentEditorModel editor={editor} />
        <AgentEditorSkills editor={editor} />
        <AgentEditorSchedule editor={editor} />
        <DirectiveEditor agentId={agent.id} initial={directive} />
        <EmployeeAccessCard botId={agent.id} botName={agent.name} demoMode={demoMode} canManage={canManageEmployees} account={employeeAccount} />
        <div>
          <label htmlFor="a-persona" className="label">
            Instructions <span className="font-normal text-ink-3">· how this bot should behave</span>
          </label>
          <textarea
            id="a-persona"
            rows={4}
            maxLength={1200}
            className="field py-2.5 leading-relaxed"
            value={persona}
            onChange={(e) => {
              setPersona(e.target.value);
              touch();
            }}
          />
        </div>
      </div>
      <div className="sticky bottom-16 flex items-center justify-between gap-3 border-t border-line bg-surface/95 p-4 backdrop-blur-sm sm:px-5 lg:static">
        <p
          role="status"
          className={`min-w-0 text-[13px] font-medium ${status === "error" ? "text-clay-800" : status === "saved" ? "text-mint-800" : "text-ink-3"}`}
        >
          {status === "error" || status === "saved" ? message : dirty ? "Unsaved changes" : "Everything is saved"}
        </p>
        <button type="submit" className="btn btn-primary shrink-0" disabled={status === "saving" || !dirty}>
          {status === "saving" ? "Saving…" : "Save changes"}
        </button>
      </div>
    </form>
  );
}
