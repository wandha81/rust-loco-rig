import "server-only";
import {db} from "@/platform/db/client";
import { recordBreakerResume } from "@/features/delivery/server/harness-actions";
import { promoteCostPosting } from "@/features/delivery/server/harness-actions";
import type { BreakerResume, CostBreakerDeps } from "../application/cost-breaker";
import type { CostPromotionDeps } from "../application/cost-promotion";
import type { WorkspaceProjects } from "../application/budget";

/** The existing 3C control and its audit trail, bound without changing either. */
export const costBreakerRepository: CostBreakerDeps = {
  record(input): Promise<BreakerResume> {
    return recordBreakerResume(input);
  },
};

/** The existing promotion core takes its database explicitly; bind the singleton here. */
export const costPromotionRepository: Pick<CostPromotionDeps<WorkspaceProjects>, "promote"> = {
  promote(input) {
    return promoteCostPosting(db, input);
  },
};
