"use client";

import { RANK_META, RANK_ORDER, rankLabel, type Rank } from "@/shared/rank";
import type { AgentEditorState } from "./use-agent-editor";

export function AgentEditorIdentity({ editor }: { editor: AgentEditorState }) {
  const { agent, applyRank, department, departments, fieldErr, fields, name, rank, rankMessage, rankStatus, setDepartment, setName, setRank, setRankMessage, setRankStatus, setTitle, title, touch } = editor;
  return (
    <>
      <div>
        <label htmlFor="a-name" className="label">Bot name</label>
        <input id="a-name" className="field" maxLength={60} value={name} onChange={(event) => { setName(event.target.value); touch(); }} aria-invalid={Boolean(fields.name)} />
        {fieldErr("name", "a-name-err")}
      </div>
      <div>
        <label htmlFor="a-department" className="label">Department</label>
        <select id="a-department" className="field" value={department} onChange={(event) => { setDepartment(event.target.value); touch(); }} aria-invalid={Boolean(fields.department)}>
          {departments.map((row) => <option key={row.id} value={row.name}>{row.name}</option>)}
        </select>
        {fieldErr("department", "a-department-err")}
      </div>
      <div>
        <label htmlFor="a-rank" className="label">
          Hierarchy level
        </label>
        <select
          id="a-rank"
          className="field"
          value={rank}
          disabled={rankStatus === "saving"}
          onChange={(event) => {
            const nextRank = event.target.value as Rank;
            setRank(nextRank);
            setRankStatus("idle");
            setRankMessage("");
          }}
          aria-describedby="a-rank-help"
        >
          {RANK_ORDER.map((key) => (
            <option key={key} value={key} disabled={(key === "ceo") !== agent.isOwner}>
              {RANK_META[key].level}. {rankLabel(key)}
              {key === "ceo" && agent.isOwner ? " (owner)" : ""}
            </option>
          ))}
        </select>
        <p id="a-rank-help" className="mt-2 text-[13px] leading-relaxed text-ink-2">
          {RANK_META[rank].blurb} Bots can call a discussion with anyone at or below this level, and General Manager or
          above can summon their own team for an urgent meeting.
        </p>
        {rank !== agent.rank && (
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="btn btn-sm btn-outline"
              disabled={rankStatus === "saving"}
              onClick={() => void applyRank()}
            >
              {rankStatus === "saving" ? "Saving…" : "Apply level"}
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setRank(agent.rank); setRankMessage(""); }}>
              Cancel
            </button>
          </div>
        )}
        {rankMessage && (
          <p role="status" className={`mt-2 text-[12px] ${rankStatus === "error" ? "text-clay-800" : "text-ink-2"}`}>
            {rankMessage}
          </p>
        )}
      </div>
      <div>
        <label htmlFor="a-title" className="label">
          Role
        </label>
        <input
          id="a-title"
          className="field"
          maxLength={80}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            touch();
          }}
          aria-invalid={Boolean(fields.title)}
          aria-describedby={fields.title ? "a-title-err" : undefined}
        />
        {fieldErr("title", "a-title-err")}
      </div>
    </>
  );
}
