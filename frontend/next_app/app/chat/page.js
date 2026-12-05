"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, formatTime, rowsOf, valueOrDash } from "@/lib/format";
import { readToken, readUser } from "@/lib/session";
import { streamAndRunExecution } from "@/lib/sse";

const AGENTS = [
  { value: "forecasting", label: "Forecasting", hint: "Demand predictions" },
  { value: "inventory", label: "Inventory", hint: "Stock & replenishment" },
  { value: "routing", label: "Routing", hint: "Delivery optimization" },
  { value: "pricing", label: "Pricing", hint: "Margin & pricing" },
  { value: "retailer", label: "Retailer", hint: "Product & order Q&A" },
];

const SUGGESTIONS = {
  manager: [
    "What demand should we expect over the next 30 days?",
    "Which products are at risk of stockout this week?",
    "Optimize today's delivery routes for available vehicles.",
    "Review prices for margin and discount risks.",
  ],
  sales_rep: [
    "Which products need replenishment soon?",
    "Show demand forecast for top products.",
    "Optimize delivery routes for today's schedule.",
    "Which SKUs have pricing risks?",
  ],
  retailer: [
    "What products are available for ordering?",
    "Show my recent order status.",
    "Which items do I buy most often?",
    "Help me find products in my category.",
  ],
};

function agentLabel(slug) {
  return AGENTS.find((a) => a.value === slug)?.label || (slug ? slug.charAt(0).toUpperCase() + slug.slice(1) : "Auto");
}

function statusBadge(status) {
  const s = String(status || "").toLowerCase();
  if (s === "completed") return "badge-success";
  if (s === "failed" || s === "cancelled" || s === "error") return "badge-danger";
  if (s === "awaiting_approval") return "badge-warning";
  if (s === "running" || s === "queued") return "badge-cyan";
  return "badge-neutral";
}

