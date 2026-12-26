import "server-only";
import { revalidatePath } from "next/cache";
import { delegationFlag, delegationRepository } from "../infrastructure/delegation";

export const delegationDeps = {
  process: delegationRepository.process,
  load: delegationRepository.load,
  resume: delegationRepository.resume,
  revalidate: (path: string) => revalidatePath(path),
};

export const projectDelegationEnabled = delegationFlag;
