export const DRESS_STYLES = ["standard", "casual", "formal", "team_color"] as const;
export type DressCodeStyle = (typeof DRESS_STYLES)[number];

export interface DressCodeDTO {
  date: string;
  label: string;
  style: DressCodeStyle;
}

// Preserve the existing calendar rule verbatim, including its refusal of normal ISO input (CR #62 §8).
export const validISODate = (value: string) => {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
