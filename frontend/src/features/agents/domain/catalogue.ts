import type { ModelApiType } from "@/shared/model";

export interface RequestFields {
  baseUrl?: string;
  apiType?: ModelApiType | null;
  keySlotIndex?: number | null;
  userAgent?: string;
  headers?: unknown;
}

export interface AddModelInput extends RequestFields {
  label: string;
  provider: string;
  modelId: string;
}

export interface ModelRequestInput extends RequestFields {
  id: number;
  modelId?: string;
}
