export const DAY_MS = 86_400_000;
export const todayIST = (now = Date.now()) => new Date(now + 330 * 60_000).toISOString().slice(0, 10);
export interface ReportPeriod { days: number; start: number; end: number; label: string }
/** Custom dates are inclusive India business days; presets retain their existing rolling duration. */
export function reportPeriod(days: number, from?: string, to?: string, now = Date.now()): ReportPeriod {
  if (!from || !to) return { days, start: now - days * DAY_MS, end: now, label: `Last ${days} days` };
  if (from > to || to > todayIST(now)) throw new Error('Choose From ≤ To, with neither date in the future.');
  const start = Date.parse(`${from}T00:00:00+05:30`);
  const end = Math.min(Date.parse(`${to}T23:59:59.999+05:30`), now);
  if (!Number.isFinite(start) || !Number.isFinite(end)) throw new Error('Choose valid dates.');
  return { start, end, days: Math.max(1, Math.round((Date.parse(`${to}T00:00:00+05:30`) - start) / DAY_MS) + 1), label: `${from} to ${to} (IST)` };
}
export function inReportPeriod(at: string, period: Pick<ReportPeriod, 'start' | 'end'>): boolean {
  const t = Date.parse(at);
  return t >= period.start && t <= period.end;
}
