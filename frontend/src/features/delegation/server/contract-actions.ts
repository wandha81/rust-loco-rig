import "server-only";

/**
 * Cross-feature seam for delegation contracts and child-principal
 * resolution (delivery cr-graph planning and gate evidence consume them
 * here); engines stay in `infrastructure/`.
 */
export {
  delegationToolPrincipal,
  parseDelegationFindings,
} from "../infrastructure/contracts";
export {
  type DelegationChildDTO,
  type DelegationModelSlotDTO,
  resolveDelegationPrincipal,
} from "../infrastructure/identity";
