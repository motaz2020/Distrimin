/** POST-based SSE client; EventSource cannot send the message payload itself. */

import { API_BASE_URL, ApiError, api } from "./api.js";

export function parseSseBuffer(buffer, onEvent) {
  const frames = buffer.split("\n\n");
  const remainder = frames.pop() || "";
  for (const frame of frames) {
    let event = "message";
    let data = "";
    for (const line of frame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data += `${line.slice(5).trim()}\n`;
      else if (line.startsWith(":")) continue;
    }
    if (!data.trim()) continue;
    try {
      onEvent({ event, data: JSON.parse(data.trim()) });
    } catch {
      onEvent({ event, data: data.trim() });
    }
  }
  return remainder;
}

export async function streamExecution(
  token,
  conversationId,
  payload,
  onEvent,
  { signal } = {},
) {
  const response = await fetch(
    `${API_BASE_URL}/chat/conversations/${conversationId}/stream`,
    {
      method: "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
      signal,
    },
  );
  if (!response.ok || !response.body) {
    let message = `Stream failed (HTTP ${response.status})`;
    try {
      const body = await response.json();
      message = body?.error?.message || message;
    } catch {
      // The error frame below keeps the UI informative without hiding status.
    }
    throw new ApiError(message, { status: response.status });
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    buffer = parseSseBuffer(buffer, onEvent);
  }
  buffer += decoder.decode();
  if (buffer) parseSseBuffer(`${buffer}\n\n`, onEvent);
}

/**
 * Send a message, subscribe to its SSE events and dispatch the queued execution
 * as soon as the first status frame exposes its id. Streaming starts before the
 * dispatch, so no durable event is missed, and callers still receive every frame.
 */
export async function streamAndRunExecution(
  token,
  conversationId,
  payload,
  onEvent,
  {
    signal,
    run = (executionId) => api.runExecution(token, executionId),
    getExecution = (executionId) => api.execution(token, executionId),
    pollIntervalMs = 700,
    pollTimeoutMs = 120000,
  } = {},
) {
  const terminal = new Set([
    "completed",
    "failed",
    "cancelled",
    "awaiting_approval",
    "error",
  ]);
  let executionId = null;
  let dispatch = null;
  let lastStatus = null;
  await streamExecution(
    token,
    conversationId,
    payload,
    (frame) => {
      if (frame.event === "status" || terminal.has(frame.event)) {
        if (!executionId && frame.data?.execution_id) {
          executionId = String(frame.data.execution_id);
          dispatch = run(executionId);
        }
        lastStatus =
          frame.event === "status"
            ? (frame.data?.status ?? frame.data?.payload?.status ?? lastStatus)
            : frame.event;
      }
      onEvent(frame);
    },
    { signal },
  );
  if (dispatch) await dispatch;

  // The SSE stream can close while the execution is still queued, so poll the
  // durable execution until it settles and surface those transitions as frames.
  if (executionId && !terminal.has(lastStatus)) {
    const deadline = Date.now() + pollTimeoutMs;
    while (Date.now() < deadline) {
      const detail = await getExecution(executionId);
      const status = detail.status;
      if (status !== lastStatus) {
        lastStatus = status;
        onEvent({
          event: "status",
          data: { execution_id: executionId, status, result_payload: detail.result_payload ?? null },
        });
      }
      if (terminal.has(status)) break;
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }
  return executionId;
}
