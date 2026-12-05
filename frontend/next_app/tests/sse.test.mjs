import assert from "node:assert/strict";
import test from "node:test";

import { parseSseBuffer, streamAndRunExecution } from "../lib/sse.js";

test("parseSseBuffer emits complete JSON frames and keeps partial data", () => {
  const events = [];
  const remainder = parseSseBuffer(
    'id: 1\nevent: status\ndata: {"status":"running"}\n\nevent: token\ndata: {"value":"hi"}\n\n: ping\n\nid: 2\nevent: completed\ndata: {"ok":true}',
    (event) => events.push(event),
  );
  assert.deepEqual(events, [
    { event: "status", data: { status: "running" } },
    { event: "token", data: { value: "hi" } },
  ]);
  assert.equal(remainder, 'id: 2\nevent: completed\ndata: {"ok":true}');
});

test("parseSseBuffer tolerates non-JSON data frames", () => {
  const events = [];
  parseSseBuffer("event: error\ndata: plain failure\n\n", (event) => events.push(event));
  assert.deepEqual(events, [{ event: "error", data: "plain failure" }]);
});

test("streamAndRunExecution dispatches the queued execution once", async () => {
  const frames = [
    'event: status\ndata: {"execution_id":"exec-1","status":"queued"}\n\n',
    'event: status\ndata: {"execution_id":"exec-1","sequence":1,"payload":{"status":"queued"}}\n\n',
    'event: completed\ndata: {"execution_id":"exec-1","status":"completed"}\n\n',
  ];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/chat\/conversations\/conv-1\/stream$/);
    const encoder = new TextEncoder();
    const pending = [...frames];
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (pending.length === 0) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(pending.shift()));
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };

  const received = [];
  const dispatched = [];
  try {
    const executionId = await streamAndRunExecution(
      "token",
      "conv-1",
      { content: "what is the stock for now" },
      (frame) => received.push(frame.event),
      { run: async (id) => dispatched.push(id) },
    );
    assert.equal(executionId, "exec-1");
    assert.deepEqual(dispatched, ["exec-1"]);
    assert.deepEqual(received, ["status", "status", "completed"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("streamAndRunExecution polls until the queued execution settles", async () => {
  const frames = [
    'event: status\ndata: {"execution_id":"exec-2","status":"queued"}\n\n',
    'event: message_queued\ndata: {"execution_id":"exec-2"}\n\n',
  ];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/chat\/conversations\/conv-2\/stream$/);
    const encoder = new TextEncoder();
    const pending = [...frames];
    return new Response(
      new ReadableStream({
        pull(controller) {
          if (pending.length === 0) {
            controller.close();
            return;
          }
          controller.enqueue(encoder.encode(pending.shift()));
        },
      }),
      { status: 200, headers: { "Content-Type": "text/event-stream" } },
    );
  };

  const dispatched = [];
  const polled = [];
  const statuses = [];
  try {
    await streamAndRunExecution(
      "token",
      "conv-2",
      { content: "forecast demand for next month" },
      ({ event, data }) => {
        if (event === "status") statuses.push(data.status);
      },
      {
        run: async (id) => dispatched.push(id),
        getExecution: async (id) => {
          polled.push(id);
          return polled.length === 1
            ? { status: "running", result_payload: null }
            : { status: "completed", result_payload: { answer: "done" } };
        },
        pollIntervalMs: 1,
      },
    );
    assert.deepEqual(dispatched, ["exec-2"]);
    assert.deepEqual(polled, ["exec-2", "exec-2"]);
    assert.deepEqual(statuses, ["queued", "running", "completed"]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
