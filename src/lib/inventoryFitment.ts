/**
 * Normalize technician-entered vehicle fitment labels.
 * These are shop-confirmed compatibility notes, not automatic OEM interchange claims.
 */
export function normalizeCompatibleModels(value: string | string[] | undefined): string[] {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,;|]+/) : [];
  const unique = new Map<string, string>();
  for (const raw of values) {
    if (typeof raw !== 'string') continue;
    const label = raw.trim().replace(/\s+/g, ' ').slice(0, 80);
    const key = label.toLocaleLowerCase();
    if (label && !unique.has(key) && unique.size < 30) unique.set(key, label);
  }
  return [...unique.values()];
}

export function matchesInventoryModel(item: { compatibleModels?: string[] }, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return normalizeCompatibleModels(item.compatibleModels).some((model) =>
    model.toLocaleLowerCase().includes(needle)
  );
}
