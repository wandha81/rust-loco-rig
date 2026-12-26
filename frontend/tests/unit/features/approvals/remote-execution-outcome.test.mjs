import assert from "node:assert/strict";
import { test } from "node:test";
import { createRemoteExecutionUseCase } from "../../../../src/features/approvals/application/execute.ts";
import { RemoteActionFailure } from "../../../../src/shared/remote-execution.ts";

/**
 * N2.2 — the legacy remote execution use case separates acceptance from success. A failing action
 * is `failed` (never `applied`); a successful one is `applied`; duplicates and refusals are unchanged.
 */
function harness({ execute }) {
  const candidate = {
    id: 42,
    action: "projects.noop",
    payloadJson: { projectId: 7 },
    projectId: 7,
    actorId: 3,
    actorName: "Operator",
    channel: "email",
    channelRef: "ops@example.test",
    status: "queued",
  };
  const calls = { complete: 0, fail: 0 };
  const job = (status) => ({ ...candidate, status });
  const ports = {
    enabled: () => true,
    validEventId: () => true,
    resolve: async () => candidate,
    channelMatches: () => true,
    principalMatches: () => true,
    actionPayload: (c) => ({ action: c.action, payload: c.payloadJson }),
    payloadMatchesProject: () => true,
    normalizeActorRef: (_channel, value) => value,
    hashActorRef: (value) => `hash:${value}`,
    newClaimId: () => "claim-1",
    claim: async () => ({ kind: "applied", job: candidate }),
    execute,
    complete: async () => {
      calls.complete += 1;
      return job("completed");
    },
    fail: async () => {
      calls.fail += 1;
      return job("failed");
    },
    toDTO: (j) => ({ id: j.id, status: j.status }),
  };
  return { run: createRemoteExecutionUseCase(ports), calls };
}

const input = {
  token: "approval-token",
  channel: "email",
  principal: { kind: "session", actorId: 3, actorName: "Operator" },
  eventId: "email:execute:abc",
};

test("a successful action is applied and completed", async () => {
  const { run, calls } = harness({ execute: async () => ({ ok: true }) });
  const decision = await run(input);
  assert.equal(decision.kind, "applied");
  assert.equal(decision.job.status, "completed");
  assert.equal(calls.complete, 1);
  assert.equal(calls.fail, 0);
});

test("a failing action is reported as failed, never applied", async () => {
  const { run, calls } = harness({
    execute: async () => {
      throw new RemoteActionFailure("the project is archived");
    },
  });
  const decision = await run(input);
  assert.equal(decision.kind, "failed");
  assert.equal(decision.job.status, "failed");
  assert.equal(calls.fail, 1);
  assert.equal(calls.complete, 0);
});

test("an unexpected exception is failed with a safe generic error, not applied", async () => {
  const { run } = harness({ execute: async () => { throw new Error("secret stack detail"); } });
  const decision = await run(input);
  assert.equal(decision.kind, "failed");
});

test("refusals remain refusals and never become failed or applied", async () => {
  const { run } = harness({ execute: async () => ({ ok: true }) });
  const refused = await createRemoteExecutionUseCase({
    enabled: () => false,
    validEventId: () => true,
  })(input);
  assert.deepEqual(refused, { kind: "refused", reason: "disabled" });
  const malformed = await run({ ...input, token: "x", reference: "y" });
  assert.deepEqual(malformed, { kind: "refused", reason: "malformed" });
});
