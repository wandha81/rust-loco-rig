import type { Tone } from "@/components/ui";
import type { TaskStatus } from "@/shared/model";

export const STATUS_META: Record<TaskStatus, { tone: Tone; bar: string }> = {
  done: { tone: "mint", bar: "bg-mint-500" },
  review: { tone: "lake", bar: "bg-lake-500" },
  in_progress: { tone: "plum", bar: "bg-plum-500" },
  blocked: { tone: "clay", bar: "bg-clay-500" },
  todo: { tone: "neutral", bar: "bg-line-2" },
};
