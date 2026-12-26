"use server";

import { guestGateway } from "../application/gate";
import { guestGatewayRepository } from "../infrastructure/gate";

/** Public gateway action: it can only create a guest grant, never a staff session. */
export async function guestGatewayAction(
  _previousState: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  return guestGateway(
    {
      name: formData.get("name"),
      gender: formData.get("gender"),
      accessCode: formData.get("accessCode"),
    },
    guestGatewayRepository,
  );
}
