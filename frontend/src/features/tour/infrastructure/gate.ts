import "server-only";
import { redirect } from "next/navigation";
import { GUEST_GATE_FAILURE_MESSAGE, verifyGuestAdmission } from "@/features/identity";

export const guestGatewayRepository = {
  failureMessage: GUEST_GATE_FAILURE_MESSAGE,
  admit: verifyGuestAdmission,
  redirect,
};
