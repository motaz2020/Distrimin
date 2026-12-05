"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatCurrency, formatDate, formatDateTime, formatNumber, rowsOf, shortId, titleCase, valueOrDash } from "@/lib/format";
import { readToken, readUser } from "@/lib/session";

export default function RetailerPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [orders, setOrders] = useState([]);
  const [sales, setSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    const t = readToken();
    const u = readUser();
    if (!t) { router.replace("/login"); return; }
    if (u?.role !== "retailer") { router.replace("/chat"); return; }
    setToken(t);
    setUser(u);
    (async () => {
      try {
        const [ordersData, salesData] = await Promise.all([
          api.business(t, "orders"),
          api.business(t, "sales", { limit: 50 }),
        ]);
        setOrders(rowsOf(ordersData));
        setSales(rowsOf(salesData));
      } catch (err) {
        setError(err instanceof ApiError ? err.message : "Failed to load your data.");
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  const stats = useMemo(() => {
    const totalSpend = sales.reduce((s, x) => s + (Number(x.amount) || 0), 0);
    const openOrders = orders.filter((o) => ["pending", "processing", "planned", "draft"].includes(String(o.status).toLowerCase())).length;
    const delivered = orders.filter((o) => ["delivered", "completed"].includes(String(o.status).toLowerCase())).length;
    return { totalSpend, orderCount: orders.length, openOrders, delivered, salesCount: sales.length };
  }, [orders, sales]);

  async function ask(e) {
    e.preventDefault();
    if (!token || !question.trim() || asking) return;
    setAsking(true);
    setError("");
    try {
      const result = await api.askAgent(token, "retailer", question.trim(), {});
      setAnswer(result);
      setQuestion("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to get an answer right now.");
    } finally {
      setAsking(false);
    }
  }

  const suggestions = [
    "What products are available for me to order?",
    "Show the status of my recent orders.",
    "Which products do I purchase most often?",
  ];

  return (
    <div className="dashboard-page">
      <section className="page-intro">
        <div>
          <p className="intro-greeting">Retailer workspace {user?.email ? <span className="intro-name">· {user.email}</span> : ""}</p>
          <p className="intro-text">Track your orders and purchases, and ask the DistriMind assistant for help.</p>
        </div>
      </section>

      {error && <div className="alert alert-error page-alert"><span className="alert-icon">!</span><span>{error}</span></div>}

      <section className="stats-grid">
        <StatCard label="Total Spend" value={formatCurrency(stats.totalSpend)} sub="Based on recorded purchases" icon={<MoneyIcon />} color="violet" loading={loading} />
        <StatCard label="Orders" value={formatNumber(stats.orderCount)} sub={`${stats.openOrders} open orders`} icon={<OrderIcon />} color="cyan" loading={loading} />
        <StatCard label="Delivered" value={formatNumber(stats.delivered)} sub="Completed deliveries" icon={<CheckCircleIcon />} color="green" loading={loading} />
        <StatCard label="Purchase Records" value={formatNumber(stats.salesCount)} sub="Recent sales transactions" icon={<BagIcon />} color="amber" loading={loading} />
      </section>

      <section className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Ask DistriMind</h2>
              <p className="panel-subtitle">Get answers about products, orders, and your account.</p>
            </div>
            <span className="badge badge-violet">Retailer Agent</span>
          </div>
          <div className="panel-body retailer-ask">
            <div className="suggestion-chips">
              {suggestions.map((s) => (
                <button key={s} type="button" className="chip" onClick={() => setQuestion(s)}>{s}</button>
              ))}
            </div>
            <form onSubmit={ask} className="ask-form">
              <label className="field">
                <span className="field-label">Your question</span>
                <textarea className="textarea" rows={4} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask about products, availability, orders..." />
              </label>
              <div className="ask-actions">
                <span className="muted" style={{ fontSize: 12 }}>Answers are based on your account data.</span>
                <button className="btn btn-primary" disabled={asking || !question.trim()} type="submit">
                  {asking ? <><span className="spinner" /> Thinking...</> : <><SparkIcon /> Ask assistant</>}
                </button>
              </div>
            </form>

            {answer && (
              <div className="answer-card">
                <div className="answer-head">
                  <div className="answer-head-left">
                    <span className="answer-icon"><SparkIcon /></span>
                    <div>
                      <p className="answer-title">Assistant response</p>
                      <p className="answer-sub">From {valueOrDash(answer.agent || "retailer")} agent</p>
                    </div>
                  </div>
                </div>
                <div className="answer-body">{answer.answer || "No answer returned."}</div>
                {Array.isArray(answer.citations) && answer.citations.length > 0 && (
                  <div className="citations">
                    <p className="citations-title">Sources</p>
                    <div className="citations-list">
                      {answer.citations.map((c, i) => (
                        <div key={i} className="citation">
                          <span className="citation-marker">{i + 1}</span>
                          <div>
                            <p className="citation-title">{valueOrDash(c.title || c.source || "Source")}</p>
                            {c.excerpt && <p className="citation-excerpt">{c.excerpt}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Recent purchases</h2>
              <p className="panel-subtitle">Your latest recorded sales transactions.</p>
            </div>
            <span className="badge badge-neutral">{sales.length} records</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Product</th><th>Date</th><th className="num">Qty</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {loading && <tr><td colSpan="4" className="table-empty">Loading purchases...</td></tr>}
                {!loading && sales.length === 0 && <tr><td colSpan="4" className="table-empty">No purchase records found.</td></tr>}
                {!loading && sales.slice(0, 8).map((row, i) => (
                  <tr key={row.id || i}>
                    <td className="mono">{shortId(row.product_id)}</td>
                    <td>{formatDate(row.sold_on)}</td>
                    <td className="num">{formatNumber(row.quantity)}</td>
                    <td className="num">{formatCurrency(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">My orders</h2>
            <p className="panel-subtitle">Orders placed on your account.</p>
          </div>
          <span className="badge badge-neutral">{orders.length} orders</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Order</th><th>Status</th><th>Ordered</th><th>Required by</th><th className="num">Total</th></tr></thead>
            <tbody>
              {loading && <tr><td colSpan="5" className="table-empty">Loading orders...</td></tr>}
              {!loading && orders.length === 0 && <tr><td colSpan="5" className="table-empty">No orders found.</td></tr>}
              {!loading && orders.map((row, i) => (
                <tr key={row.id || i}>
                  <td className="mono">{shortId(row.id)}</td>
                  <td><span className={`badge ${statusTone(row.status)}`}>{titleCase(row.status)}</span></td>
                  <td>{formatDateTime(row.ordered_at)}</td>
                  <td>{formatDate(row.required_by)}</td>
                  <td className="num">{formatCurrency(row.total_amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function StatCard({ label, value, sub, icon, color, loading }) {
  return (
    <div className="stat-card" style={{ "--stat-color": `var(--${color === "green" ? "success" : color === "amber" ? "warning" : color === "cyan" ? "accent" : "primary"})` }}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <div className={`stat-icon ${color === "cyan" ? "cyan" : color === "green" ? "green" : color === "amber" ? "amber" : ""}`}>{icon}</div>
      </div>
      {loading ? <div className="skeleton skeleton-line lg" style={{ width: "60%", marginBottom: 10 }} /> : <div className="stat-value">{value}</div>}
      <div className="stat-meta"><span className="stat-sub">{sub}</span></div>
    </div>
  );
}

function statusTone(status) {
  const s = String(status || "").toLowerCase();
  if (["completed", "delivered", "paid", "active", "approved"].includes(s)) return "badge-success";
  if (["pending", "planned", "processing", "draft", "in_transit", "shipped"].includes(s)) return "badge-warning";
  if (["cancelled", "failed", "overdue", "rejected"].includes(s)) return "badge-danger";
  return "badge-neutral";
}

function SparkIcon() { return <svg viewBox="0 0 24 24" fill="none" width="16" height="16"><path d="M12 2l1.8 4.8L18.5 8l-4 3.8 1 5.2L12 14.4 8.5 17l1-5.2L5.5 8l4.7-1.2L12 2Z" fill="currentColor" opacity=".9"/><path d="M19 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" fill="currentColor" opacity=".6"/></svg>; }
function MoneyIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" strokeLinecap="round"/></svg>; }
function OrderIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M6 7V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2"/><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M16 11a4 4 0 0 1-8 0" strokeLinecap="round"/></svg>; }
function CheckCircleIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function BagIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M6 8V6a6 6 0 1 1 12 0v2"/><path d="M3 8h18l-1 13H4L3 8Z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
