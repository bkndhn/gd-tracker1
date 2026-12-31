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
  /** Customers who left without buying this item in the period. */
  lostVisits: number;
  /** Lost visits whose shop received this item afterwards — follow up, do not buy again. */
  coveredVisits: number;
  /** Lost visits still without stock at their shop. */
  unmetVisits: number;
  /** Pieces on the warehouse shelf right now. */
  onHand: number;
}

export interface VisitDemand { category: string; size: string; shop_id: string | null; shop_name?: string | null; reason?:string; created_at: string }
export interface ShelfStock { category: string | null; size: string | null; quantity: number; warehouse_id?:string|null }
export interface PurchaseSources { visits?: VisitDemand[]; stock?: ShelfStock[] }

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

/**
 * Buying list from three real sources: stock shops asked for but did not get,
 * customers who left without buying, and what is on the warehouse shelf.
 * Order = not supplied + lost visits still without stock + one more week of shortfall − warehouse stock.
 */
export function buildPurchaseNeeds(rows: StockRequirement[], days = 30, now = Date.now(), sources: PurchaseSources = {}, start?: number): PurchaseNeed[] {
  const since = start ?? now - days * 86_400_000;
  const groups = new Map<string, PurchaseNeed>();
  const group = (category: string | null | undefined, size: string | null | undefined, at: string) => {
    const key = `${norm(category)}|${norm(size)}`;
    let g = groups.get(key);
    if (!g) {
      g = {
        key, category: category?.trim() || 'Uncategorised', size: size?.trim() || '—',
        requests: 0, askedQty: 0, shortQty: 0, shops: [], lastAskedAt: at, reasons: [],
        urgent: false, weeklyRate: 0, suggestedQty: 0, priority: 'low' as NeedPriority,
        lostVisits: 0, coveredVisits: 0, unmetVisits: 0, onHand: 0,
      };
      groups.set(key, g);
    }
    if (at > g.lastAskedAt) g.lastAskedAt = at;
    return g;
  };
  for (const r of rows) {
    const short = shortQuantity(r);
    if (short <= 0 || new Date(r.created_at).getTime() < since || new Date(r.created_at).getTime() > now) continue;
    const g = group(r.category, r.size, r.created_at);
    g.requests += 1;
    g.askedQty += r.quantity || 0;
    g.shortQty += short;
    if (r.shop_name && !g.shops.includes(r.shop_name)) g.shops.push(r.shop_name);
    if (r.urgency === 'urgent') g.urgent = true;
    const reason = (r.availability_note || r.reject_reason || r.packed_note || '').trim();
    if (reason && !g.reasons.includes(reason) && g.reasons.length < 3) g.reasons.push(reason);
  }
  // Latest time each shop received each item — a visit before that already has stock waiting.
  const receivedAt = new Map<string, string>();
  for (const r of rows) {
    if (r.status !== 'received' || !r.received_at || !r.shop_id) continue;
    const k = `${r.shop_id}|${norm(r.category)}|${norm(r.size)}`;
    if ((receivedAt.get(k) || '') < r.received_at) receivedAt.set(k, r.received_at);
  }
  for (const v of sources.visits || []) {
    if (!norm(v.category) && !norm(v.size)) continue;
    if (new Date(v.created_at).getTime() < since || new Date(v.created_at).getTime() > now) continue;
    const g = group(v.category, v.size, v.created_at);
    g.lostVisits += 1;
    const got = v.shop_id ? receivedAt.get(`${v.shop_id}|${norm(v.category)}|${norm(v.size)}`) : undefined;
    if (got && new Date(got).getTime() > new Date(v.created_at).getTime()) g.coveredVisits += 1;
    else {
      g.unmetVisits += 1;
      if (v.shop_name && !g.shops.includes(v.shop_name)) g.shops.push(v.shop_name);
    }
  }
  const shelf = new Map<string, number>();
  for (const s of sources.stock || []) {
    const k = `${norm(s.category)}|${norm(s.size)}`;
    shelf.set(k, (shelf.get(k) || 0) + Math.max(0, s.quantity || 0));
  }
  const rank: Record<NeedPriority, number> = { high: 0, medium: 1, low: 2 };
  return [...groups.values()].filter(g => g.shortQty > 0 || g.unmetVisits > 0).map(g => {
    const weeklyRate = g.shortQty / (days / 7);
    const onHand = shelf.get(g.key) || 0;
    const priority: NeedPriority = g.urgent || g.requests >= 3 || g.shops.length >= 2 || g.unmetVisits >= 5 ? 'high'
      : g.requests === 2 || g.unmetVisits >= 2 ? 'medium' : 'low';
    return { ...g, weeklyRate, priority, onHand, suggestedQty: Math.max(0, g.shortQty + g.unmetVisits + Math.ceil(weeklyRate) - onHand) };
  }).sort((a, b) => rank[a.priority] - rank[b.priority] || b.suggestedQty - a.suggestedQty);
}

/** Lost visits in the period whose shop has since received the item — customers to call back, not stock to buy. */
export function countArrivedSince(rows: StockRequirement[], days: number, now: number, visits: VisitDemand[], start?: number): number {
  const since = start ?? now - days * 86_400_000;
  return visits.filter(v => new Date(v.created_at).getTime() >= since && new Date(v.created_at).getTime() <= now && rows.some(r =>
    r.status === 'received' && r.received_at && r.shop_id && r.shop_id === v.shop_id &&
    norm(r.category) === norm(v.category) && norm(r.size) === norm(v.size) &&
    new Date(r.received_at).getTime() > new Date(v.created_at).getTime())).length;
}

export function buildPurchaseHelpTable(needs: PurchaseNeed[], days: number): SheetTable {
  return {
    title: 'Purchase help — what to buy',
    subtitle: `${needs.length} items · last ${days} days · order = not supplied + lost visits without stock + one week of shortfall − warehouse stock`,
    columns: ['Priority', 'Category', 'Size', 'Shop requests', 'Asked qty', 'Not supplied', 'Lost customer visits', 'Visits with stock since', 'Warehouse stock', 'Suggested order', 'Shops', 'Last asked', 'Reason'],
    rows: needs.map(n => [
      n.priority, n.category, n.size, n.requests, n.askedQty, n.shortQty, n.lostVisits, n.coveredVisits, n.onHand, n.suggestedQty,
      n.shops.join(', ') || '—', new Date(n.lastAskedAt).toLocaleDateString('en-IN'), n.reasons.join(' | ') || '—',
    ]),
    fileName: `purchase-help-${new Date().toISOString().slice(0, 10)}`,
  } as SheetTable;
}

/** Plain-text order enquiry for a supplier, listing only items with something to buy. */
export function buildSupplierOrderMessage(needs: PurchaseNeed[], businessName?: string | null): string {
  const lines = needs.filter(n => n.suggestedQty > 0);
  if (lines.length === 0) return '';
  const total = lines.reduce((a, n) => a + n.suggestedQty, 0);
  return [
    'Hello, we would like to order the items below.',
    'Please confirm price, availability and delivery date.',
    '',
    ...lines.map((n, i) => `${i + 1}. ${n.category} · ${n.size} — ${n.suggestedQty} pcs${n.urgent ? ' (urgent)' : ''}`),
    '',
    `Total: ${total} pcs`,
    ...(businessName?.trim() ? ['', `— ${businessName.trim()}`] : []),
  ].join('\n');
}
