"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveChatToolGates } from "@/features/chat/server/actions";
import { type Rank } from "@/shared/rank";;
import { type ToolInfo, type RankInfo, type ChatToolGateConfig, BUILTIN_DIRECT_RANKS, grantMap, configFromMap, groupTools } from "./chat-tool-gates-helpers";

export interface ChatToolGatesConsoleProps {
  initialConfig: ChatToolGateConfig;
  tools: ToolInfo[];
  ranks: RankInfo[];
  isCeo: boolean;
  demoMode: boolean;
}

export type ChatToolGatesConsoleModel = ReturnType<typeof useChatToolGates>;

/**
 * ChatToolGatesConsole state: grant selection, rank/group expansion,
 * and saving. Extracted verbatim (slice 4av); JSX lives in the gate
 * sections.
 */
export function useChatToolGates({ initialConfig, tools, ranks, isCeo, demoMode }: ChatToolGatesConsoleProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Map<Rank, Set<string>>>(() => grantMap(initialConfig));
  const [expandedRanks, setExpandedRanks] = useState<Set<Rank>>(() => {
    const granted = new Set(initialConfig.grants.map((grant) => grant.rank));
    const first = ranks.find((rank) => granted.has(rank.rank) && !BUILTIN_DIRECT_RANKS.has(rank.rank));
    return new Set(first ? [first.rank] : []);
  });
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<{ kind: "idle" | "ok" | "error"; message: string }>({
    kind: "idle",
    message: "",
  });

  const configurableRanks = useMemo(() => ranks.filter((r) => !BUILTIN_DIRECT_RANKS.has(r.rank)), [ranks]);
  const toolGroups = useMemo(() => groupTools(tools), [tools]);

  const toggle = (rank: Rank, toolName: string) => {
    setStatus({ kind: "idle", message: "" });
    setSelected((prev) => {
      const next = new Map(prev);
      const set = new Set(next.get(rank) ?? []);
      if (set.has(toolName)) set.delete(toolName);
      else set.add(toolName);
      next.set(rank, set);
      return next;
    });
  };

  const setToolsForRank = (rank: Rank, toolNames: string[], checked: boolean) => {
    setStatus({ kind: "idle", message: "" });
    setSelected((prev) => {
      const next = new Map(prev);
      const set = new Set(next.get(rank) ?? []);
      for (const toolName of toolNames) {
        if (checked) set.add(toolName);
        else set.delete(toolName);
      }
      next.set(rank, set);
      return next;
    });
  };

  const toggleRank = (rank: Rank) => {
    setExpandedRanks((prev) => {
      const next = new Set(prev);
      if (next.has(rank)) next.delete(rank);
      else next.add(rank);
      return next;
    });
  };

  const toggleGroup = (rank: Rank, capability: string) => {
    const key = `${rank}:${capability}`;
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const expandAll = () => setExpandedRanks(new Set(configurableRanks.map((rank) => rank.rank)));
  const collapseAll = () => {
    setExpandedRanks(new Set());
    setCollapsedGroups(new Set());
  };

  const onSave = () => {
    setStatus({ kind: "idle", message: "" });
    startTransition(async () => {
      const result = await saveChatToolGates(configFromMap(ranks, selected));
      if (!result.ok) {
        setStatus({ kind: "error", message: result.error ?? "Could not save chat tool gates." });
        return;
      }
      setSelected(grantMap(result.data as ChatToolGateConfig));
      setStatus({ kind: "ok", message: "Chat tool gates saved." });
      router.refresh();
    });
  };

  return {
    isPending, startTransition, selected, setSelected, expandedRanks, setExpandedRanks,
    collapsedGroups, setCollapsedGroups, status, setStatus, router, configurableRanks,
    toolGroups, toggle, setToolsForRank, toggleRank, toggleGroup, expandAll, collapseAll,
    onSave, initialConfig, tools, ranks, isCeo, demoMode,
  };
}
