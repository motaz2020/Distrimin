"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, ApiError } from "@/lib/api";
import { readToken, saveSession } from "@/lib/session";

const DEMO = {
  manager: { email: "manager@distrimin.local", password: "DemoManager!2024" },
  sales: { email: "salesrep01@distrimin.local", password: "DemoRep!2024" },
  retailer: { email: "retailer01@distrimin.local", password: "DemoRetailer!2024" },
};

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState("login");
  const [form, setForm] = useState({ email: "", password: "", full_name: "", business_name: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (readToken()) router.replace("/chat");
  }, [router]);

  function update(field, value) {
    setForm((c) => ({ ...c, [field]: value }));
  }

  function applyDemo(key) {
    const d = DEMO[key];
    setMode("login");
    setForm((c) => ({ ...c, email: d.email, password: d.password }));
    setError("");
  }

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
      setError(err instanceof ApiError ? err.message : "Unable to sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-layout">
      <section className="login-hero" aria-label="Platform overview">
        <div className="login-hero-inner">
          <p className="hero-kicker">
            <span className="hero-kicker-dot" />
            AI-Powered FMCG Intelligence
          </p>
          <h2 className="hero-title">
            Distribution, <span className="hero-title-accent">reimagined.</span>
          </h2>
          <p className="hero-lead">
            DistriMind brings forecasting, inventory, routing, pricing and retailer intelligence
            into one unified command center — powered by specialized AI agents.
          </p>

          <div className="hero-features">
            <Feature icon={<BoltIcon />} title="Multi-agent AI" text="Five specialized agents working in orchestrated harmony." />
            <Feature icon={<ChartIcon />} title="Real-time insights" text="Live dashboards built on your actual business data." />
            <Feature icon={<ShieldIcon />} title="Human-in-the-loop" text="Sensitive actions pause for manager approval before execution." />
          </div>

          <div className="hero-metrics">
            <div className="hero-metric">
              <span className="hero-metric-value">5</span>
              <span className="hero-metric-label">AI Agents</span>
            </div>
            <div className="hero-metric-divider" />
            <div className="hero-metric">
              <span className="hero-metric-value">End-to-end</span>
              <span className="hero-metric-label">FMCG Coverage</span>
            </div>
            <div className="hero-metric-divider" />
            <div className="hero-metric">
              <span className="hero-metric-value">Secure</span>
              <span className="hero-metric-label">Role-based access</span>
            </div>
          </div>
        </div>
        <div className="hero-glow hero-glow-a" aria-hidden="true" />
        <div className="hero-glow hero-glow-b" aria-hidden="true" />
      </section>

      <section className="login-panel" aria-label="Sign in">
        <div className="login-card panel">
          <div className="login-card-head">
            <p className="login-eyebrow">Welcome back</p>
            <h1 className="login-title">{mode === "login" ? "Sign in to DistriMind" : "Create your retailer account"}</h1>
            <p className="login-sub">
              {mode === "login"
                ? "Access your AI-powered operations workspace."
                : "Register as a retailer to track orders, sales and get AI support."}
            </p>
          </div>

          <div className="auth-tabs" role="tablist" aria-label="Authentication mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={`auth-tab ${mode === "login" ? "active" : ""}`}
              onClick={() => { setMode("login"); setError(""); }}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "signup"}
              className={`auth-tab ${mode === "signup" ? "active" : ""}`}
              onClick={() => { setMode("signup"); setError(""); }}
            >
              Retailer registration
            </button>
          </div>

          {error && <div className="alert alert-error" role="alert"><span className="alert-icon">!</span><span>{error}</span></div>}

          <form onSubmit={submit} className="login-form">
            {mode === "signup" && (
              <div className="form-row">
                <label className="field">
                  <span className="field-label">Full name</span>
                  <div className="input-wrap">
                    <span className="input-icon"><UserIcon /></span>
                    <input className="input has-icon" required value={form.full_name} onChange={(e) => update("full_name", e.target.value)} placeholder="Your full name" autoComplete="name" />
                  </div>
                </label>
                <label className="field">
                  <span className="field-label">Business name</span>
                  <div className="input-wrap">
                    <span className="input-icon"><StoreIcon /></span>
                    <input className="input has-icon" required value={form.business_name} onChange={(e) => update("business_name", e.target.value)} placeholder="Your store name" autoComplete="organization" />
                  </div>
                </label>
              </div>
            )}

            <label className="field">
              <span className="field-label">Email address</span>
              <div className="input-wrap">
                <span className="input-icon"><MailIcon /></span>
                <input className="input has-icon" required type="email" value={form.email} onChange={(e) => update("email", e.target.value)} placeholder="you@company.com" autoComplete="email" />
              </div>
            </label>

            <label className="field">
              <div className="field-label-row">
                <span className="field-label">Password</span>
                {mode === "signup" && <span className="field-hint">Minimum 12 characters</span>}
              </div>
              <div className="input-wrap">
                <span className="input-icon"><LockIcon /></span>
                <input
                  className="input has-icon has-trailing"
                  required
                  minLength={12}
                  type={showPassword ? "text" : "password"}
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  placeholder="Enter your password"
                  autoComplete={mode === "login" ? "current-password" : "new-password"}
                />
                <button type="button" className="input-trailing" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOffIcon /> : <EyeIcon />}
                </button>
              </div>
            </label>

            <button className="btn btn-primary btn-block login-submit" disabled={busy} type="submit">
              {busy ? (
                <><span className="spinner" aria-hidden="true" /> {mode === "login" ? "Signing in..." : "Creating account..."}</>
              ) : (
                <>{mode === "login" ? "Sign in" : "Create account"} <ArrowRightIcon /></>
              )}
            </button>
          </form>

          {mode === "login" && (
            <div className="demo-block">
              <div className="demo-divider"><span>Quick demo access</span></div>
              <div className="demo-buttons">
                <button type="button" className="demo-btn" onClick={() => applyDemo("manager")}>
                  <span className="demo-btn-role">Manager</span>
                  <span className="demo-btn-hint">Full access</span>
                </button>
                <button type="button" className="demo-btn" onClick={() => applyDemo("sales")}>
                  <span className="demo-btn-role">Sales Rep</span>
                  <span className="demo-btn-hint">Field operations</span>
                </button>
                <button type="button" className="demo-btn" onClick={() => applyDemo("retailer")}>
                  <span className="demo-btn-role">Retailer</span>
                  <span className="demo-btn-hint">Portal view</span>
                </button>
              </div>
              <p className="demo-note">Demo accounts use local development credentials.</p>
            </div>
          )}
        </div>
        <p className="login-footnote">© {new Date().getFullYear()} DistriMind. Secure AI-powered distribution management.</p>
      </section>
    </div>
  );
}

