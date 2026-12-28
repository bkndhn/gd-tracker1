/** How many customers who left without buying were contacted, replied and came back to buy. */
export interface FunnelVisit { id: string; created_at: string; shop?: string | null }
export interface FunnelFollowUp { entry_id: string | null; outcome: string; recovered_amount: number; sent_at: string }

export interface ShopRecovery { shop: string; lostVisits: number; contacted: number; wonBack: number }
export interface RecoveryFunnel {
  lostVisits: number;
  contacted: number;
  replied: number;
  wonBack: number;
  /** Visits older than `staleDays` that nobody has contacted yet. */
  waiting: number;
  /** Share of lost visits that were contacted, 0–100. */
  contactRate: number;
  /** Share of contacted customers who bought, 0–100. */
  winRate: number;
  recovered: number;
  /** Typical time from the visit to the first message, in hours; null when nobody was contacted. */
  medianHoursToContact: number | null;
  shops: ShopRecovery[];
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export function buildRecoveryFunnel(
  visits: FunnelVisit[],
  followUps: FunnelFollowUp[],
  days = 30,
  now = Date.now(),
  staleDays = 2,
): RecoveryFunnel {
  const since = now - days * 86400000;
  const byVisit = new Map<string, FunnelFollowUp[]>();
  for (const f of followUps) {
    if (!f.entry_id) continue;
    const list = byVisit.get(f.entry_id);
    if (list) list.push(f); else byVisit.set(f.entry_id, [f]);
  }
  const shops = new Map<string, ShopRecovery>();
  const hours: number[] = [];
  let lostVisits = 0, contacted = 0, replied = 0, wonBack = 0, waiting = 0, recovered = 0;

  for (const v of visits) {
    const at = new Date(v.created_at).getTime();
    if (!(at >= since && at <= now)) continue;
    lostVisits++;
    const name = v.shop?.trim() || 'No shop';
    const shop = shops.get(name) || { shop: name, lostVisits: 0, contacted: 0, wonBack: 0 };
    shops.set(name, shop);
    shop.lostVisits++;
    const sent = byVisit.get(v.id);
    if (!sent?.length) {
      if (now - at > staleDays * 86400000) waiting++;
      continue;
    }
    contacted++;
    shop.contacted++;
    const first = Math.min(...sent.map(f => new Date(f.sent_at).getTime()));
    if (Number.isFinite(first) && first >= at) hours.push((first - at) / 3600000);
    const won = sent.some(f => f.outcome === 'converted');
    if (won || sent.some(f => f.outcome === 'replied')) replied++;
    if (won) {
      wonBack++;
      shop.wonBack++;
      recovered += sent.filter(f => f.outcome === 'converted').reduce((a, f) => a + (Number(f.recovered_amount) || 0), 0);
    }
  }
  hours.sort((a, b) => a - b);
  const mid = Math.floor(hours.length / 2);
  const median = hours.length === 0 ? null : hours.length % 2 ? hours[mid] : (hours[mid - 1] + hours[mid]) / 2;
  return {
    lostVisits, contacted, replied, wonBack, waiting, recovered,
    contactRate: pct(contacted, lostVisits),
    winRate: pct(wonBack, contacted),
    medianHoursToContact: median === null ? null : Math.round(median * 10) / 10,
    shops: [...shops.values()].sort((a, b) => (b.lostVisits - b.contacted) - (a.lostVisits - a.contacted) || b.lostVisits - a.lostVisits),
  };
}

export function formatWait(hours: number | null): string {
  if (hours === null) return '—';
  if (hours < 1) return `${Math.max(1, Math.round(hours * 60))} min`;
  if (hours < 48) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} days`;
}
