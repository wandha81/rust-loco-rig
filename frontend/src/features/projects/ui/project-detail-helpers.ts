import { type TaskStatus } from "@/shared/model";

/**
 * Shared leaves for the project detail view: the task status
 * ordering used by the sorted task list. Extracted verbatim
 * (slice 4az).
 */
export const STATUS_ORDER: TaskStatus[] = ["blocked", "in_progress", "review", "todo", "done"];
