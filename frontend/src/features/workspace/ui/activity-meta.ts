import type { Tone } from "@/components/ui";
import type { ActivityKind } from "@/features/workspace";

export const ACTIVITY_META: Record<ActivityKind, { tone: Tone; short: string }> = {
  work: { tone: "mint", short: "Working" },
  wander: { tone: "lake", short: "Office walk" },
  walk: { tone: "lake", short: "Walking together" },
  return: { tone: "lake", short: "Returning to desk" },
  overtime: { tone: "plum", short: "Overtime" },
  scrum: { tone: "lake", short: "Stand-up" },
  meeting: { tone: "lake", short: "Exec sync" },
  huddle: { tone: "lake", short: "Discussion" },
  chat: { tone: "lake", short: "Small talk" },
  summon: { tone: "clay", short: "Urgent meeting" },
  walkabout: { tone: "lake", short: "Floor walk" },
  breakfast: { tone: "sun", short: "Breakfast" },
  lunch: { tone: "sun", short: "Lunch" },
  dinner: { tone: "sun", short: "Dinner" },
  smoke: { tone: "neutral", short: "Smoke break" },
  post: { tone: "mint", short: "On post" },
  off: { tone: "neutral", short: "Off shift" },
};
