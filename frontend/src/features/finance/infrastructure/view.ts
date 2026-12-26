import "server-only";
import { cookies } from "next/headers";
import { isFinanceView } from "../domain/finance";
import type { FinanceView } from "../domain/types";
import type { FinanceViewPreference } from "../application/view";
import { envIsLiteral } from "@/platform/config/env";

const FINANCE_VIEW_COOKIE = "rimora-finance-view";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** CEO by default, because the workspace owner is the operator in a fresh workspace. */
export const DEFAULT_FINANCE_VIEW: FinanceView = "ceo";

/**
 * The lens is a simulation control, persisted in a cookie like the project role. It is not
 * authentication: every write separately requires its original staff or session-only gate.
 */
export async function getFinanceView(): Promise<FinanceView> {
  const jar = await cookies();
  const value = jar.get(FINANCE_VIEW_COOKIE)?.value;
  return isFinanceView(value) ? value : DEFAULT_FINANCE_VIEW;
}

/** Only callable from a server action or route handler. */
export async function saveFinanceView(view: FinanceView): Promise<void> {
  const jar = await cookies();
  jar.set(FINANCE_VIEW_COOKIE, view, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: ONE_YEAR,
    secure: envIsLiteral("NODE_ENV", "production"),
  });
}

/** The application port and the route read share the same cookie-backed preference. */
export const financeViewPreference: FinanceViewPreference & { read(): Promise<FinanceView> } = {
  read: getFinanceView,
  async save(view: string): Promise<void> {
    await saveFinanceView(view as FinanceView);
  },
};
