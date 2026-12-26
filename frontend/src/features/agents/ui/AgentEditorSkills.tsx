"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import type { AgentEditorState } from "./use-agent-editor";

export function AgentEditorSkills({ editor }: { editor: AgentEditorState }) {
  const { allSkills, categories, skillIds, toggleSkill } = editor;
  return (
    <fieldset>
      <legend className="label">
        Skills <span className="font-normal text-ink-3">· {skillIds.length} assigned</span>
      </legend>
      <div className="space-y-3">
        {categories.map((cat) => (
          <div key={cat}>
            <p className="mb-1.5 text-[12px] font-medium text-ink-3">{cat}</p>
            <div className="flex flex-wrap gap-1.5">
              {allSkills
                .filter((s) => s.category === cat)
                .map((s) => {
                  const on = skillIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleSkill(s.id)}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors ${
                        on ? "border-ink bg-ink text-on-ink" : "border-line-2 bg-surface text-ink-2 hover:border-ink-3 hover:text-ink"
                      }`}
                    >
                      {on && <Check size={13} aria-hidden="true" />}
                      {s.name}
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-paper px-2.5 py-2 text-[11px] leading-relaxed text-ink-3">
        Skill names and definitions are managed once on the
        <Link href="/skills" className="font-semibold text-mint-800 hover:underline">
          Skills page
        </Link>
        , where the CEO writes what each skill means for the bot that carries it.
      </p>
    </fieldset>
  );
}
