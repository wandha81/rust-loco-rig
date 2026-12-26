"use client";

import { useToolsLauncher } from "./use-tools-launcher";
import { ToolsLauncherView } from "./ToolsLauncherView";

/**
 * The CEO's direct tools console: run state from useToolsLauncher,
 * menu/panel JSX from ToolsLauncherView (slice 4aw).
 */
export function ToolsLauncher({ agentId }: { agentId: number }) {
  const panel = useToolsLauncher({ agentId });
  return <ToolsLauncherView panel={panel} />;
}
