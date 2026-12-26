import "server-only";
import type { RegisteredToolEntry } from "@/ai/tools/contracts";
import { RIMORA_INBOX_VISITOR_TOOLS } from "@/ai/tools/adapters/rimora/inbox-visitors";
import { RIMORA_MEETING_TOOLS } from "@/ai/tools/adapters/rimora/meetings";
import { RIMORA_FINANCE_TOOLS } from "@/ai/tools/adapters/rimora/finance";
import { RIMORA_KNOWLEDGE_TOOLS } from "@/ai/tools/adapters/rimora/knowledge";
import { RIMORA_DELIVERY_TOOLS } from "@/ai/tools/adapters/rimora/delivery";
import { RIMORA_ROSTER_TOOLS } from "@/ai/tools/adapters/rimora/roster";

export const RIMORA_API_TOOLS: readonly RegisteredToolEntry[] = [
  ...RIMORA_DELIVERY_TOOLS,
  ...RIMORA_KNOWLEDGE_TOOLS,
  ...RIMORA_ROSTER_TOOLS,
  ...RIMORA_FINANCE_TOOLS,
  ...RIMORA_MEETING_TOOLS,
  ...RIMORA_INBOX_VISITOR_TOOLS,
];
