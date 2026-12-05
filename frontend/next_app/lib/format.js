export function valueOrDash(value) {
  if (value === undefined || value === null || value === "") return "—";
  return String(value);
}

export function rowsOf(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

export function formatDateTime(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDate(value) {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function formatTime(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

export function formatNumber(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return valueOrDash(value);
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

export function formatCurrency(value, currency = "USD") {
  const n = Number(value);
  if (!Number.isFinite(n)) return valueOrDash(value);
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
}

export function shortId(value) {
  if (!value) return "—";
  const s = String(value);
  return s.length > 10 ? `${s.slice(0, 8)}…` : s;
}

export function titleCase(value) {
  if (!value) return "—";
  return String(value).replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}
