export function valueOrDash(value) {
  return value === undefined || value === null || value === "" ? "—" : String(value);
}

export function rowsOf(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}