function prettyStatus(status) {
  if (!status) return "Unknown";
  return String(status).replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function eventLabel(name) {
  const map = { status: "Status update", token: "Token", completed: "Completed", error: "Error", message_queued: "Queued" };
  return map[name] || String(name).replace(/_/g, " ");
}

export default function ChatPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [conversations, setConversations] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [events, setEvents] = useState([]);
  const [lastStatus, setLastStatus] = useState(null);
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState("automatic");
  const [agent, setAgent] = useState("forecasting");
  const [question, setQuestion] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingConvos, setLoadingConvos] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === conversationId) || null,
    [conversations, conversationId]
  );

  const scrollToBottom = useCallback((behavior = "smooth") => {
    messagesEndRef.current?.scrollIntoView({ behavior, block: "end" });
  }, []);

  useEffect(() => { scrollToBottom(); }, [messages, events, busy, scrollToBottom]);

  const refreshConversations = useCallback(async (t) => {
    const data = await api.conversations(t);
    const items = data.items || [];
    setConversations(items);
    return items;
  }, []);

  const refreshMessages = useCallback(async (t, id) => {
    setLoadingMessages(true);
    try {
      const data = await api.messages(t, id);
      setMessages(Array.isArray(data) ? data : data.items || []);
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const t = readToken();
    const u = readUser();
    if (!t) { router.replace("/login"); return; }
    setToken(t);
    setUser(u);
    (async () => {
      try {
        const items = await refreshConversations(t);
        if (items.length > 0) {
          setConversationId(items[0].id);
          await refreshMessages(t, items[0].id);
        } else {
          setShowNew(true);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingConvos(false);
      }
    })();
  }, [router, refreshConversations, refreshMessages]);

  async function selectConversation(id) {
    if (!token || id === conversationId) { setMobileListOpen(false); return; }
    setConversationId(id);
    setError("");
    setEvents([]);
    setLastStatus(null);
    setMobileListOpen(false);
    try { await refreshMessages(token, id); } catch (err) { setError(err.message); }
  }

  async function createConversation(event) {
    event.preventDefault();
    if (!token) return;
    setError("");
    try {
      const created = await api.createConversation(token, {
        title: title.trim() || "New conversation",
        mode,
        agent_slug: mode === "direct" ? agent : null,
      });
      setTitle("");
      setShowNew(false);
      await refreshConversations(token);
      setConversationId(created.id);
      setMessages([]);
      setEvents([]);
      setLastStatus(null);
      setMobileListOpen(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to create conversation");
    }
  }

  async function handleSend(text) {
    const content = (text ?? question).trim();
    if (!token || !conversationId || !content || busy) return;
    setBusy(true);
    setError("");
    setEvents([]);
    setLastStatus("queued");
    setQuestion("");
    // Optimistic user message
    const optimistic = { id: `tmp-${Date.now()}`, role: "user", content, created_at: new Date().toISOString(), pending: true };
    setMessages((prev) => [...prev, optimistic]);
    try {
      await streamAndRunExecution(
        token,
        conversationId,
        { content, mode: activeConversation?.mode || "automatic", agent_slug: activeConversation?.mode === "direct" ? activeConversation.agent_slug : null },
        ({ event: name, data }) => {
          setEvents((prev) => [...prev.slice(-60), { name, data, at: new Date().toISOString() }]);
          if (name === "status") {
            const s = data?.status || data?.payload?.status;
            if (s) setLastStatus(s);
          }
          if (name === "completed" || name === "error") setBusy(false);
        }
      );
      await refreshMessages(token, conversationId);
      await refreshConversations(token);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Message failed to send.");
      // remove optimistic on failure
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      setQuestion(content);
    } finally {
      setBusy(false);
      setLastStatus(null);
    }
  }

  function onComposerKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  async function deleteConversation(id) {
    if (!token) return;
    const ok = window.confirm("Delete this conversation? This cannot be undone.");
    if (!ok) return;
    try {
      await api.deleteConversation(token, id);
      const items = await refreshConversations(token);
      if (conversationId === id) {
        const next = items[0]?.id || null;
        setConversationId(next);
        setMessages([]);
        setEvents([]);
        if (next) await refreshMessages(token, next);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to delete conversation.");
    }
  }

  const suggestions = SUGGESTIONS[user?.role] || SUGGESTIONS.manager;

  return (
    <div className="chat-layout">
      <aside className={`chat-sidebar panel ${mobileListOpen ? "mobile-open" : ""}`}>
        <div className="chat-sidebar-head">
          <div>
            <h2 className="panel-title">Conversations</h2>
            <p className="panel-subtitle">Your AI operations history</p>
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => setShowNew((v) => !v)} aria-expanded={showNew}>
            <PlusIcon /> New
          </button>
        </div>

        {showNew && (
          <form onSubmit={createConversation} className="new-convo-form">
            <label className="field">
              <span className="field-label">Title</span>
              <input className="input" placeholder="e.g. Weekly demand review" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <div className="form-row-compact">
              <label className="field">
                <span className="field-label">Mode</span>
                <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="automatic">Automatic</option>
                  <option value="direct">Direct agent</option>
                </select>
              </label>
              {mode === "direct" && (
                <label className="field">
                  <span className="field-label">Agent</span>
                  <select className="select" value={agent} onChange={(e) => setAgent(e.target.value)}>
                    {AGENTS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                </label>
              )}
            </div>
            <button className="btn btn-primary btn-block" type="submit">Create conversation</button>
          </form>
        )}

        <div className="convo-list" aria-label="Conversation list">
          {loadingConvos && (
            <div className="convo-skeletons">
              {[1,2,3].map((i) => <div key={i} className="skeleton" style={{height: 64, borderRadius: 12}} />)}
            </div>
          )}
          {!loadingConvos && conversations.length === 0 && (
            <div className="empty-state small">
              <div className="empty-icon"><ChatBubbleIcon /></div>
              <p className="empty-title">No conversations yet</p>
              <p className="empty-text">Create one to start working with DistriMind agents.</p>
            </div>
          )}
          {conversations.map((c) => (
            <button
              key={c.id}
              className={`convo-item ${conversationId === c.id ? "active" : ""}`}
              onClick={() => selectConversation(c.id)}
            >
              <div className="convo-item-top">
                <span className="convo-title">{c.title || "Untitled conversation"}</span>
                <span className={`badge ${c.mode === "direct" ? "badge-violet" : "badge-cyan"}`}>{c.mode === "direct" ? agentLabel(c.agent_slug) : "Auto"}</span>
              </div>
              <div className="convo-meta">
                <span>{formatDateTime(c.updated_at || c.created_at)}</span>
              </div>
            </button>
          ))}
        </div>
      </aside>

      <section className="chat-main panel">
        <div className="chat-main-head">
          <div className="chat-main-head-left">
            <button className="ghost-btn mobile-convo-btn" onClick={() => setMobileListOpen(true)} aria-label="Open conversations">
              <ListIcon />
            </button>
            <div className="chat-main-title-wrap">
              <div className="chat-main-title-row">
                <h2 className="panel-title">{activeConversation?.title || "AI Console"}</h2>
                {activeConversation && (
                  <span className={`badge ${activeConversation.mode === "direct" ? "badge-violet" : "badge-cyan"}`}>
                    {activeConversation.mode === "direct" ? `Direct · ${agentLabel(activeConversation.agent_slug)}` : "Automatic routing"}
                  </span>
                )}
                {busy && <span className="badge badge-warning"><span className="dot-live" />{prettyStatus(lastStatus || "running")}</span>}
              </div>
              <p className="panel-subtitle">
                {activeConversation
                  ? "Ask questions, run analysis, and coordinate distribution decisions."
                  : "Select or create a conversation to get started."}
              </p>
            </div>
          </div>
          {activeConversation && (
            <button className="btn btn-ghost btn-sm" onClick={() => deleteConversation(activeConversation.id)} aria-label="Delete conversation" title="Delete conversation">
              <TrashIcon />
            </button>
          )}
        </div>

        {error && <div className="chat-error-wrap"><div className="alert alert-error"><span className="alert-icon">!</span><span>{error}</span></div></div>}

        <div className="chat-thread" aria-live="polite">
          {loadingMessages && (
            <div className="message-skeletons">
              <div className="skeleton" style={{height: 72, width: "70%", borderRadius: 16}} />
              <div className="skeleton" style={{height: 96, width: "78%", borderRadius: 16, marginLeft: "auto"}} />
              <div className="skeleton" style={{height: 72, width: "60%", borderRadius: 16}} />
            </div>
          )}

          {!loadingMessages && messages.length === 0 && (
            <div className="chat-empty">
              <div className="chat-empty-hero">
                <div className="chat-empty-icon"><SparkIcon /></div>
                <h3>How can DistriMind help today?</h3>
                <p>Run forecasts, check inventory health, optimize routes, review pricing, or ask retail questions — all from one console.</p>
              </div>
              <div className="suggestion-grid">
                {suggestions.map((s) => (
                  <button key={s} className="suggestion-card" onClick={() => { if (conversationId) { setQuestion(s); textareaRef.current?.focus(); } else { setTitle(s.slice(0, 48)); setShowNew(true); } }}>
                    <span className="suggestion-icon"><ArrowRightIcon /></span>
                    <span className="suggestion-text">{s}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((m) => (
            <MessageBubble key={m.id} message={m} />
          ))}

          {busy && (
            <div className="message-row assistant">
              <div className="message-avatar assistant"><SparkIcon small /></div>
              <div className="message-bubble assistant typing-bubble">
                <div className="typing-indicator"><span /><span /><span /></div>
                <span className="typing-label">DistriMind is working{lastStatus ? ` · ${prettyStatus(lastStatus)}` : "..."}</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {events.length > 0 && (
          <details className="events-drawer">
            <summary className="events-summary">
              <span className="events-summary-left"><PulseIcon /> Execution activity</span>
              <span className="badge badge-neutral">{events.length} events</span>
            </summary>
            <div className="events-list">
              {events.slice(-12).reverse().map((ev, i) => (
                <div key={`${ev.at}-${i}`} className="event-row">
                  <span className={`badge ${statusBadge(ev.name === "status" ? (ev.data?.status || ev.data?.payload?.status) : ev.name)}`}>{eventLabel(ev.name)}</span>
                  <span className="event-detail">{summarizeEvent(ev)}</span>
                  <span className="event-time">{formatTime(ev.at)}</span>
                </div>
              ))}
            </div>
          </details>
        )}

        <div className="composer">
          <div className="composer-inner">
            <textarea
              ref={textareaRef}
              className="composer-input"
              placeholder={conversationId ? "Ask DistriMind anything... (Enter to send, Shift+Enter for new line)" : "Create or select a conversation first"}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={onComposerKeyDown}
              rows={1}
              disabled={!conversationId || busy}
            />
            <div className="composer-actions">
              <span className="composer-hint hide-mobile">{activeConversation?.mode === "direct" ? `Direct: ${agentLabel(activeConversation.agent_slug)}` : "Auto-routed to the best agent"}</span>
              <button className="btn btn-primary composer-send" disabled={!conversationId || busy || !question.trim()} onClick={() => handleSend()} aria-label="Send message">
                {busy ? <span className="spinner" aria-hidden="true" /> : <SendIcon />}
                <span className="hide-mobile">{busy ? "Running" : "Send"}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {mobileListOpen && <button className="mobile-scrim chat-scrim" aria-label="Close conversations" onClick={() => setMobileListOpen(false)} />}
    </div>
  );
}

function summarizeEvent(ev) {
  const d = ev.data || {};
  if (ev.name === "status") return prettyStatus(d.status || d.payload?.status || "update");
  if (d.message) return String(d.message).slice(0, 120);
  if (d.detail) return String(d.detail).slice(0, 120);
  if (d.status) return prettyStatus(d.status);
  return "Event received";
}

function MessageBubble({ message }) {
  const isUser = message.role === "user";
  const isSystem = message.role === "system";
  return (
    <div className={`message-row ${isUser ? "user" : "assistant"} ${isSystem ? "system" : ""}`}>
      {!isUser && <div className="message-avatar assistant"><SparkIcon small /></div>}
      <div className={`message-bubble ${isUser ? "user" : "assistant"} ${isSystem ? "system" : ""}`}>
        <div className="message-meta">
          <span className="message-author">{isUser ? "You" : isSystem ? "System" : "DistriMind"}</span>
          <span className="message-time">{formatTime(message.created_at)}</span>
        </div>
        <div className="message-content">{message.content}</div>
      </div>
      {isUser && <div className="message-avatar user"><UserIcon /></div>}
    </div>
  );
}

function PlusIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M12 5v14M5 12h14" strokeLinecap="round"/></svg>; }
function SendIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function SparkIcon({ small }) { const s = small ? 16 : 24; return <svg viewBox="0 0 24 24" fill="none" width={s} height={s}><path d="M12 2l1.8 4.8L18.5 8l-4 3.8 1 5.2L12 14.4 8.5 17l1-5.2L5.5 8l4.7-1.2L12 2Z" fill="currentColor" opacity=".9"/><path d="M19 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" fill="currentColor" opacity=".6"/></svg>; }
function UserIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/></svg>; }
function ListIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round"/></svg>; }
function TrashIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M3 6h18M8 6V4h8v2M7 6l1 13h8l1-13" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ArrowRightIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M5 12h14m-6-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ChatBubbleIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="24" height="24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function PulseIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M2 12h4l2 7 4-14 2 7h8" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
