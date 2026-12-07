import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../lib/api.js";
import {
  APPROVED_NOT_APPLIED,
  WAITING_NOTICE,
  approvalIdFromFrame,
  decisionMessage,
  findAwaitingExecution,
  findPendingApproval,
  isActiveExecutionConflict,
  latestExecutionId,
  lookupPendingApproval,
  readableError,
  validateDecision,
} from "../lib/approvalFlow.js";

test("latestExecutionId takes the newest message that has an execution", () => {
  const messages = [
    { id: "m1", role: "user", execution_id: "exec-1" },
    { id: "m2", role: "assistant", execution_id: "exec-1" },
    { id: "m3", role: "user", execution_id: "exec-2" },
    { id: "m4", role: "system", execution_id: null },
  ];
  assert.equal(latestExecutionId(messages), "exec-2");
  assert.equal(latestExecutionId([{ id: "m1", execution_id: null }]), null);
  assert.equal(latestExecutionId([]), null);
  assert.equal(latestExecutionId(undefined), null);
});

test("findAwaitingExecution skips queued executions left by a conflict", async () => {
  const messages = [
    { id: "m1", execution_id: "exec-old" },
    { id: "m2", execution_id: "exec-wait" },
    { id: "m3", execution_id: "exec-wait" },
    { id: "m4", execution_id: "exec-orphan" },
  ];
  const statuses = { "exec-orphan": "queued", "exec-wait": "awaiting_approval", "exec-old": "completed" };
  const asked = [];
  const getExecution = async (id) => {
    asked.push(id);
    return { status: statuses[id] };
  };
  const found = await findAwaitingExecution(messages, getExecution);
  assert.equal(found.executionId, "exec-wait");
  assert.deepEqual(asked, ["exec-orphan", "exec-wait"]);
});

test("findAwaitingExecution stops at the first finished or running execution", async () => {
  const messages = [
    { id: "m1", execution_id: "exec-wait" },
    { id: "m2", execution_id: "exec-done" },
  ];
  const statuses = { "exec-done": "completed", "exec-wait": "awaiting_approval" };
  const asked = [];
  const found = await findAwaitingExecution(messages, async (id) => {
    asked.push(id);
    return { status: statuses[id] };
  });
  assert.equal(found, null);
  assert.deepEqual(asked, ["exec-done"]);
  assert.equal(await findAwaitingExecution([], async () => ({ status: "x" })), null);
});

test("findPendingApproval matches on execution_id", () => {
  const list = [
    { id: "ap-1", execution_id: "exec-1", status: "pending" },
    { id: "ap-2", execution_id: "exec-2", status: "pending" },
  ];
  assert.equal(findPendingApproval(list, "exec-2")?.id, "ap-2");
  assert.equal(findPendingApproval(list, "exec-9"), null);
  assert.equal(findPendingApproval(null, "exec-1"), null);
});

test("lookupPendingApproval retries until the approval appears in the pending list", async () => {
  const lists = [[], [{ id: "ap-x", execution_id: "other" }], [{ id: "ap-1", execution_id: "exec-1" }]];
  const sleeps = [];
  let calls = 0;
  const found = await lookupPendingApproval(
    async () => {
      calls += 1;
      return lists.shift() ?? [];
    },
    "exec-1",
    { sleep: async (ms) => sleeps.push(ms) },
  );
  assert.equal(found?.id, "ap-1");
  assert.equal(calls, 3);
  assert.deepEqual(sleeps, [1000, 1000]);
});

test("lookupPendingApproval gives up after 5 tries", async () => {
  let calls = 0;
  const found = await lookupPendingApproval(
    async () => {
      calls += 1;
      return [];
    },
    "exec-1",
    { sleep: async () => {} },
  );
  assert.equal(found, null);
  assert.equal(calls, 5);
});

test("lookupPendingApproval stops when the user leaves the conversation", async () => {
  let calls = 0;
  let left = false;
  const found = await lookupPendingApproval(
    async () => {
      calls += 1;
      left = true; // the user opens another conversation after the first try
      return [];
    },
    "exec-1",
    { sleep: async () => {}, isCancelled: () => left },
  );
  assert.equal(found, null);
  assert.equal(calls, 1);
});

test("lookupPendingApproval lets API errors through (the page shows them)", async () => {
  const boom = new ApiError("Not allowed", { status: 403 });
  await assert.rejects(
    lookupPendingApproval(async () => {
      throw boom;
    }, "exec-1", { sleep: async () => {} }),
    (error) => error === boom,
  );
});

test("approvalIdFromFrame reads live and replayed approval_required frames", () => {
  assert.equal(
    approvalIdFromFrame({ event: "approval_required", data: { payload: { approval_id: "ap-1" } } }),
    "ap-1",
  );
  assert.equal(approvalIdFromFrame({ event: "approval_required", data: { approval_id: "ap-2" } }), "ap-2");
  assert.equal(approvalIdFromFrame({ event: "status", data: { payload: { approval_id: "x" } } }), null);
  assert.equal(approvalIdFromFrame({ event: "approval_required", data: "text" }), null);
});

test("isActiveExecutionConflict recognises only the 'already active' 409", () => {
  const conflict = new ApiError("Another execution is already active in this conversation", {
    status: 409,
    code: "CONFLICT",
  });
  assert.equal(isActiveExecutionConflict(conflict), true);
  assert.equal(
    isActiveExecutionConflict(new ApiError("Execution is already completed", { status: 409, code: "CONFLICT" })),
    false,
  );
  assert.equal(isActiveExecutionConflict(new Error("already active")), false);
  assert.match(WAITING_NOTICE, /^This conversation is waiting for approval\. Decide it first, or start a new conversation\.$/);
});

test("validateDecision: reject needs a reason, approve does not", () => {
  assert.equal(validateDecision("approve", ""), null);
  assert.equal(validateDecision("approve", "ok"), null);
  assert.equal(validateDecision("reject", "   "), "A reason is required to reject.");
  assert.equal(validateDecision("reject", "Too far"), null);
  assert.equal(validateDecision("reject", "x".repeat(1001)), "The reason can be at most 1000 characters.");
});

test("decisionMessage never claims success unless the execution finished", () => {
  assert.deepEqual(decisionMessage("approve", { status: "completed", timedOut: false }), {
    tone: "notice",
    text: "Approved. The change was applied.",
  });
  assert.deepEqual(decisionMessage("reject", { status: "completed", timedOut: false }), {
    tone: "notice",
    text: "Rejected. Nothing was changed.",
  });
  assert.deepEqual(decisionMessage("approve", { status: "running", timedOut: true }), {
    tone: "warning",
    text: APPROVED_NOT_APPLIED,
  });
  assert.equal(
    APPROVED_NOT_APPLIED,
    "Approved, but the action may not have been applied. Check the Approvals page.",
  );
  assert.equal(decisionMessage("reject", { status: "running", timedOut: true }).tone, "warning");
  const failed = decisionMessage("approve", {
    status: "failed",
    timedOut: false,
    errorMessage: "Delivery is already IN_TRANSIT",
  });
  assert.equal(failed.tone, "error");
  assert.match(failed.text, /failed: Delivery is already IN_TRANSIT/);
});

test("readableError shows API messages but hides other details", () => {
  assert.equal(readableError(new ApiError("Not allowed", { status: 403 })), "Not allowed");
  const crash = new TypeError("Cannot read properties of undefined (reading 'id')");
  assert.equal(readableError(crash, "Could not send the decision."), "Could not send the decision.");
  assert.equal(readableError(null), "Something went wrong. Please try again.");
});
