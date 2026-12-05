import assert from "node:assert/strict";
import test from "node:test";

import { ApiError, api, request } from "../lib/api.js";

function fakeFetch(response, status = 200) {
  return async (_url, options) => ({
    status,
    ok: status < 400,
    json: async () => response,
    options,
  });
}

test("request unwraps the shared data envelope and sends the bearer token", async () => {
  const original = globalThis.fetch;
  let seen;
  globalThis.fetch = async (url, options) => {
    seen = { url, options };
    return {
      status: 200,
      ok: true,
      json: async () => ({ data: { id: "1" }, meta: { request_id: "r" } }),
    };
  };
  try {
    const data = await api.me("token-123");
    assert.deepEqual(data, { id: "1" });
    assert.equal(seen.options.headers.Authorization, "Bearer token-123");
    assert.match(seen.url, /\/auth\/me$/);
  } finally {
    globalThis.fetch = original;
  }
});

test("request normalizes backend error envelopes", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = fakeFetch(
    { error: { code: "PERMISSION_DENIED", message: "Not allowed", details: null, request_id: "r" } },
    403,
  );
  try {
    await assert.rejects(
      () => request("/approvals"),
      (error) =>
        error instanceof ApiError &&
        error.status === 403 &&
        error.code === "PERMISSION_DENIED" &&
        error.message === "Not allowed",
    );
  } finally {
    globalThis.fetch = original;
  }
});
