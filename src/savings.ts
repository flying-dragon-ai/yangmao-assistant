import type { Entry } from './model'

export type ReportPeriod = 'all' | 'day' | 'week' | 'month' | 'year'
const day = 86400000
export const dateInChina = (ms: number) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short' }).format(ms)
export const dateStart = (value: string) => new Date(value + 'T00:00:00+08:00').getTime()

export function reportRange(period: ReportPeriod, date: string): [number, number] {
  if (period === 'all') return [-Infinity, Infinity]
  const start = dateStart(date)
  if (period === 'day') return [start, start + day]
  if (period === 'week') {
    const monday = start - ((new Date(start + 28800000).getUTCDay() + 6) % 7) * day
    return [monday, monday + 7 * day]
  }
  const [y, m] = date.split('-').map(Number)
  const startOf = (year: number, month: number) => Date.UTC(year, month - 1, 1) - 28800000
  return period === 'year' ? [startOf(y, 1), startOf(y + 1, 1)] : [startOf(y, m), startOf(y, m + 1)]
}

export function savingsTotals(entries: Entry[], now = Date.now()) {
  const realized: Record<Entry['kind'], number> = {
    价保: 0,
    优惠券: 0,
    红包: 0,
    返券: 0,
    现金返利: 0,
    积分: 0,
  }
  const pending = { ...realized }
  for (const entry of entries) {
    if (entry.voidedAt !== null) continue
    if (entry.settled === null) {
      if (!entry.expires || entry.expires > now) pending[entry.kind] += entry.requested
    } else realized[entry.kind] += entry.settled
  }
  return { realized, pending, cash: realized.价保 + realized.优惠券 + realized.现金返利 }
}
