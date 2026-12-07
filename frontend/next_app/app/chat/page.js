"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { readToken } from "@/lib/session";
import { streamAndRunExecution } from "@/lib/sse";
import { statusFromFrame, statusLabel, statusTone } from "@/lib/status";

const AGENTS = [
  ["forecasting", "Forecasting"],
  ["inventory", "Inventory"],
  ["routing", "Routing"],
  ["pricing", "Pricing"],
  ["retailer", "Retailer"],
];

// The chat stops waiting at these statuses (awaiting_approval: paused for a manager).
const TERMINAL = new Set(["completed", "failed", "cancelled", "awaiting_approval"]);

export default function ChatPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [events, setEvents] = useState([]);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState("automatic");
  const [agent, setAgent] = useState("forecasting");
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  const guard = useCallback(() => {
    const current = readToken();
    if (!current) {
      router.replace("/login");
      return null;
    }
    return current;
  }, [router]);

  const refreshConversations = useCallback(async (currentToken) => {
    const data = await api.conversations(currentToken);
    setConversations(data.items || []);
  }, []);

  const refreshMessages = useCallback(async (currentToken, id) => {
    const data = await api.messages(currentToken, id);
    setMessages(Array.isArray(data) ? data : data.items || []);
  }, []);

  useEffect(() => {
    const current = guard();
    if (!current) return;
    setToken(current);
    refreshConversations(current).catch((err) => setError(err.message));
  }, [guard, refreshConversations]);

  async function createConversation(event) {
    event.preventDefault();
    if (!token) return;
    try {
      const created = await api.createConversation(token, {
        title: title || "New conversation",
        mode,
        agent_slug: mode === "direct" ? agent : null,
      });
      setConversationId(created.id);
      setTitle("");
      await refreshConversations(token);
      await refreshMessages(token, created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create conversation");
    }
  }

  async function send(event) {
    event.preventDefault();
    if (!token || !conversationId || !question.trim() || busy) return;
    setBusy(true);
    setError("");
    setEvents([]);
    setStatus(null);
    try {
      await streamAndRunExecution(
        token,
        conversationId,
        { content: question, mode, agent_slug: mode === "direct" ? agent : null },
        ({ event: name, data }) => {
          setEvents((current) => [...current, { name, data }]);
          setStatus((current) => statusFromFrame({ event: name, data }, current));
          if (TERMINAL.has(statusFromFrame({ event: name, data }, null))) setBusy(false);
        },
      );
      setQuestion("");
      await refreshMessages(token, conversationId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Stream failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <h1>Chat</h1>
        {error && <div className="error">{error}</div>}
        <form onSubmit={createConversation}>
          <div className="row">
            <input placeholder="Conversation title" value={title} onChange={(e) => setTitle(e.target.value)} />
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="automatic">Automatic</option>
              <option value="direct">Direct agent</option>
            </select>
            {mode === "direct" && (
              <select value={agent} onChange={(e) => setAgent(e.target.value)}>
                {AGENTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            )}
            <button className="primary" type="submit">New conversation</button>
          </div>
        </form>
      </section>
      <div className="two-col">
        <section className="card">
          <h2>History</h2>
          <div className="list">
            {conversations.map((item) => (
              <button
                key={item.id}
                className={conversationId === item.id ? "active" : ""}
                onClick={() => { setConversationId(item.id); refreshMessages(token, item.id).catch((e) => setError(e.message)); }}
              >
                {item.title}
              </button>
            ))}
            {conversations.length === 0 && <p className="notice">No conversations yet.</p>}
          </div>
        </section>
        <section className="card">
          <h2>Messages</h2>
          <div className="messages">
            {messages.map((item) => (
              <div key={item.id} className="message">
                <strong>{item.role}</strong>
                <p>{item.content}</p>
              </div>
            ))}
            {messages.length === 0 && <p className="notice">Select a conversation to begin.</p>}
          </div>
          {status && (
            <p className={`status ${statusTone(status)}`}>Status: {statusLabel(status)}</p>
          )}
          <form onSubmit={send}>
            <textarea
              placeholder="Ask a question..."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              rows={3}
              disabled={!conversationId || busy}
            />
            <button className="primary" disabled={!conversationId || busy} type="submit">
              {busy ? "Running..." : "Send"}
            </button>
          </form>
        </section>
      </div>
      {events.length > 0 && (
        <section className="card">
          <h2>Execution events</h2>
          <div className="list">
            {events.map((item, index) => (
              <div key={`${item.name}-${index}`}><strong>{item.name}</strong> {JSON.stringify(item.data)}</div>
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
