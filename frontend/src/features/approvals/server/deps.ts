import "server-only";
import { approvalRepository } from "../infrastructure/approvals";

/** The single binding for approval submission and the pending list. */
export const approvalDeps = {
  acting: approvalRepository.acting,
  create: approvalRepository.create,
  list: approvalRepository.list,
};
