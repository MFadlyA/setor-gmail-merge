const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WIB = 7 * HOUR;
const wibDate = (ms: number) => new Date(ms + WIB).toISOString().slice(0, 10);
const dateLabel = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", day: "numeric", month: "short" });
const timeLabel = new Intl.DateTimeFormat("id-ID", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function emptyTotals() {
  return { amount: 0, count: 0, freshAmount: 0, freshCount: 0, bebasAmount: 0, bebasCount: 0 };
}

type Deposit = { created_at: string; amount: unknown; category_id?: string | null };

export function buildDepositChart(deposits: Deposit[], now: number, cutoff: number | undefined, hourly: boolean) {
  const earliest = deposits.reduce((min, d) => Math.min(min, Date.parse(d.created_at) || now), now);
  const start = cutoff ?? Math.max(now - 59 * DAY, Math.min(now - 6 * DAY, earliest));
  const step = hourly ? 4 * HOUR : DAY;
  const first = hourly ? start : Math.floor((start + WIB) / DAY) * DAY - WIB;
  const span = now - start;
  const bucketIndex = (ms: number) => Math.floor((ms - first) / step);
  const length = hourly ? 6 : bucketIndex(now) + 1;
  const series = Array.from({ length }, (_, i) => {
    const ms = first + i * step;
    const label = (t: number) => hourly
      ? `${dateLabel.format(t)}, ${timeLabel.format(t)}–${timeLabel.format(t + step)} WIB`
      : wibDate(t);
    return {
      date: hourly ? timeLabel.format(ms) : dateLabel.format(ms),
      fullDate: label(ms),
      bucketKey: hourly ? `hour-${i}` : wibDate(ms),
      ...emptyTotals(),
      previous: cutoff === undefined ? null : { ...emptyTotals(), fullDate: label(ms - span) },
    };
  });
  for (const d of deposits) {
    const ms = Date.parse(d.created_at);
    if (!Number.isFinite(ms) || ms > now) continue;
    const previous = ms < start;
    if (previous && (cutoff === undefined ? ms < first : ms < start - span)) continue;
    const shift = previous && cutoff !== undefined;
    const point = series[Math.min(length - 1, bucketIndex(shift ? ms + span : ms))];
    const totals = shift ? point?.previous : point;
    if (!totals) continue;
    const amount = Number(d.amount) || 0;
    totals.amount += amount;
    totals.count++;
    if (d.category_id === "bebas") {
      totals.bebasAmount += amount;
      totals.bebasCount++;
    } else {
      totals.freshAmount += amount;
      totals.freshCount++;
    }
  }
  return { series, wibDate, hourBucket: (ms: number) => `hour-${Math.min(5, bucketIndex(ms))}` };
}
