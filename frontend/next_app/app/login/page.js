"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError, SESSION_EXPIRED_MESSAGE } from "@/lib/api";
import { clearSession, readToken, saveSession } from "@/lib/session";

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({
    email: "",
    password: "",
    full_name: "",
    business_name: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (readToken()) router.replace("/chat");
    // Read here, not with useSearchParams, so the page needs no Suspense boundary.
    setExpired(new URLSearchParams(window.location.search).get("expired") === "1");
  }, [router]);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      let tokens;
      if (mode === "login") {
        tokens = await api.login(form.email, form.password);
      } else {
        tokens = await api.signup({
          email: form.email,
          password: form.password,
          full_name: form.full_name,
          business_name: form.business_name,
        });
      }
      const user = await api.me(tokens.access_token);
      saveSession(tokens, user);
      router.replace("/chat");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  }

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <main className="shell">
      <section className="card auth-card">
        <h1>DistriMin</h1>
        <p className="notice">Use your manager, sales representative, or retailer account.</p>
        <div className="row">
          <button className={mode === "login" ? "active" : ""} onClick={() => setMode("login")}>Sign in</button>
          <button className={mode === "signup" ? "active" : ""} onClick={() => setMode("signup")}>Retailer registration</button>
        </div>
        {expired && !error && <div className="warning">{SESSION_EXPIRED_MESSAGE}</div>}
        {error && <div className="error">{error}</div>}
        <form onSubmit={submit}>
          {mode === "signup" && (
            <>
              <label>Full name<input required value={form.full_name} onChange={(e) => update("full_name", e.target.value)} /></label>
              <label>Business name<input required value={form.business_name} onChange={(e) => update("business_name", e.target.value)} /></label>
            </>
          )}
          <label>Email<input required type="email" value={form.email} onChange={(e) => update("email", e.target.value)} /></label>
          <label>Password<input required minLength={12} type="password" value={form.password} onChange={(e) => update("password", e.target.value)} /></label>
          <button className="primary" disabled={busy} type="submit">{busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}</button>
        </form>
        <button onClick={() => { clearSession(); router.push("/"); }}>Back</button>
      </section>
    </main>
  );
}
