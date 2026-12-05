"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { readToken } from "../lib/session";

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace(readToken() ? "/chat" : "/login");
  }, [router]);

  return (
    <div className="page-loading">
      <span className="spinner" aria-hidden="true" />
      <span>Loading DistriMind...</span>
    </div>
  );
}
