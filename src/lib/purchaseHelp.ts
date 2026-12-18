import type { StockRequirement } from '@/hooks/useRequirements';
import type { SheetTable } from '@/lib/insightExports';

export type NeedPriority = 'high' | 'medium' | 'low';

export interface PurchaseNeed {
  key: string;
  category: string;
  size: string;
  requests: number;
  askedQty: number;
  shortQty: number;
  shops: string[];
  lastAskedAt: string;
  reasons: string[];
  urgent: boolean;
  weeklyRate: number;
  suggestedQty: number;
  priority: NeedPriority;
}

type Row = Pick<StockRequirement, 'status' | 'quantity' | 'packed_qty' | 'availability_status'>;

/**
 * Units a shop asked for that the warehouse could not give.
 * Rejected or "not available" = the whole request. Packed short = the difference.
 * "Partly available" before packing is counted as half, rounded up, until the packed quantity is known.
 */
export function shortQuantity(r: Row): number {
  const asked = Math.max(0, r.quantity || 0);
  if (r.status === 'rejected') return asked;
  if (r.status === 'requested') {
    if (r.availability_status === 'unavailable') return asked;
    if (r.availability_status === 'partial') return Math.ceil(asked / 2);
    return 0;
  }
  return Math.max(0, asked - (r.packed_qty ?? asked));
}

const norm = (v: string | null | undefined) => (v || '').trim().toLowerCase();

/** Group everything that was asked for but not supplied in the last `days` days into a buying list. */
export function buildPurchaseNeeds(rows: StockRequirement[], days = 30, now = Date.now()): PurchaseNeed[] {
  const since = now - days * 86_400_000;
  const groups = new Map<string, PurchaseNeed>();
  for (const r of rows) {
    const short = shortQuantity(r);
    if (short <= 0 || new Date(r.created_at).getTime() < since) continue;
    const key = `${norm(r.category)}|${norm(r.size)}`;
    const g = groups.get(key) ?? {
      key, category: r.category?.trim() || 'Uncategorised', size: r.size?.trim() || '—',
      requests: 0, askedQty: 0, shortQty: 0, shops: [], lastAskedAt: r.created_at, reasons: [],
      urgent: false, weeklyRate: 0, suggestedQty: 0, priority: 'low' as NeedPriority,
    };
    g.requests += 1;
    g.askedQty += r.quantity || 0;
    g.shortQty += short;
    if (r.shop_name && !g.shops.includes(r.shop_name)) g.shops.push(r.shop_name);
    if (r.created_at > g.lastAskedAt) g.lastAskedAt = r.created_at;
    if (r.urgency === 'urgent') g.urgent = true;
    const reason = (r.availability_note || r.reject_reason || r.packed_note || '').trim();
    if (reason && !g.reasons.includes(reason) && g.reasons.length < 3) g.reasons.push(reason);
    groups.set(key, g);
  }
  const rank: Record<NeedPriority, number> = { high: 0, medium: 1, low: 2 };
  return [...groups.values()].map(g => {
    const weeklyRate = g.shortQty / (days / 7);
    const priority: NeedPriority = g.urgent || g.requests >= 3 || g.shops.length >= 2 ? 'high' : g.requests === 2 ? 'medium' : 'low';
    // Buy what is missing now, plus one more week at the same pace.
    return { ...g, weeklyRate, priority, suggestedQty: g.shortQty + Math.ceil(weeklyRate) };
  }).sort((a, b) => rank[a.priority] - rank[b.priority] || b.shortQty - a.shortQty);
}

export function buildPurchaseHelpTable(needs: PurchaseNeed[], days: number): SheetTable {
  return {
    title: 'Purchase help — requested but not available',
    subtitle: `${needs.length} items · last ${days} days`,
    columns: ['Priority', 'Category', 'Size', 'Requests', 'Asked qty', 'Not supplied', 'Suggested order', 'Shops', 'Last asked', 'Reason'],
    rows: needs.map(n => [
      n.priority, n.category, n.size, n.requests, n.askedQty, n.shortQty, n.suggestedQty,
      n.shops.join(', ') || '—', new Date(n.lastAskedAt).toLocaleDateString('en-IN'), n.reasons.join(' | ') || '—',
    ]),
    fileName: `purchase-help-${new Date().toISOString().slice(0, 10)}`,
  } as SheetTable;
}
