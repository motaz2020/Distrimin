/**
 * Turns an approval request into short readable text for the chat card.
 * Payload shapes follow backend/app/orchestration/graph.py (_propose_*_actions):
 * { execution_id, conversation_id, actions: [ { type, ... } ] }.
 * Pure functions only, so they can be tested with Node.
 */

const LABELS = {
  route_dispatch: "Route dispatch",
  price_change: "Price change",
  reorder: "Reorder",
  mixed: "Mixed changes",
};

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function actionsOf(payload) {
  return Array.isArray(payload?.actions) ? payload.actions : [];
}

export function operationLabel(type) {
  if (!type) return "Change";
  if (LABELS[type]) return LABELS[type];
  const text = String(type).replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function routeLines(actions) {
  const vehicles = new Set();
  let stops = 0;
  let distance = 0;
  for (const action of actions) {
    for (const route of Array.isArray(action?.routes) ? action.routes : []) {
      if (route?.vehicle_id) vehicles.add(String(route.vehicle_id));
      for (const stop of Array.isArray(route?.stops) ? route.stops : []) {
        stops += 1;
        const km = Number(stop?.distance_km);
        if (Number.isFinite(km)) distance += km;
      }
    }
  }
  const km = Number(distance.toFixed(1));
  return [`${plural(stops, "stop")}, ${plural(vehicles.size, "vehicle")}, ${km} km in total`];
}

function priceLines(actions) {
  const lines = actions.map((action) => {
    const sku = action?.sku || "Unknown SKU";
    const reason = String(action?.reason ?? "").trim();
    const line = `${sku}: new price ${action?.new_price ?? "?"}`;
    return reason ? `${line}. Reason: ${reason}` : line;
  });
  return lines.length ? lines : ["No price changes listed"];
}

/**
 * Returns { label, lines, details }. `details` is the raw payload to show in a
 * collapsed section, or null when the lines already say everything.
 */
export function summarizeApproval(approval) {
  const type = approval?.operation_type || "";
  const payload = approval?.payload ?? null;
  const actions = actionsOf(payload);
  const label = operationLabel(type);
  if (type === "route_dispatch") {
    return { label, lines: routeLines(actions), details: payload };
  }
  if (type === "price_change") {
    return { label, lines: priceLines(actions), details: null };
  }
  return { label, lines: [`${label}: ${plural(actions.length, "action")}`], details: payload };
}

/** "expires in 23 hours", "expires in 45 minutes", "expired", or "" if unknown. */
export function expiresIn(expiresAt, now = new Date()) {
  if (!expiresAt) return "";
  const end = new Date(expiresAt).getTime();
  if (Number.isNaN(end)) return "";
  const left = end - now.getTime();
  if (left <= 0) return "expired";
  const minutes = Math.floor(left / 60000);
  if (minutes < 1) return "expires in less than a minute";
  if (minutes < 60) return `expires in ${plural(minutes, "minute")}`;
  return `expires in ${plural(Math.floor(minutes / 60), "hour")}`;
}
