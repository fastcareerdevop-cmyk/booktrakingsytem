// Only the rows actually displayed can enter the confirmation dialog.
// A row action deliberately ignores the other checked boxes.
export function reviewSelection<T extends { id: string }>(
  visible: T[], selected: ReadonlySet<string>, singleId?: string
): T[] {
  const requested = singleId === undefined ? selected : new Set([singleId]);
  const rows = visible.filter(row => requested.has(row.id));
  if (rows.length !== requested.size || new Set(rows.map(row => row.id)).size !== rows.length) return [];
  return rows;
}
