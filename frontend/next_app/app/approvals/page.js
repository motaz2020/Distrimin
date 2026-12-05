"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatDateTime, rowsOf, shortId, titleCase, valueOrDash } from "@/lib/format";
import { readToken, readUser } from "@/lib/session";

export default function ApprovalsPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [approvals, setApprovals] = useState([]);
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState(false);

  const load = useCallback(async (t, s) => {
    setLoading(true);
    try {
      const data = await api.approvals(t, s || null);
      const items = rowsOf(data);
      setApprovals(items);
      setSelected((prev) => (prev ? items.find((i) => i.id === prev.id) || prev : null));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = readToken();
    const u = readUser();
    if (!t) { router.replace("/login"); return; }
    if (u?.role !== "manager") { router.replace("/chat"); return; }
    setToken(t);
    load(t, "").catch((err) => setError(err.message));
  }, [router, load]);

  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, expired: 0, total: approvals.length };
    approvals.forEach((a) => { const k = String(a.status || "").toLowerCase(); if (c[k] !== undefined) c[k] += 1; });
    return c;
  }, [approvals]);

  async function refresh(nextStatus = status) {
    if (!token) return;
    setError(""); setNotice("");
    try { await load(token, nextStatus); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Failed to load approvals."); }
  }

  async function decide(approved) {
    if (!token || !selected) return;
    if (!approved && !reason.trim()) { setError("A reason is required to reject a request."); return; }
    setActing(true); setError(""); setNotice("");
    try {
      await api.decideApproval(token, selected.id, approved, reason.trim() || null);
      setNotice(approved ? "Request approved. The execution will continue." : "Request rejected.");
      setSelected(null);
      setReason("");
      await load(token, status);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Decision failed.");
    } finally {
      setActing(false);
    }
  }

  return (
    <div className="dashboard-page">
      <section className="page-intro">
        <div>
          <p className="intro-greeting">Manager control</p>
          <p className="intro-text">Review agent-proposed actions before they are executed against business data.</p>
        </div>
        <div className="page-intro-actions">
          <select className="select" style={{ width: 180 }} value={status} onChange={(e) => { const v = e.target.value; setStatus(v); refresh(v); }}>
            <option value="">All statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </select>
          <button className="btn btn-secondary" onClick={() => refresh()} disabled={loading}><RefreshIcon spinning={loading} /> Refresh</button>
        </div>
      </section>

      {error && <div className="alert alert-error page-alert"><span className="alert-icon">!</span><span>{error}</span></div>}
      {notice && <div className="alert alert-success page-alert"><span className="alert-icon ok">✓</span><span>{notice}</span></div>}

      <section className="stats-grid">
        <MiniStat label="Pending" value={counts.pending} tone="warning" icon={<ClockIcon />} />
        <MiniStat label="Approved" value={counts.approved} tone="green" icon={<CheckIcon />} />
        <MiniStat label="Rejected" value={counts.rejected} tone="rose" icon={<XIcon />} />
        <MiniStat label="Total shown" value={counts.total} tone="violet" icon={<ShieldIcon />} />
      </section>

      <section className="approvals-layout">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Approval requests</h2>
              <p className="panel-subtitle">Select a request to inspect its proposed actions.</p>
            </div>
            <span className="badge badge-neutral">{approvals.length} items</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Operation</th><th>Status</th><th>Actions</th><th>Created</th><th></th></tr></thead>
              <tbody>
                {loading && <tr><td colSpan="5" className="table-empty">Loading approvals...</td></tr>}
                {!loading && approvals.length === 0 && <tr><td colSpan="5" className="table-empty">No approval requests found.</td></tr>}
                {!loading && approvals.map((item) => {
                  const actions = item.payload?.action_count ?? item.payload?.actions?.length ?? "—";
                  const active = selected?.id === item.id;
                  return (
                    <tr key={item.id} className={active ? "row-active" : ""}>
                      <td>
                        <div className="op-cell">
                          <span className="op-name">{titleCase(item.operation_type || "operation")}</span>
                          <span className="op-id mono">{shortId(item.id)}</span>
                        </div>
                      </td>
                      <td><span className={`badge ${statusTone(item.status)}`}>{titleCase(item.status)}</span></td>
                      <td>{valueOrDash(actions)}</td>
                      <td>{formatDateTime(item.created_at)}</td>
                      <td className="num"><button className={`btn btn-sm ${active ? "btn-primary" : "btn-secondary"}`} onClick={() => { setSelected(item); setError(""); setNotice(""); }}>Review</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel approval-detail">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Request detail</h2>
              <p className="panel-subtitle">Inspect payload and make a decision.</p>
            </div>
            {selected && <span className={`badge ${statusTone(selected.status)}`}>{titleCase(selected.status)}</span>}
          </div>
          <div className="panel-body">
            {!selected && (
              <div className="empty-state">
                <div className="empty-icon"><ShieldIcon /></div>
                <p className="empty-title">No request selected</p>
                <p className="empty-text">Choose an approval request from the list to review its details and take action.</p>
              </div>
            )}
            {selected && (
              <div className="approval-detail-body">
                <div className="detail-grid">
                  <Detail label="Request ID" value={shortId(selected.id)} mono />
                  <Detail label="Operation" value={titleCase(selected.operation_type)} />
                  <Detail label="Status" value={titleCase(selected.status)} />
                  <Detail label="Created" value={formatDateTime(selected.created_at)} />
                  {selected.execution_id && <Detail label="Execution" value={shortId(selected.execution_id)} mono />}
                  {selected.expires_at && <Detail label="Expires" value={formatDateTime(selected.expires_at)} />}
                </div>

                <div className="payload-block">
                  <div className="payload-head">
                    <span className="field-label">Proposed payload</span>
                    <span className="muted" style={{ fontSize: 12 }}>Review carefully before approving</span>
                  </div>
                  <pre className="payload-pre">{JSON.stringify(selected.payload ?? {}, null, 2)}</pre>
                </div>

                {String(selected.status).toLowerCase() === "pending" ? (
                  <div className="decision-block">
                    <label className="field">
                      <span className="field-label">Decision reason <span className="muted">(required for rejection)</span></span>
                      <textarea className="textarea" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Explain why you are approving or rejecting this request..." />
                    </label>
                    <div className="decision-actions">
                      <button className="btn btn-success" disabled={acting} onClick={() => decide(true)}>
                        {acting ? <span className="spinner" /> : <CheckIcon />} Approve
                      </button>
                      <button className="btn btn-danger" disabled={acting} onClick={() => decide(false)}>
                        <XIcon /> Reject
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="alert alert-info">
                    <span>This request is <strong>{titleCase(selected.status)}</strong> and can no longer be modified.</span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function Detail({ label, value, mono }) {
  return (
    <div className="detail-item">
      <span className="detail-label">{label}</span>
      <span className={`detail-value ${mono ? "mono" : ""}`}>{valueOrDash(value)}</span>
    </div>
  );
}

function MiniStat({ label, value, tone, icon }) {
  const toneClass = tone === "warning" ? "amber" : tone === "rose" ? "rose" : tone === "green" ? "green" : "";
  return (
    <div className="stat-card">
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <div className={`stat-icon ${toneClass}`}>{icon}</div>
      </div>
      <div className="stat-value">{value}</div>
      <div className="stat-meta"><span className="stat-sub">Approval requests</span></div>
    </div>
  );
}

function statusTone(status) {
  const s = String(status || "").toLowerCase();
  if (s === "approved" || s === "completed") return "badge-success";
  if (s === "pending") return "badge-warning";
  if (s === "rejected" || s === "failed" || s === "cancelled") return "badge-danger";
  if (s === "expired") return "badge-neutral";
  return "badge-neutral";
}

function RefreshIcon({ spinning }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16" style={spinning ? { animation: "spin 1s linear infinite" } : undefined}><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function ShieldIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M12 3l7 3v5c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6l7-3Z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ClockIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3" strokeLinecap="round"/></svg>; }
function CheckIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="m5 12 4 4 10-9" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function XIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16"><path d="M6 6l12 12M18 6 6 18" strokeLinecap="round"/></svg>; }
