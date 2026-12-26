"use client";

import { normalizeHexColor, resolveAvatar } from "@/shared/avatar";
import type { AgentRosterDTO } from "../domain/roster-dto";
import type { Tier } from "../domain/profile";

const TIER_BG: Record<Tier, string> = {
  c_level: "#1f3b33",
  management: "#3d7c86",
  employee: "#56c9a0",
  concierge: "#d7f5e7",
  security: "#26334d",
};

/** Small robot portrait. The background shows the tier while shoulders, tie and hair reflect the bot's own colours. */
export function BotAvatar({
  agent,
  size = 36,
}: {
  agent: Pick<AgentRosterDTO, "tier" | "accent" | "isOwner" | "avatar" | "id" | "gender"> & {
    shirtColor?: string;
    hairColor?: string;
  };
  size?: number;
}) {
  const l = resolveAvatar(agent);
  const css = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
  const x = 20 - l.face * 28;
  const shirt = normalizeHexColor(agent.shirtColor, TIER_BG[agent.tier]);
  return (
    <svg
      viewBox="0 0 40 40"
      width={size}
      height={size}
      aria-hidden="true"
      className="shrink-0"
      style={{ borderRadius: size * 0.3 }}
    >
      <rect width="40" height="40" fill={TIER_BG[agent.tier]} />
      <rect x={20 - l.shoulders * 32} y="32" width={l.shoulders * 64} height="9" fill={shirt} />
      {agent.gender === "feminine" ? (
        <path d="M16 32h8l-2 4h-4z M18.5 32h3v9h-3z" fill={agent.accent} />
      ) : (
        <rect x="18.5" y="32" width="3" height="9" fill={agent.accent} />
      )}
      <rect x="16" y="28" width="8" height="6" fill={css(l.skin)} />
      <rect x={x} y="11" width={40 - 2 * x} height="19" fill={css(l.skin)} />
      <g fill={css(l.hair)}>
        {(l.hairstyle === "bun" || agent.gender === "feminine") && <rect x="16" y="4" width="8" height="8" />}
        <rect x={x - 1} y="8" width={42 - 2 * x} height="7" />
        {(l.hairstyle === "bob" || agent.gender === "feminine") && (
          <>
            <rect x={x - 1} y="14" width="3" height={agent.gender === "feminine" ? 15 : 12} />
            <rect x={38 - x} y="14" width="3" height={agent.gender === "feminine" ? 15 : 12} />
          </>
        )}
        {l.hairstyle === "sweep" && <rect x={x} y="14" width="11" height="4" />}
      </g>
      <path d="M14 19h3v2h-3z M23 19h3v2h-3z" fill="#332c2d" />
      <rect x="18" y="25" width="4" height="1" fill="#925f53" />
      {agent.tier === "security" && <path d="M9 7h22v6H7v-2h2z" fill="#26334d" />}
      {agent.tier === "concierge" && <rect x={x - 1} y="13" width={42 - 2 * x} height="2" fill="#64e3b6" />}
      {agent.isOwner && <rect x="13" y="3" width="14" height="3" fill="none" stroke="#d8b45a" />}
    </svg>
  );
}
