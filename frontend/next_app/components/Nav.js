"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { clearSession, readUser } from "../lib/session";

const LINKS = [
  { href: "/chat", label: "Chat", roles: ["manager", "sales_rep", "retailer"] },
  { href: "/approvals", label: "Approvals", roles: ["manager"] },
  { href: "/dashboards", label: "Dashboards", roles: ["manager", "sales_rep"] },
  { href: "/retailer", label: "Retailer view", roles: ["retailer"] },
];

export default function Nav() {
  const pathname = usePathname();
  const user = readUser();
  const role = user?.role;

  return (
    <header className="topbar">
      <Link href="/chat" className="brand">DistriMin</Link>
      <nav>
        {LINKS.filter((link) => link.roles.includes(role)).map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={pathname === link.href ? "active" : ""}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      {user && (
        <div className="account">
          <span className="muted">{user.email}</span>
          <button onClick={() => { clearSession(); window.location.assign("/login"); }}>
            Sign out
          </button>
        </div>
      )}
    </header>
  );
}
