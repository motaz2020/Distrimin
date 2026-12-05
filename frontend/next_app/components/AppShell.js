"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { clearSession, readUser } from "../lib/session";

const NAV = [
  { href: "/chat", label: "AI Console", icon: ChatIcon, roles: ["manager", "sales_rep", "retailer"] },
  { href: "/dashboards", label: "Dashboards", icon: GridIcon, roles: ["manager", "sales_rep"] },
  { href: "/approvals", label: "Approvals", icon: ShieldIcon, roles: ["manager"] },
  { href: "/retailer", label: "My Portal", icon: StoreIcon, roles: ["retailer"] },
];

const TITLES = {
  "/chat": ["AI Operations Console", "Coordinate forecasting, inventory, routing, pricing and retail intelligence."],
  "/dashboards": ["Performance Dashboards", "Live operational signals across demand, stock, pricing and delivery."],
  "/approvals": ["Approval Center", "Review agent-proposed actions before they touch business data."],
  "/retailer": ["Retailer Portal", "Track your orders, sales and get instant AI assistance."],
  "/login": ["Welcome to DistriMind", "Sign in to manage distribution with AI."],
};

function roleLabel(role) {
  if (role === "sales_rep") return "Sales Rep";
  if (!role) return "Guest";
  return role.charAt(0).toUpperCase() + role.slice(1);
}

export default function AppShell({ children }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState("dark");
  const isAuth = pathname === "/login";

  useEffect(() => {
    setUser(readUser());
    const storedTheme = window.localStorage.getItem("dm_theme");
    const storedCollapsed = window.localStorage.getItem("dm_sidebar");
    const nextTheme = storedTheme === "light" ? "light" : "dark";
    setTheme(nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    if (storedCollapsed === "1") setCollapsed(true);
  }, [pathname]);

  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const links = useMemo(() => NAV.filter((l) => l.roles.includes(user?.role)), [user?.role]);
  const title = TITLES[pathname] || ["DistriMind", "AI-powered FMCG distribution platform."];

  function toggleTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    window.localStorage.setItem("dm_theme", next);
  }

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem("dm_sidebar", next ? "1" : "0");
  }

  function signOut() {
    clearSession();
    setUser(null);
    router.replace("/login");
  }

  if (isAuth) {
    return (
      <div className="auth-shell">
        <div className="auth-ambient" aria-hidden="true">
          <span className="orb orb-a" />
          <span className="orb orb-b" />
          <span className="grid-noise" />
        </div>
        <header className="auth-top">
          <Brand />
          <button className="ghost-btn theme-btn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            <span className="hide-mobile">{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </header>
        <main className="auth-main">{children}</main>
      </div>
    );
  }

  return (
    <div className={`app-shell ${collapsed ? "is-collapsed" : ""}`}>
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="sidebar-top">
          <Brand compact={collapsed} />
          <button className="ghost-btn collapse-btn hide-mobile" onClick={toggleCollapsed} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
            {collapsed ? <ChevronRightIcon /> : <ChevronLeftIcon />}
          </button>
        </div>

        <div className="sidebar-section">
          {!collapsed && <p className="sidebar-label">Workspace</p>}
          <nav className="side-nav" aria-label="Main navigation">
            {links.map((link) => {
              const Icon = link.icon;
              const active = pathname === link.href;
              return (
                <Link key={link.href} href={link.href} className={`side-link ${active ? "active" : ""}`} title={collapsed ? link.label : undefined}>
                  <span className="side-link-icon"><Icon /></span>
                  <span className="side-link-text">{link.label}</span>
                  {active && <span className="side-active-indicator" aria-hidden="true" />}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="sidebar-spacer" />

        <div className="sidebar-foot">
          {!collapsed && (
            <div className="env-card">
              <div className="env-dot" />
              <div>
                <p className="env-title">Live workspace</p>
                <p className="env-sub">Connected to DistriMind API</p>
              </div>
            </div>
          )}
          <div className="user-card">
            <div className="avatar">{(user?.email || "U").slice(0, 1).toUpperCase()}</div>
            {!collapsed && (
              <div className="user-meta">
                <p className="user-email" title={user?.email || ""}>{user?.email || "Not signed in"}</p>
                <p className="user-role">{roleLabel(user?.role)}</p>
              </div>
            )}
            {!collapsed && user && (
              <button className="ghost-btn icon-only" onClick={signOut} aria-label="Sign out" title="Sign out">
                <LogoutIcon />
              </button>
            )}
          </div>
          {collapsed && user && (
            <button className="ghost-btn side-link signout-compact" onClick={signOut} title="Sign out">
              <span className="side-link-icon"><LogoutIcon /></span>
            </button>
          )}
        </div>
      </aside>

      {mobileOpen && <button className="mobile-scrim" aria-label="Close menu" onClick={() => setMobileOpen(false)} />}

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <button className="ghost-btn mobile-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open menu"><MenuIcon /></button>
            <div>
              <p className="eyebrow">
                <span className="eyebrow-dot" />
                DistriMind Platform
              </p>
              <h1 className="page-title">{title[0]}</h1>
              <p className="page-subtitle hide-mobile">{title[1]}</p>
            </div>
          </div>
          <div className="topbar-right">
            <div className="status-pill hide-mobile">
              <span className="pulse-dot" />
              Systems active
            </div>
            <button className="ghost-btn theme-btn" onClick={toggleTheme} aria-label="Toggle theme">
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>
            {user && (
              <div className="topbar-user hide-mobile">
                <span className="topbar-role">{roleLabel(user.role)}</span>
              </div>
            )}
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

function Brand({ compact }) {
  return (
    <Link href="/chat" className={`brand ${compact ? "compact" : ""}`} aria-label="DistriMind home">
      <span className="brand-mark">
        <svg viewBox="0 0 24 24" fill="none" width="22" height="22" aria-hidden="true">
          <path d="M12 2L3 7l9 5 9-5-9-5Z" fill="currentColor" fillOpacity=".9"/>
          <path d="M3 12l9 5 9-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
          <path d="M3 17l9 5 9-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" opacity=".7"/>
        </svg>
      </span>
      {!compact && (
        <span className="brand-name">
          <span className="brand-distri">Distri</span><span className="brand-mind">Mind</span>
        </span>
      )}
    </Link>
  );
}

function ChatIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function GridIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/></svg>; }
function ShieldIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M12 3l7 3v5c0 5-3 7.5-7 9-4-1.5-7-4-7-9V6l7-3Z" strokeLinecap="round" strokeLinejoin="round"/><path d="m9 12 2 2 4-5" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function StoreIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M3 9l1.5-4.5h15L21 9" strokeLinecap="round"/><path d="M3 9a2 2 0 1 0 4 0 2 2 0 1 0 4 0 2 2 0 1 0 4 0 2 2 0 1 0 4 0" strokeLinecap="round"/><path d="M5 11v8h14v-8M9 19v-4h6v4" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function SunIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M4.2 4.2l1.8 1.8M18 18l1.8 1.8M2 12h2.5M19.5 12H22M4.2 19.8 6 18M18 6l1.8-1.8" strokeLinecap="round"/></svg>; }
function MoonIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 1 0 9.8 9.8Z" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function LogoutIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function MenuIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="20" height="20"><path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round"/></svg>; }
function ChevronLeftIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
function ChevronRightIcon() { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" width="18" height="18"><path d="m9 6 6 6-6 6" strokeLinecap="round" strokeLinejoin="round"/></svg>; }
