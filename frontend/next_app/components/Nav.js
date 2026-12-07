"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { linksFor } from "../lib/roles";
import { clearSession, readUser } from "../lib/session";

export default function Nav() {
  const pathname = usePathname();
  const user = readUser();

  return (
    <header className="topbar">
      <Link href="/chat" className="brand">DistriMin</Link>
      <nav>
        {linksFor(user).map((link) => (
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