function Feature({ icon, title, text }) {
  return (
    <div className="hero-feature">
      <div className="hero-feature-icon">{icon}</div>
      <div>
        <p className="hero-feature-title">{title}</p>
        <p className="hero-feature-text">{text}</p>
      </div>
    </div>
  );
}

function MailIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M4 6h16v12H4z" strokeLinecap="round"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" strokeLinecap="round"/></svg>; }
function LockIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 1 1 8 0v4" strokeLinecap="round"/></svg>; }
function UserIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M20 21a8 8 0 0 0-16 0"/><circle cx="12" cy="7" r="4"/></svg>; }
function StoreIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M3 9l1.5-4.5h15L21 9" strokeLinecap="round"/><path d="M3 9a2 2 0 1 0 4 0 2 2 0 1 0 4 0 2 2 0 1 0 4 0 2 2 0 1 0 4 0" strokeLinecap="round"/><path d="M5 11v8h14v-8" strokeLinecap="round"/></svg>; }
function EyeIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>; }
function EyeOffIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M3 3l18 18M10.7 6.3A11.5 11.5 0 0 1 12 6c6.5 0 10 6 10 6a15.6 15.6 0 0 1-3.8 4.4M9.5 9.6A2.7 2.7 0 0 0 12 14.7c.5 0 1-.1 1.4-.4M6.2 6.3C2.8 8.2 2 12 2 12s3.5 6 10 6c1.8 0 3.4-.5 4.8-1.1" strokeLinecap="round"/></svg>; }
function ArrowRightIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M5 12h14m-6-5 5 5-5 5" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function BoltIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M13 2 4 14h7l-1 8 10-12h-7z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ChartIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M3 3v18h18"/><path d="m7 16 4-6 4 3 5-8" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ShieldIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M12 3l7 3v5c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6l7-3Z" strokeLinecap="round" strokeLinejoin="round"/><path d="m9 12 2 2 4-5" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
