"use server";

import { staffAccess } from "@/features/identity";
import type { ModelDTO } from "@/shared/model";
import type { ActionResult } from "@/shared/result";
import type { AddModelInput, ModelRequestInput } from "../domain/catalogue";
import type { AgentPatch, CreateAgentInput } from "../domain/profile";
import { catalogueRepository } from "../infrastructure/catalogue";
import { defaultsRepository } from "../infrastructure/defaults";
import { managementRepository } from "../infrastructure/management";
import { profileRepository } from "../infrastructure/profiles";
import { agentRemovalRepository } from "../infrastructure/removal";
import { catalogueHandlers } from "./catalogue";
import { defaultsHandlers } from "./defaults";
import { managementHandlers } from "./management";
import { profileHandlers } from "./profiles";
import { removalHandler } from "./removal";

const catalogue = catalogueHandlers(staffAccess, catalogueRepository);
const defaults = defaultsHandlers(staffAccess, defaultsRepository);
const management = managementHandlers(staffAccess, managementRepository);
const profiles = profileHandlers(staffAccess, profileRepository);
const removeStaff = removalHandler(staffAccess, agentRemovalRepository);

export async function saveAgentRank(id: number, rank: string): Promise<ActionResult> {
  return management.saveAgentRank({ id, rank });
}

export async function saveBotDirective(agentId: number, directive: string): Promise<ActionResult<{ directive: string }>> {
  return management.saveBotDirective({ agentId, directive });
}

export async function removeAgent(id: number): Promise<ActionResult> {
  return removeStaff(id);
}

export async function updateAgent(id: number, input: AgentPatch): Promise<ActionResult> {
  return profiles.update({ id, input });
}

export async function createAgent(input: CreateAgentInput): Promise<ActionResult<{ id: number }>> {
  return profiles.create(input);
}

export async function updateMasterPrompt(value: string): Promise<ActionResult> {
  return defaults.updateMasterPrompt(value);
}

export async function saveRequestOptions(input: { defaultUserAgent: string }): Promise<ActionResult> {
  return defaults.saveRequestOptions(input);
}

export async function addModel(input: AddModelInput): Promise<ActionResult<ModelDTO>> {
  return catalogue.add(input);
}

export async function deleteModel(input: { id: number; confirm: string }): Promise<ActionResult> {
  return catalogue.remove(input);
}

export async function saveModelRequest(input: ModelRequestInput): Promise<ActionResult<ModelDTO>> {
  return catalogue.edit(input);
}
