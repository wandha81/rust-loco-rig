// Child-process probe for employee-mutation-limits: a separate process reads the shared SQLite window.
import { takeRateLimitSlot } from "@/features/identity";

const result = await takeRateLimitSlot({
  scope: "employee-fallback",
  identity: process.env.PROBE_IDENTITY ?? "account-7",
  limit: 30,
  windowMs: 60_000,
  now: Number(process.env.PROBE_NOW ?? 1_000_100),
});
process.stdout.write(JSON.stringify(result));
process.exit(0);
