"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { canOpen } from "@/lib/roles";
import { readToken, readUser } from "@/lib/session";
import { rowsOf, valueOrDash } from "@/lib/format";

const SECTIONS = [
  ["forecasting", "Forecast", "What demand should we expect over the next 30 days?"],
  ["inventory", "Inventory", "Which products need replenishment?"],
  ["routing", "Routing", "Optimize today's delivery routes."],
  ["pricing", "Pricing", "Review prices for margin and discount risks."],
];

function Bars({ rows, label, value }) {
  const numeric = rows.map((row) => Number(row[value]) || 0);
  const max = Math.max(...numeric, 1);
  return (
    <div className="list">
      {rows.map((row, index) => (
        <div key={index}>
          <div className="row"><span>{row[label] ?? "—"}</span><strong>{valueOrDash(row[value])}</strong></div>
          <div className="bar"><span style={{ width: `${(numeric[index] / max) * 100}%` }} /></div>
        </div>
      ))}
    </div>
  );
}

export default function DashboardsPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [results, setResults] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    const current = readToken();
    const user = readUser();
    if (!current) {
      router.replace("/login");
      return;
    }
    if (!canOpen(user, "/dashboards")) {
      router.replace("/chat");
      return;
    }
    setToken(current);
  }, [router]);

  const run = useCallback(async (slug, question) => {
    if (!token) return;
    setBusy(slug);
    setError("");
    try {
      const result = await api.askAgent(token, slug, question, {});
      setResults((current) => ({ ...current, [slug]: result }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Agent request failed");
    } finally {
      setBusy(null);
    }
  }, [token]);

  const forecastRows = rowsOf(results.forecasting?.data?.products);
  const inventoryRows = rowsOf(results.inventory?.data?.recommendations);
  const pricingRows = rowsOf(results.pricing?.data?.reviews);
  const routes = rowsOf(results.routing?.data?.routes);

  return (
    <main className="shell">
      <section className="card"><h1>Analytics dashboards</h1>{error && <div className="error">{error}</div>}</section>
      {SECTIONS.map(([slug, label, question]) => (
        <section key={slug} className="card">
          <div className="row">
            <h2>{label}</h2>
            <button className="primary" disabled={busy === slug} onClick={() => run(slug, question)}>
              {busy === slug ? "Running..." : "Refresh"}
            </button>
          </div>
          {slug === "forecasting" && <Bars rows={forecastRows} label="sku" value="predicted" />}
          {slug === "inventory" && <Bars rows={inventoryRows} label="sku" value="reorder_quantity" />}
          {slug === "pricing" && (
            <table><thead><tr><th>SKU</th><th>Status</th><th>Recommended</th></tr></thead><tbody>
              {pricingRows.map((row, index) => (
                <tr key={index}><td>{valueOrDash(row.sku)}</td><td>{valueOrDash(row.status)}</td><td>{valueOrDash(row.recommended_price)}</td></tr>
              ))}
            </tbody></table>
          )}
          {slug === "routing" && (
            <div className="list">
              {routes.map((route, index) => (
                <div key={index}>
                  <strong>Vehicle {valueOrDash(route.vehicle_id)}</strong>
                  <Bars rows={rowsOf(route.stops)} label="delivery_id" value="distance_from_previous_km" />
                </div>
              ))}
              {routes.length === 0 && <p className="notice">No routes computed.</p>}
            </div>
          )}
        </section>
      ))}
    </main>
  );
}
