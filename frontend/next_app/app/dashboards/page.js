"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { formatCurrency, formatDate, formatNumber, rowsOf, titleCase, valueOrDash } from "@/lib/format";
import { readToken, readUser } from "@/lib/session";

const AGENT_CARDS = [
  { slug: "forecasting", label: "Demand Forecast", question: "What demand should we expect over the next 30 days?", color: "violet" },
  { slug: "inventory", label: "Inventory Health", question: "Which products need replenishment?", color: "cyan" },
  { slug: "routing", label: "Route Planning", question: "Optimize today's delivery routes.", color: "green" },
  { slug: "pricing", label: "Pricing Review", question: "Review prices for margin and discount risks.", color: "amber" },
];

export default function DashboardsPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [agentBusy, setAgentBusy] = useState(null);
  const [agentResults, setAgentResults] = useState({});
  const [snapshot, setSnapshot] = useState({ products: [], orders: [], sales: [], inventory: [], deliveries: [] });

  const loadSnapshot = useCallback(async (t) => {
    const [products, orders, sales, inventory, deliveries] = await Promise.all([
      api.business(t, "products", { page: 1, page_size: 200 }).catch(() => []),
      api.business(t, "orders", { limit: 200 }).catch(() => []),
      api.business(t, "sales", { limit: 500 }).catch(() => []),
      api.business(t, "inventory").catch(() => []),
      api.business(t, "deliveries", { limit: 200 }).catch(() => []),
    ]);
    setSnapshot({
      products: rowsOf(products),
      orders: rowsOf(orders),
      sales: rowsOf(sales),
      inventory: rowsOf(inventory),
      deliveries: rowsOf(deliveries),
    });
  }, []);

  useEffect(() => {
    const t = readToken();
    const u = readUser();
    if (!t) { router.replace("/login"); return; }
    if (!["manager", "sales_rep"].includes(u?.role)) { router.replace("/chat"); return; }
    setToken(t);
    setUser(u);
    (async () => {
      try { await loadSnapshot(t); }
      catch (err) { setError(err instanceof ApiError ? err.message : "Failed to load dashboard data."); }
      finally { setLoading(false); }
    })();
  }, [router, loadSnapshot]);

  const kpis = useMemo(() => computeKpis(snapshot), [snapshot]);
  const salesTrend = useMemo(() => buildSalesTrend(snapshot.sales), [snapshot.sales]);
  const orderStatus = useMemo(() => buildOrderStatus(snapshot.orders), [snapshot.orders]);
  const inventoryRisk = useMemo(() => buildInventoryRisk(snapshot.inventory, snapshot.products), [snapshot.inventory, snapshot.products]);
  const topProducts = useMemo(() => buildTopProducts(snapshot.sales, snapshot.products), [snapshot.sales, snapshot.products]);
  const recentOrders = useMemo(() => [...snapshot.orders].sort((a,b) => String(b.ordered_at||"").localeCompare(String(a.ordered_at||""))).slice(0, 6), [snapshot.orders]);
  const recentDeliveries = useMemo(() => [...snapshot.deliveries].sort((a,b) => String(b.planned_date||"").localeCompare(String(a.planned_date||""))).slice(0, 6), [snapshot.deliveries]);

  async function runAgent(slug, question) {
    if (!token) return;
    setAgentBusy(slug);
    setError("");
    try {
      const result = await api.askAgent(token, slug, question, {});
      setAgentResults((prev) => ({ ...prev, [slug]: result }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Agent request failed.");
    } finally {
      setAgentBusy(null);
    }
  }

  async function refreshAll() {
    if (!token) return;
    setLoading(true);
    setError("");
    try { await loadSnapshot(token); }
    catch (err) { setError(err instanceof ApiError ? err.message : "Refresh failed."); }
    finally { setLoading(false); }
  }

  return (
    <div className="dashboard-page">
      <section className="page-intro">
        <div>
          <p className="intro-greeting">Overview {user?.email ? <span className="intro-name">· {user.email}</span> : ""}</p>
          <p className="intro-text">Live operational metrics from your DistriMind workspace. Run agent analyses for deeper insights.</p>
        </div>
        <div className="page-intro-actions">
          <button className="btn btn-secondary" onClick={refreshAll} disabled={loading}>
            <RefreshIcon spinning={loading} /> {loading ? "Refreshing..." : "Refresh data"}
          </button>
        </div>
      </section>

      {error && <div className="alert alert-error page-alert"><span className="alert-icon">!</span><span>{error}</span></div>}

      <section className="stats-grid">
        <StatCard label="Total Revenue" value={formatCurrency(kpis.revenue)} sub="From recorded sales" delta={kpis.revenueDelta} icon={<MoneyIcon />} color="violet" loading={loading} />
        <StatCard label="Orders" value={formatNumber(kpis.orderCount)} sub={`${kpis.openOrders} open / in progress`} delta={kpis.orderDelta} icon={<OrderIcon />} color="cyan" loading={loading} />
        <StatCard label="Inventory Units" value={formatNumber(kpis.inventoryUnits)} sub={`${kpis.lowStock} low-stock items`} delta={kpis.lowStock > 0 ? { value: `${kpis.lowStock} low`, tone: "down" } : { value: "Healthy", tone: "up" }} icon={<BoxIcon />} color="green" loading={loading} />
        <StatCard label="Deliveries" value={formatNumber(kpis.deliveryCount)} sub={`${kpis.pendingDeliveries} pending / planned`} delta={kpis.deliveryDelta} icon={<TruckIcon />} color="amber" loading={loading} />
      </section>

      <section className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Sales performance</h2>
              <p className="panel-subtitle">Daily revenue from recorded sales transactions.</p>
            </div>
            <span className="badge badge-neutral">{salesTrend.length} days</span>
          </div>
          <div className="panel-body">
            {loading ? <ChartSkeleton /> : salesTrend.length > 0 ? <AreaChart data={salesTrend} /> : <EmptyInline text="No sales data available yet." />}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Order status</h2>
              <p className="panel-subtitle">Current distribution of orders by status.</p>
            </div>
            <span className="badge badge-neutral">{snapshot.orders.length} total</span>
          </div>
          <div className="panel-body">
            {loading ? <ChartSkeleton /> : orderStatus.length > 0 ? <DonutChart data={orderStatus} /> : <EmptyInline text="No orders found." />}
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Top products by revenue</h2>
              <p className="panel-subtitle">Best-performing products based on sales amount.</p>
            </div>
          </div>
          <div className="panel-body">
            {loading ? <ChartSkeleton /> : topProducts.length > 0 ? <HBarChart data={topProducts} /> : <EmptyInline text="No product sales to rank yet." />}
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Inventory risk</h2>
              <p className="panel-subtitle">Lowest available stock items that may need attention.</p>
            </div>
          </div>
          <div className="panel-body">
            {loading ? <ChartSkeleton /> : inventoryRisk.length > 0 ? <HBarChart data={inventoryRisk} valueLabel="units" color="cyan" /> : <EmptyInline text="No inventory records available." />}
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">AI agent insights</h2>
            <p className="panel-subtitle">Run live agent analyses on top of your real business data.</p>
          </div>
        </div>
        <div className="panel-body">
          <div className="agent-grid">
            {AGENT_CARDS.map((a) => {
              const result = agentResults[a.slug];
              return (
                <div key={a.slug} className="agent-card">
                  <div className="agent-card-top">
                    <div className={`agent-card-icon ${a.color}`}><AgentIcon slug={a.slug} /></div>
                    <span className={`badge badge-${a.color === "green" ? "success" : a.color === "amber" ? "warning" : a.color}`}>{a.label}</span>
                  </div>
                  <p className="agent-card-q">{a.question}</p>
                  <button className="btn btn-secondary btn-sm" disabled={agentBusy === a.slug} onClick={() => runAgent(a.slug, a.question)}>
                    {agentBusy === a.slug ? <><span className="spinner" /> Running...</> : "Run analysis"}
                  </button>
                  {result && (
                    <div className="agent-result">
                      <p className="agent-answer">{result.answer || "Analysis complete."}</p>
                      <AgentDataPreview slug={a.slug} data={result.data} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section className="grid-2">
        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Recent orders</h2>
              <p className="panel-subtitle">Latest orders across your scope.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Order</th><th>Status</th><th>Date</th><th className="num">Total</th></tr></thead>
              <tbody>
                {recentOrders.length === 0 && <tr><td colSpan="4" className="table-empty">No orders available.</td></tr>}
                {recentOrders.map((o, i) => (
                  <tr key={o.id || i}>
                    <td className="mono">{short(o.id)}</td>
                    <td><span className={`badge ${statusTone(o.status)}`}>{titleCase(o.status)}</span></td>
                    <td>{formatDate(o.ordered_at)}</td>
                    <td className="num">{formatCurrency(o.total_amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Delivery schedule</h2>
              <p className="panel-subtitle">Upcoming and recent planned deliveries.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Delivery</th><th>Status</th><th>Planned</th><th className="num">Distance</th></tr></thead>
              <tbody>
                {recentDeliveries.length === 0 && <tr><td colSpan="4" className="table-empty">No deliveries available.</td></tr>}
                {recentDeliveries.map((d, i) => (
                  <tr key={d.id || i}>
                    <td className="mono">{short(d.id)}</td>
                    <td><span className={`badge ${statusTone(d.status)}`}>{titleCase(d.status)}</span></td>
                    <td>{formatDate(d.planned_date)}</td>
                    <td className="num">{d.distance_km != null ? `${formatNumber(d.distance_km)} km` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

function short(v) { if (!v) return "—"; const s = String(v); return s.length > 10 ? `${s.slice(0, 8)}…` : s; }

function statusTone(status) {
  const s = String(status || "").toLowerCase();
  if (["completed", "delivered", "paid", "active"].includes(s)) return "badge-success";
  if (["pending", "planned", "processing", "draft"].includes(s)) return "badge-warning";
  if (["cancelled", "failed", "overdue"].includes(s)) return "badge-danger";
  if (["in_transit", "shipped", "approved"].includes(s)) return "badge-cyan";
  return "badge-neutral";
}

function computeKpis({ products, orders, sales, inventory, deliveries }) {
  const revenue = sales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
  const orderCount = orders.length;
  const openOrders = orders.filter((o) => ["pending", "processing", "planned", "draft"].includes(String(o.status).toLowerCase())).length;
  const inventoryUnits = inventory.reduce((sum, i) => sum + (Number(i.available_quantity ?? i.quantity_on_hand) || 0), 0);
  const lowStock = inventory.filter((i) => (Number(i.available_quantity ?? i.quantity_on_hand) || 0) <= 20).length;
  const deliveryCount = deliveries.length;
  const pendingDeliveries = deliveries.filter((d) => ["pending", "planned", "in_transit"].includes(String(d.status).toLowerCase())).length;

  // naive deltas based on recent vs older half of data
  const orderDelta = pctDeltaByDate(orders, "ordered_at", "total_amount");
  const revenueDelta = pctDeltaByDate(sales, "sold_on", "amount");
  const deliveryDelta = { value: pendingDeliveries > 0 ? `${pendingDeliveries} active` : "On track", tone: pendingDeliveries > 0 ? "warn" : "up" };
  return { revenue, revenueDelta, orderCount, openOrders, orderDelta, inventoryUnits, lowStock, deliveryCount, pendingDeliveries, deliveryDelta };
}

function pctDeltaByDate(items, dateKey, valueKey) {
  if (!items || items.length < 2) return { value: "Live data", tone: "neutral" };
  const sorted = [...items].filter((i) => i[dateKey]).sort((a,b) => String(a[dateKey]).localeCompare(String(b[dateKey])));
  if (sorted.length < 2) return { value: "Live data", tone: "neutral" };
  const mid = Math.floor(sorted.length / 2);
  const older = sorted.slice(0, mid);
  const recent = sorted.slice(mid);
  const sum = (arr) => arr.reduce((n, i) => n + (Number(i[valueKey]) || 1), 0); // count when no value
  const a = sum(older);
  const b = sum(recent);
  if (a === 0) return { value: "New", tone: "up" };
  const pct = ((b - a) / a) * 100;
  const sign = pct >= 0 ? "+" : "";
  return { value: `${sign}${pct.toFixed(0)}%`, tone: pct >= 0 ? "up" : "down" };
}

function buildSalesTrend(sales) {
  const map = new Map();
  sales.forEach((s) => {
    const day = String(s.sold_on || "").slice(0, 10);
    if (!day) return;
    map.set(day, (map.get(day) || 0) + (Number(s.amount) || 0));
  });
  return [...map.entries()]
    .sort((a,b) => a[0].localeCompare(b[0]))
    .slice(-14)
    .map(([label, value]) => ({ label: label.slice(5), value, full: label }));
}

function buildOrderStatus(orders) {
  const map = new Map();
  orders.forEach((o) => {
    const k = titleCase(o.status || "unknown");
    map.set(k, (map.get(k) || 0) + 1);
  });
  const palette = ["#7c3aed", "#22d3ee", "#34d399", "#fbbf24", "#fb7185", "#818cf8"];
  return [...map.entries()].map(([label, value], i) => ({ label, value, color: palette[i % palette.length] }));
}

function buildTopProducts(sales, products) {
  const names = new Map(products.map((p) => [p.id, p.name || p.sku || String(p.id).slice(0,8)]));
  const map = new Map();
  sales.forEach((s) => {
    const k = s.product_id;
    if (!k) return;
    map.set(k, (map.get(k) || 0) + (Number(s.amount) || 0));
  });
  return [...map.entries()]
    .map(([id, value]) => ({ label: names.get(id) || short(id), value }))
    .sort((a,b) => b.value - a.value)
    .slice(0, 6);
}

function buildInventoryRisk(inventory, products) {
  const names = new Map(products.map((p) => [p.id, p.name || p.sku || String(p.id).slice(0,8)]));
  return [...inventory]
    .map((i) => ({
      label: names.get(i.product_id) || short(i.product_id),
      value: Number(i.available_quantity ?? i.quantity_on_hand) || 0,
    }))
    .sort((a,b) => a.value - b.value)
    .slice(0, 6);
}

function StatCard({ label, value, sub, delta, icon, color, loading }) {
  return (
    <div className="stat-card" style={{ "--stat-color": `var(--${color === "green" ? "success" : color === "amber" ? "warning" : color === "cyan" ? "accent" : "primary"})` }}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        <div className={`stat-icon ${color === "cyan" ? "cyan" : color === "green" ? "green" : color === "amber" ? "amber" : ""}`}>{icon}</div>
      </div>
      {loading ? (
        <div className="skeleton skeleton-line lg" style={{ width: "60%", marginBottom: 10 }} />
      ) : (
        <div className="stat-value">{value}</div>
      )}
      <div className="stat-meta">
        {delta && delta.tone !== "neutral" && (
          <span className={`stat-delta ${delta.tone === "down" ? "down" : "up"}`}>
            {delta.tone === "down" ? "↓" : "↑"} {delta.value}
          </span>
        )}
        {delta?.tone === "neutral" && <span className="stat-sub">{delta.value}</span>}
        <span className="stat-sub">{sub}</span>
      </div>
    </div>
  );
}

function AreaChart({ data }) {
  const w = 640; const h = 240; const pad = { t: 20, r: 20, b: 34, l: 44 };
  const max = Math.max(...data.map((d) => d.value), 1);
  const points = data.map((d, i) => {
    const x = pad.l + (i * (w - pad.l - pad.r)) / Math.max(data.length - 1, 1);
    const y = pad.t + (1 - d.value / max) * (h - pad.t - pad.b);
    return { x, y, ...d };
  });
  const line = points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${points[points.length-1].x.toFixed(1)} ${(h - pad.b).toFixed(1)} L ${points[0].x.toFixed(1)} ${(h - pad.b).toFixed(1)} Z`;
  const ticks = 4;
  return (
    <div className="chart-wrap">
      <svg viewBox={`0 0 ${w} ${h}`} className="chart-svg" role="img" aria-label="Sales trend chart">
        <defs>
          <linearGradient id="areaFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="lineStroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#7c3aed" />
            <stop offset="100%" stopColor="#22d3ee" />
          </linearGradient>
        </defs>
        {Array.from({ length: ticks + 1 }).map((_, i) => {
          const y = pad.t + (i * (h - pad.t - pad.b)) / ticks;
          const val = max - (i * max) / ticks;
          return (
            <g key={i}>
              <line x1={pad.l} y1={y} x2={w - pad.r} y2={y} stroke="rgba(148,163,184,0.12)" strokeDasharray="4 4" />
              <text x={pad.l - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#94a3b8">{formatCompact(val)}</text>
            </g>
          );
        })}
        <path d={area} fill="url(#areaFill)" />
        <path d={line} fill="none" stroke="url(#lineStroke)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={p.x} cy={p.y} r="3" fill="#22d3ee" />
            {(i % Math.ceil(points.length / 7) === 0 || i === points.length - 1) && (
              <text x={p.x} y={h - 8} textAnchor="middle" fontSize="10" fill="#94a3b8">{p.label}</text>
            )}
          </g>
        ))}
      </svg>
    </div>
  );
}

function DonutChart({ data }) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const size = 220; const r = 84; const cx = size / 2; const cy = size / 2; const sw = 26;
  let offset = -Math.PI / 2;
  const arcs = data.map((d) => {
    const angle = (d.value / total) * Math.PI * 2;
    const start = offset;
    const end = offset + angle;
    offset = end;
    const large = angle > Math.PI ? 1 : 0;
    const x1 = cx + r * Math.cos(start);
    const y1 = cy + r * Math.sin(start);
    const x2 = cx + r * Math.cos(end);
    const y2 = cy + r * Math.sin(end);
    const path = `M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
    return { ...d, path };
  });
  return (
    <div className="donut-wrap">
      <svg viewBox={`0 0 ${size} ${size}`} className="donut-svg" role="img" aria-label="Order status distribution">
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(148,163,184,0.1)" strokeWidth={sw} />
        {arcs.map((a, i) => (
          <path key={i} d={a.path} fill="none" stroke={a.color} strokeWidth={sw} strokeLinecap="butt" />
        ))}
        <text x={cx} y={cy - 2} textAnchor="middle" fontSize="22" fontWeight="800" fill="var(--text)">{total}</text>
        <text x={cx} y={cy + 16} textAnchor="middle" fontSize="10" fill="#94a3b8">ORDERS</text>
      </svg>
      <div className="donut-legend">
        {data.map((d, i) => (
          <div key={i} className="legend-item">
            <span className="legend-dot" style={{ background: d.color }} />
            <span className="legend-label">{d.label}</span>
            <span className="legend-value">{d.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function HBarChart({ data, valueLabel = "", color = "violet" }) {
  const max = Math.max(...data.map((d) => d.value), 1);
  const grad = color === "cyan" ? "linear-gradient(90deg, #22d3ee, #6366f1)" : "linear-gradient(90deg, #7c3aed, #22d3ee)";
  return (
    <div className="hbar-list">
      {data.map((d, i) => (
        <div key={i} className="hbar-row">
          <div className="hbar-label" title={d.label}>{d.label}</div>
          <div className="hbar-track">
            <div className="hbar-fill" style={{ width: `${(d.value / max) * 100}%`, background: grad }} />
          </div>
          <div className="hbar-value">{formatNumber(d.value)}{valueLabel ? ` ${valueLabel}` : ""}</div>
        </div>
      ))}
    </div>
  );
}

function AgentDataPreview({ slug, data }) {
  if (!data || typeof data !== "object") return null;
  if (slug === "forecasting") {
    const rows = rowsOf(data.products || data.forecasts || data.items).slice(0, 4);
    if (rows.length === 0) return null;
    return <MiniTable rows={rows} cols={[["sku","SKU"],["predicted","Forecast"]]} />;
  }
  if (slug === "inventory") {
    const rows = rowsOf(data.recommendations || data.items).slice(0, 4);
    if (rows.length === 0) return null;
    return <MiniTable rows={rows} cols={[["sku","SKU"],["reorder_quantity","Reorder"]]} />;
  }
  if (slug === "pricing") {
    const rows = rowsOf(data.reviews || data.items).slice(0, 4);
    if (rows.length === 0) return null;
    return <MiniTable rows={rows} cols={[["sku","SKU"],["recommended_price","Price"]]} />;
  }
  if (slug === "routing") {
    const routes = rowsOf(data.routes).slice(0, 3);
    if (routes.length === 0) return null;
    return (
      <ul className="mini-list">
        {routes.map((r, i) => <li key={i}>Vehicle {valueOrDash(r.vehicle_id)} · {rowsOf(r.stops).length} stops</li>)}
      </ul>
    );
  }
  return null;
}

function MiniTable({ rows, cols }) {
  return (
    <div className="mini-table-wrap">
      <table className="mini-table">
        <thead><tr>{cols.map(([,label]) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map(([k]) => <td key={k}>{valueOrDash(r[k])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function EmptyInline({ text }) { return <div className="empty-inline">{text}</div>; }
function ChartSkeleton() { return <div className="skeleton" style={{ height: 240, borderRadius: 12 }} />; }
function formatCompact(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  if (Math.abs(num) >= 1000000) return `${(num/1000000).toFixed(1)}M`;
  if (Math.abs(num) >= 1000) return `${(num/1000).toFixed(1)}k`;
  return num.toFixed(0);
}

function RefreshIcon({ spinning }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="16" height="16" style={spinning ? { animation: "spin 1s linear infinite" } : undefined}><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6" strokeLinecap="round" strokeLinejoin="round"/></svg>;
}
function MoneyIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" strokeLinecap="round"/></svg>; }
function OrderIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M6 7V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2"/><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M16 11a4 4 0 0 1-8 0" strokeLinecap="round"/></svg>; }
function BoxIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M21 8 12 13 3 8l9-5 9 5Z"/><path d="m21 8-9 5-9-5M12 13v8" strokeLinecap="round"/><path d="M3 8v8l9 5 9-5V8" strokeLinecap="round"/></svg>; }
function TruckIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M14 18V6a2 2 0 0 0-2-2H4v14h10Z"/><path d="M14 9h4l3 4v5h-7V9Z"/><circle cx="7.5" cy="18" r="2"/><circle cx="17.5" cy="18" r="2"/></svg>; }
function AgentIcon({ slug }) {
  const common = { width: 20, height: 20, fill: "none", stroke: "currentColor", strokeWidth: 1.8 };
  if (slug === "forecasting") return <svg viewBox="0 0 24 24" {...common}><path d="M3 3v18h18"/><path d="m7 16 4-6 4 3 5-8" strokeLinecap="round"/></svg>;
  if (slug === "inventory") return <svg viewBox="0 0 24 24" {...common}><path d="M21 8 12 13 3 8l9-5 9 5ZM3 8v8l9 5 9-5V8M12 13v8" strokeLinecap="round"/></svg>;
  if (slug === "routing") return <svg viewBox="0 0 24 24" {...common}><circle cx="6" cy="6" r="2"/><circle cx="18" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 6h8M18 8v8M8 18h8" strokeLinecap="round"/></svg>;
  return <svg viewBox="0 0 24 24" {...common}><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" strokeLinecap="round"/></svg>;
}
