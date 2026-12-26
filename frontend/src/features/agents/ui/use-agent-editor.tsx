"use client";

import { useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { fmtMin, parseTime, planShift } from "@/features/workspace";
import { useBotModelOverrides } from "@/features/agents/ui/bot-model-store";
import { removeAgent, saveAgentRank, updateAgent } from "@/features/agents/server/actions";
import { rankLabel, type Rank } from "@/shared/rank";
import type { ModelDTO, Provider } from "@/shared/model";
import type { DepartmentDTO } from "@/features/workspace";
import type { EmployeeAccountAdminRow } from "@/features/employee";
import type { SkillDTO } from "@/features/knowledge";
import type { Venue } from "../domain/profile";
import type { AgentRosterDTO } from "../domain/roster-dto";

export interface AgentEditorProps {
  dressStyle?: string;
  agent: AgentRosterDTO;
  directive: string;
  models: ModelDTO[];
  skills: SkillDTO[];
  departments: DepartmentDTO[];
  connections: Record<Provider, boolean>;
  employeeAccount: EmployeeAccountAdminRow | null;
  canManageEmployees: boolean;
  demoMode: boolean;
  onDeleted: () => void;
  onBack: () => void;
}

export type AgentEditorState = ReturnType<typeof useAgentEditor>;

/**
 * All state and handlers for the agent editor form: appearance, identity,
 * hierarchy rank, model assignment, skills, working-day schedule, persona,
 * save/remove. Extracted verbatim from AgentsConsole's Editor (slice 4x);
 * the JSX sections consume this state object by destructuring, so their
 * bodies stay byte-identical to the original render.
 */
export function useAgentEditor({ agent, connections, departments, models, skills, onDeleted }: AgentEditorProps) {
  const router = useRouter();
  const onPost = agent.tier === "security" || agent.tier === "concierge";
  const [gender, setGender] = useState(agent.gender);
  const [avatar, setAvatar] = useState(agent.avatar);
  const [shirtColor, setShirtColor] = useState(agent.shirtColor);
  const [hairColor, setHairColor] = useState(agent.hairColor);
  const [accent, setAccent] = useState(agent.accent);
  const modelOverrides = useBotModelOverrides();
  const customModel = modelOverrides.get(agent.id);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [modelUploadError, setModelUploadError] = useState("");
  const draft = useMemo(
    () => ({ ...agent, gender, avatar, shirtColor, hairColor, accent }),
    [agent, gender, avatar, shirtColor, hairColor, accent],
  );
  const [name, setName] = useState(agent.name);
  const [department, setDepartment] = useState(agent.department);
  const [title, setTitle] = useState(agent.title);
  const [modelId, setModelId] = useState<number | null>(agent.modelId);
  const [skillIds, setSkillIds] = useState<number[]>(agent.skillIds);
  const [persona, setPersona] = useState(agent.persona);
  const [shiftStart, setShiftStart] = useState(fmtMin(agent.shiftStartMin));
  const [breakStart, setBreakStart] = useState(fmtMin(agent.breakStartMin));
  const [overtime, setOvertime] = useState(agent.overtimeMinutes);
  const [venue, setVenue] = useState<Venue>(agent.lunchVenue);
  const [breakfast, setBreakfast] = useState(agent.breakfast);
  const [smoker, setSmoker] = useState(agent.smoker);
  const [rank, setRank] = useState<Rank>(agent.rank);
  const [rankStatus, setRankStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [rankMessage, setRankMessage] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = useState("");

  // Skill definitions are managed on their own page; here a bot only gets assignments.
  const allSkills = skills;
  const categories = useMemo(() => [...new Set(allSkills.map((s) => s.category))], [allSkills]);

  const model = models.find((m) => m.id === modelId) ?? null;
  const startMin = parseTime(shiftStart);
  const breakMin = parseTime(breakStart);
  const preview =
    startMin !== null && breakMin !== null
      ? planShift({ shiftStartMin: startMin, breakStartMin: breakMin, workMinutes: agent.workMinutes, breakMinutes: agent.breakMinutes, overtimeMinutes: overtime, breakfast })
      : null;

  const dirty =
    gender !== agent.gender || avatar !== agent.avatar ||
    shirtColor !== agent.shirtColor ||
    hairColor !== agent.hairColor ||
    accent !== agent.accent ||
    name !== agent.name ||
    rank !== agent.rank ||
    department !== agent.department ||
    title !== agent.title ||
    modelId !== agent.modelId ||
    persona !== agent.persona ||
    startMin !== agent.shiftStartMin ||
    breakMin !== agent.breakStartMin ||
    overtime !== agent.overtimeMinutes ||
    venue !== agent.lunchVenue ||
    breakfast !== agent.breakfast ||
    smoker !== agent.smoker ||
    skillIds.length !== agent.skillIds.length ||
    skillIds.some((id) => !agent.skillIds.includes(id));

  const touch = () => {
    if (status !== "saving") setStatus("idle");
  };

  function toggleSkill(id: number) {
    touch();
    setSkillIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (status === "saving") return;
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next.name = "Use at least 2 characters for a bot name.";
    if (!departments.some((row) => row.name === department)) next.department = "Choose a department.";
    if (title.trim().length < 2) next.title = "Give this bot a role title.";
    if (!onPost) {
      if (startMin === null) next.shiftStartMin = "Enter a start time, for example 08:30.";
      if (breakMin === null) next.breakStartMin = "Enter a break time, for example 12:30.";
    }
    setFields(next);
    if (Object.keys(next).length) {
      setStatus("error");
      setMessage("Check the highlighted fields.");
      return;
    }

    setStatus("saving");
    try {
      const res = await updateAgent(agent.id, {
        gender,
        avatar,
        shirtColor,
        hairColor,
        accent,
        name,
        department,
        title,
        modelId,
        skillIds,
        persona,
        shiftStartMin: startMin ?? agent.shiftStartMin,
        breakStartMin: breakMin ?? agent.breakStartMin,
        overtimeMinutes: overtime,
        lunchVenue: venue,
        breakfast,
        smoker,
      });
      if (res.ok) {
        setStatus("saved");
        setMessage(`${agent.name} is updated.`);
        setFields({});
        router.refresh();
      } else {
        setStatus("error");
        setMessage(res.error);
        setFields(res.fields ?? {});
      }
    } catch {
      setStatus("error");
      setMessage("The changes could not be saved. Check your connection and try again.");
    }
  }

  async function applyRank() {
    if (rankStatus === "saving" || rank === agent.rank) return;
    setRankStatus("saving");
    setRankMessage("");
    try {
      const result = await saveAgentRank(agent.id, rank);
      if (result.ok) {
        setRankStatus("saved");
        setRankMessage(`${agent.name} now sits at ${rankLabel(rank)} level.`);
        router.refresh();
      } else {
        setRankStatus("error");
        setRankMessage(result.error);
      }
    } catch {
      setRankStatus("error");
      setRankMessage("The hierarchy level could not be saved. Check your connection and try again.");
    }
  }

  async function remove() {
    if (agent.isOwner || status === "saving" || !window.confirm(`Remove ${agent.name} from the bots roster?`)) return;
    setStatus("saving");
    setMessage("");
    try {
      const result = await removeAgent(agent.id);
      if (!result.ok) { setStatus("error"); setMessage(result.error); }
      else onDeleted();
    } catch {
      setStatus("error");
      setMessage("The bot could not be removed. Check your connection and try again.");
    }
  }

  const fieldErr = (key: string, id: string) =>
    fields[key] ? (
      <p id={id} className="error-text">
        {fields[key]}
      </p>
    ) : null;

  return {
    accent, agent, allSkills, applyRank, avatar, breakStart, breakfast, categories,
    connections, customModel, department, departments, dirty, draft, fieldErr, fields,
    fileInputRef, gender, hairColor, message, model, modelId, models, modelUploadError,
    name, onPost, overtime, persona, preview, rank, rankMessage, rankStatus, remove,
    save, setAccent, setAvatar, setBreakStart, setBreakfast, setDepartment, setGender,
    setHairColor, setModelId, setModelUploadError, setName, setOvertime, setPersona,
    setRank, setRankMessage, setRankStatus, setShiftStart, setShirtColor, setSmoker,
    setTitle, setVenue, shiftStart, shirtColor, skillIds, smoker, status, title,
    toggleSkill, touch, venue,
  };
}
