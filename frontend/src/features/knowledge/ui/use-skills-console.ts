"use client";

import { useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { deleteSkill, saveSkill } from "@/features/knowledge/server/actions";
import { type AgentRosterDTO } from "@/features/agents";
import { type SkillDTO } from "../domain/knowledge-dto";
import { type Draft, emptyDraft } from "./skills-helpers";

export interface SkillsConsoleProps {
  skills: SkillDTO[];
  agents: AgentRosterDTO[];
}

export type SkillsConsoleModel = ReturnType<typeof useSkillsConsole>;

/**
 * SkillsConsole state: filtering, create/edit drafts, and save/delete
 * actions. Extracted verbatim (slice 4ar); JSX lives in the console
 * sections.
 */
export function useSkillsConsole(props: SkillsConsoleProps) {
  const router = useRouter();
  const skills = useMemo(() => props.skills, [props.skills]);
  const agents = useMemo(() => props.agents, [props.agents]);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string>("all");
  const [creating, setCreating] = useState(false);
  const [createDraft, setCreateDraft] = useState<Draft>(emptyDraft);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const categories = useMemo(() => [...new Set(skills.map((skill) => skill.category))].sort(), [skills]);
  const carriers = useMemo(() => {
    const map = new Map<number, AgentRosterDTO[]>();
    for (const skill of skills) map.set(skill.id, agents.filter((agent) => agent.skillIds.includes(skill.id)));
    return map;
  }, [skills, agents]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return skills.filter((skill) => {
      if (category !== "all" && skill.category !== category) return false;
      if (!term) return true;
      return `${skill.name} ${skill.category} ${skill.definition}`.toLowerCase().includes(term);
    });
  }, [skills, query, category]);

  const assignments = skills.reduce((sum, skill) => sum + skill.agentCount, 0);
  const defined = skills.filter((skill) => skill.definition.trim()).length;

  function startEdit(skill: SkillDTO) {
    setEditingId(skill.id);
    setEditDraft({ name: skill.name, category: skill.category, definition: skill.definition, file: null });
    setFields({});
    if (category !== "all" && category !== skill.category) setCategory("all");
  }

  async function submitCreate() {
    if (busy) return;
    setBusy(true);
    setFields({});
    setMessage(null);
    try {
      // The file's text travels to the server, where it is validated — nothing is trusted
      // from this side beyond skipping the request entirely when no file was picked.
      const skillFile = createDraft.file ? await createDraft.file.text() : null;
      const { name, category: draftCategory, definition } = createDraft;
      const result = await saveSkill({ name, category: draftCategory, definition, skillFile });
      if (result.ok) {
        setCreating(false);
        setCreateDraft(emptyDraft);
        setMessage({ tone: "ok", text: `${result.data.name} is now available to assign to a bot.` });
        router.refresh();
      } else {
        setFields(result.fields ?? {});
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "The skill could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function submitEdit(id: number) {
    if (busy) return;
    setBusy(true);
    setFields({});
    setMessage(null);
    try {
      const skillFile = editDraft.file ? await editDraft.file.text() : null;
      const { name, category: draftCategory, definition } = editDraft;
      const result = await saveSkill({ id, name, category: draftCategory, definition, skillFile });
      if (result.ok) {
        setEditingId(null);
        setMessage({ tone: "ok", text: `${result.data.name} is updated for all ${result.data.agentCount} bots carrying it.` });
        router.refresh();
      } else {
        setFields(result.fields ?? {});
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "The skill could not be saved. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(skill: SkillDTO) {
    if (busy) return;
    const count = skill.agentCount;
    const prompt =
      count > 0
        ? `Remove ${skill.name}? It is assigned to ${count} ${count === 1 ? "bot" : "bots"}; their other skills stay.`
        : `Remove ${skill.name}?`;
    if (!window.confirm(prompt)) return;
    setBusy(true);
    setMessage(null);
    try {
      const result = await deleteSkill(skill.id);
      if (result.ok) {
        if (editingId === skill.id) setEditingId(null);
        setMessage({ tone: "ok", text: `${skill.name} is removed.` });
        router.refresh();
      } else {
        setMessage({ tone: "error", text: result.error });
      }
    } catch {
      setMessage({ tone: "error", text: "The skill could not be removed. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  return {
    query, setQuery, category, setCategory, creating, setCreating, createDraft, setCreateDraft,
    editingId, setEditingId, editDraft, setEditDraft, busy, setBusy, message, setMessage,
    fields, setFields, router, skills, agents, categories,
    carriers, visible, assignments, defined, startEdit, submitCreate, submitEdit, remove,
    props,
  };
}
