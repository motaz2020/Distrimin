"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { canOpen } from "@/lib/roles";
import { readToken, readUser } from "@/lib/session";
import { rowsOf, valueOrDash } from "@/lib/format";

export default function RetailerPage() {
  const router = useRouter();
  const [token, setToken] = useState(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState(null);
  const [orders, setOrders] = useState([]);
  const [sales, setSales] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const current = readToken();
    const user = readUser();
    if (!current) {
      router.replace("/login");
      return;
    }
    if (!canOpen(user, "/retailer")) {
      router.replace("/chat");
      return;
    }
    setToken(current);
    api.business(current, "orders").then((data) => setOrders(rowsOf(data))).catch((err) => setError(err.message));
    api.business(current, "sales", { limit: 50 }).then((data) => setSales(rowsOf(data))).catch((err) => setError(err.message));
  }, [router]);

  async function ask(event) {
    event.preventDefault();
    if (!token || !question.trim()) return;
    setBusy(true);
    setError("");
    try {
      setAnswer(await api.askAgent(token, "retailer", question, {}));
      setQuestion("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to answer");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell">
      <section className="card">
        <h1>Retailer portal</h1>
        {error && <div className="error">{error}</div>}
        <form onSubmit={ask}>
          <label>Question<textarea rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} /></label>
          <button className="primary" disabled={busy} type="submit">{busy ? "Thinking..." : "Ask"}</button>
        </form>
        {answer && (
          <div className="notice">
            <p>{answer.answer}</p>
            {(answer.citations || []).map((citation, index) => (
              <div key={index}><strong>{citation.title}</strong> — {citation.excerpt}</div>
            ))}
          </div>
        )}
      </section>
      <div className="two-col">
        <section className="card">
          <h2>Orders</h2>
          <table><thead><tr><th>Status</th><th>Total</th><th>Placed</th></tr></thead><tbody>
            {orders.map((row, index) => (
              <tr key={index}><td>{valueOrDash(row.status)}</td><td>{valueOrDash(row.total_amount)}</td><td>{valueOrDash(row.ordered_at)}</td></tr>
            ))}
          </tbody></table>
        </section>
        <section className="card">
          <h2>Recent sales</h2>
          <table><thead><tr><th>Product</th><th>Quantity</th><th>Amount</th></tr></thead><tbody>
            {sales.map((row, index) => (
              <tr key={index}><td>{valueOrDash(row.product_id)}</td><td>{valueOrDash(row.quantity)}</td><td>{valueOrDash(row.amount)}</td></tr>
            ))}
          </tbody></table>
        </section>
      </div>
    </main>
  );
}
