import type { Metadata } from "next";
import { Chip, PageHeader } from "@/components/ui";
import { ChatToolGatesConsole } from "@/features/chat/ui/ChatToolGatesConsole";
import { requireStaffAccess } from "@/features/identity";
import { resolveCeo } from "@/platform/auth/ceo";
import { agentRosterRepository } from "@/features/agents";
import { RANK_META, RANK_ORDER } from "@/shared/rank";;
import { getChatToolGateConfig } from "@/features/chat/infrastructure/chat-tool-gates";
import { listTools } from "@/ai/tools/registry";
import { toolContractSummary } from "@/platform/ai/contract-summary";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat tool gates" };

export default async function ChatToolGatesPage() {
  const access = await requireStaffAccess();
  const [agents, config] = await Promise.all([agentRosterRepository.listRoster(), getChatToolGateConfig()]);
  const ceo = resolveCeo(agents);
  const isCeo = ceo !== null;
  const demoMode = access.mode === "demo";

  const tools = listTools().map((tool) => ({
    name: tool.name,
    capability: tool.capability,
    risk: tool.risk,
    description: `${tool.description} ${toolContractSummary(tool.inputJsonSchema)}`,
  }));
  const ranks = RANK_ORDER.map((rank) => ({ rank, label: RANK_META[rank].label, blurb: RANK_META[rank].blurb }));

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 py-8 sm:px-8 lg:py-12">
      <PageHeader
        eyebrow="AI harness"
        title="Chat tool gates"
        aside={<Chip tone="neutral" dot>{config.grants.length} rank grants</Chip>}
      >
        Configure which ranks can use specific tools in chat with the same challenge-token guardrails as
        operator-direct chat. The owner CEO and CTO already have direct chat access by default.
      </PageHeader>
      <ChatToolGatesConsole
        initialConfig={config}
        tools={tools}
        ranks={ranks}
        isCeo={isCeo}
        demoMode={demoMode}
      />
    </div>
  );
}
