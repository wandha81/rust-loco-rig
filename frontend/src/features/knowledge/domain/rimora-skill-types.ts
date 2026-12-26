export interface SkillCreateInput {
  name: string;
  category: string;
  definition: string;
}

export interface SkillUpdateInput {
  id: number;
  name?: string;
  category?: string;
  definition?: string;
}
