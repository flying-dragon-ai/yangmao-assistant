import { load } from 'cheerio'
import { z } from 'zod'
import { dateInChina } from '../src/savings.ts'
import type { Campaign, CampaignSnapshot } from '../src/campaign.ts'

const directory = 'https://source.meituan.com/food-delivery'
const refreshInterval = 30 * 60_000
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
function validDate(value: string) {
  return z.iso.date().safeParse(value).success
}
function active(start: string, end: string | null, today: string) {
  return start <= today && (end === null || end >= today)
}

export function campaignLinks(html: string, today: string) {
  const links = new Set<string>()
  const $ = load(html)
  let recognized = 0
  for (const element of $('h3 > a[href]').toArray()) {
    const path = $(element).attr('href') ?? ''
    if (!/^\/food-delivery\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)) continue
    const schedule = $(element)
      .closest('h3')
      .nextAll('ul')
      .first()
      .find('li')
      .map((_, el) => clean($(el).text()))
      .get()
      .find((value) => value.startsWith('活动时间：'))
    const match = schedule?.match(/^活动时间：\s*(\d{4}-\d{2}-\d{2})\s*至\s*(\d{4}-\d{2}-\d{2}|长期在线)$/)
    if (!match || !validDate(match[1]) || (match[2] !== '长期在线' && !validDate(match[2]))) continue
    recognized++
    if (active(match[1], match[2] === '长期在线' ? null : match[2], today))
      links.add(new URL(path, directory).href)
  }
  if (!recognized) throw Error('活动目录结构异常')
  return [...links].slice(0, 20)
}

const event = z.object({
  '@type': z.literal('Event'),
  name: z.string().trim().min(1).max(160),
  url: z.string(),
  startDate: z.iso.date(),
  endDate: z.iso.date().optional(),
  eventStatus: z.string(),
})
export function readCampaign(html: string, url: string, today: string): Campaign | null {
  const $ = load(html)
  const metadata = $('script[type="application/ld+json"]')
    .toArray()
    .map((element) => {
      try {
        return event.safeParse(JSON.parse($(element).text()))
      } catch {
        return null
      }
    })
    .find((value) => value?.success && value.data.url === url)
  if (!metadata?.success) throw Error('活动详情缺少可核对的活动信息')
  const { name, startDate: start, endDate, eventStatus } = metadata.data
  if (eventStatus !== 'https://schema.org/EventScheduled') return null
  const heading = $('h1').first()
  const badge = clean(heading.prev().text())
  if (!badge.includes('美团外卖') || !badge.includes('进行中')) return null
  const fields = new Map<string, string>()
  $('dt + dd').each((_, element) => {
    const key = clean($(element).prev().text())
    if (!fields.has(key)) fields.set(key, clean($(element).text()))
  })
  const end = endDate ?? null
  const coverage = fields.get('覆盖范围')
  const entry = fields.get('参与入口')
  const summary = clean(heading.next('p').text())
  if (
    clean(heading.text()) !== name ||
    fields.get('开始日期') !== start ||
    fields.get('结束日期') !== (end ?? '长期在线') ||
    (end !== null && end < start) ||
    !coverage ||
    !entry
  )
    throw Error('活动详情与结构化数据不一致')
  if (!active(start, end, today)) return null
  return {
    url,
    title: name,
    start,
    end,
    summary: summary.slice(0, 280),
    entry: entry.slice(0, 240),
    coverage: coverage.slice(0, 120),
  }
}

async function readPage(url: string, request: typeof fetch) {
  const response = await request(url, {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(7000),
    headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('text/html')) {
    await response.body?.cancel()
    throw Error('活动网页响应异常')
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 750_000) throw Error('活动网页过大')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel()
  }
  return Buffer.concat(chunks).toString('utf8')
}

export type SavedCampaigns = { checked: number; campaigns: Campaign[] }
export function meituanCampaigns(
  restore: () => SavedCampaigns | undefined,
  save: (snapshot: SavedCampaigns) => void,
  request = fetch,
  clock = Date.now,
) {
  const previous = restore()
  let snapshot: CampaignSnapshot = previous
    ? { ...previous, status: 'ready' }
    : { checked: null, campaigns: [], status: 'unavailable' }
  let next = previous ? previous.checked + refreshInterval : 0
  let flight: Promise<void> | undefined
  async function update() {
    const today = dateInChina(clock())
    try {
      const urls = campaignLinks(await readPage(directory, request), today)
      const campaigns: Campaign[] = []
      let errors = 0
      for (let index = 0; index < urls.length; index += 4) {
        const results = await Promise.allSettled(
          urls
            .slice(index, index + 4)
            .map(async (url) => readCampaign(await readPage(url, request), url, today)),
        )
        for (const result of results) {
          if (result.status === 'rejected') errors++
          else if (result.value) campaigns.push(result.value)
        }
      }
      if (errors && !campaigns.length) throw Error('活动详情读取失败')
      const checked = clock()
      campaigns.sort((a, b) => b.start.localeCompare(a.start))
      if (!errors) save({ checked, campaigns })
      snapshot = { checked, campaigns, status: errors ? 'partial' : 'ready' }
      next = checked + (errors ? 5 * 60_000 : refreshInterval)
      if (dateInChina(checked) !== today) next = checked
    } catch {
      snapshot = { ...snapshot, status: snapshot.checked === null ? 'unavailable' : 'stale' }
      next = clock() + 60_000
    }
  }
  return async (): Promise<CampaignSnapshot> => {
    if (clock() >= next || flight) {
      await (flight ??= update().finally(() => {
        flight = undefined
      }))
    }
    const today = dateInChina(clock())
    return {
      ...snapshot,
      campaigns: snapshot.campaigns.filter(({ start, end }) => active(start, end, today)),
    }
  }
}
