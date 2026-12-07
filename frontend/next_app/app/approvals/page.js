"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, isSessionExpired } from "@/lib/api";
import { canOpen } from "@/lib/roles";
import { expireSession, readToken, readUser } from "@/lib/session";
import { rowsOf, valueOrDash } from "@/lib/format";

export default function ApprovalsPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [approvals, setApprovals] = useState([]);
  const [status, setStatus] = useState("");
  const [selected, setSelected] = useState(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (currentToken, currentStatus) => {
    const data = await api.approvals(currentToken, currentStatus || null);
    setApprovals(rowsOf(data));
  }, []);

  /** Expired session: go to the login page. Otherwise show a readable error. */
  const fail = useCallback(
    (err, fallback) => {
      if (isSessionExpired(err)) {
        expireSession(router);
        return;
      }
      setError(err instanceof ApiError ? err.message : fallback);
    },
    [router],
  );

  useEffect(() => {
    const current = readToken();
    const user = readUser();
    if (!current) {
      router.replace("/login");
      return;
    }
    if (!canOpen(user, "/approvals")) {
      router.replace("/chat");
      return;
    }
    setToken(current);
    load(current, "").catch((err) => fail(err, "Could not load approvals"));
  }, [router, load, fail]);

  async function decide(approved) {
    if (!token || !selected) return;
    if (!approved && !reason.trim()) {
      setError("A reason is required to reject.");
      return;
    }
    try {
      await api.decideApproval(
        token,
        selected.id,
        approved ? "approve" : "reject",
        reason.trim() || null,
      );
      setSelected(null);
      setReason("");
      await load(token, status);
    } catch (err) {
      fail(err, "Decision failed");
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <h1>Approvals</h1>
        {error && <div className="error">{error}</div>}
        <div className="row">
          <select value={status} onChange={(e) => { setStatus(e.target.value); if (token) load(token, e.target.value).catch((err) => fail(err, "Could not load approvals")); }}>
            <option value="">All</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="expired">Expired</option>
          </select>
        </div>
        <table>
          <thead><tr><th>Operation</th><th>Status</th><th>Actions</th><th>Created</th><th>Review</th></tr></thead>
          <tbody>
            {approvals.map((item) => (
              <tr key={item.id}>
                <td>{valueOrDash(item.operation_type)}</td>
                <td>{valueOrDash(item.status)}</td>
                <td>{valueOrDash(item.payload?.action_count ?? item.payload?.actions?.length)}</td>
                <td>{valueOrDash(item.created_at)}</td>
                <td><button onClick={() => setSelected(item)}>Review</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        {approvals.length === 0 && <p className="notice">No approval requests.</p>}
      </section>
      {selected && (
        <section className="card">
          <h2>Request {selected.id}</h2>
          <pre>{JSON.stringify(selected.payload, null, 2)}</pre>
          <label>Reason<textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="row">
            <button className="primary" onClick={() => decide(true)}>Approve</button>
            <button onClick={() => decide(false)}>Reject</button>
          </div>
        </section>
      )}
    </main>
  );
}
