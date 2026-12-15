import { load } from 'cheerio'
import { z } from 'zod'
import { cents, yuan } from '../src/model.ts'
import type { Offer } from './sources.ts'

export const damaiHome = 'https://www.damai.cn/'
const catalog = 'https://api-gw.damai.cn//search.html'
const desktop = 'https://detail.damai.cn/item.htm?id='
const mobile = 'https://m.damai.cn/shows/item.html?itemId='
const cities = ['上海', '北京']
const categories = ['1', '3', '6', '100']
const id = z.number().int().min(1000).max(999999999999999)
const list = z.object({ data: z.array(z.unknown()).max(50) })
const event = z.object({
  id,
  name: z.string(),
  venueCity: z.string(),
  venueName: z.string(),
  showTime: z.string(),
  formattedPriceStr: z.string(),
  verticalPic: z.string().optional(),
})
const details = z.object({
  itemBase: z.object({
    itemId: id,
    itemType: z.literal(1),
    itemName: z.string(),
    showTime: z.string(),
    nationalStandardCityId: z.number().int().min(110000).max(659099),
    cityName: z.string(),
    itemPic: z.string().optional(),
  }),
  venue: z.object({ venueName: z.string() }),
})
const pricing = z.object({
  priceRange: z.string(),
  buyBtnText: z.string().optional(),
  promotions: z.array(z.unknown()).max(40).optional(),
})
const promotion = z.object({ tag: z.string(), content: z.string() })
const clean = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max)

function validDay(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.getTime() : NaN
}

function activeDates(value: string, now: number) {
  const match =
    /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:-(?:(\d{4})\.)?(\d{1,2})\.(\d{1,2}))?(?![\d.-])(?:\s|$)/.exec(value)
  if (!match) return false
  const [, year, month, day, endYear, endMonth, endDay] = match
  const start = validDay(+year, +month, +day)
  const end = validDay(+(endYear ?? year), +(endMonth ?? month), +(endDay ?? day))
  return end >= start && end + 86_400_000 > now + 8 * 3_600_000
}

function prices(value: string) {
  const match = /^[¥￥]?\s*(\d{1,7}(?:\.\d{1,2})?)(?:\s*-\s*[¥￥]?\s*(\d{1,7}(?:\.\d{1,2})?))?$/.exec(
    value.trim(),
  )
  if (!match) return null
  const lower = cents(match[1])
  const upper = cents(match[2] ?? match[1])
  return lower && upper && lower <= upper ? ([lower, upper] as const) : null
}

function asOffer(row: z.infer<typeof event>, now: number): Offer | null {
  const title = clean(row.name, 160)
  const city = clean(row.venueCity, 16)
  const venue = clean(row.venueName, 50)
  const dates = clean(row.showTime, 60)
  const range = prices(row.formattedPriceStr)
  if (!title || !city || !venue || /待定|实物周边|未知/.test(venue) || !activeDates(dates, now) || !range)
    return null
  const [price, max] = range
  const image = /^https:\/\/img\.alicdn\.com\/(?:imgextra|bao\/uploaded)\//.test(row.verticalPic ?? '')
    ? row.verticalPic!
    : null
  const label =
    price === max
      ? '演出公开价 ¥' + yuan(price)
      : '演出公开起价 ¥' + yuan(price) + '（区间 ¥' + yuan(price) + '–¥' + yuan(max) + '）'
  return {
    id: 'a' + row.id,
    source: '大麦',
    platform: '大麦',
    category: '演出娱乐',
    title,
    price,
    url: mobile + row.id,
    buy: null,
    image,
    offer: (label + ' · ' + city + ' · ' + dates + ' · ' + venue).slice(0, 200),
  }
}

export function damaiOffers(payload: unknown, city: string, now: number) {
  return list.parse(payload).data.flatMap((entry) => {
    const row = event.safeParse(entry)
    if (!row.success || row.data.venueCity !== city) return []
    const offer = asOffer(row.data, now)
    return offer ? [offer] : []
  })
}

export function parseDamaiDetail(html: string, code: string, now: number) {
  const $ = load(html)
  const data = details.parse(JSON.parse($('#staticDataDefault').text()))
  const live = pricing.parse(JSON.parse($('#dataDefault').text()))
  const row = data.itemBase
  if (String(row.itemId) !== code || /已下架|已结束|已取消|已失效/.test(live.buyBtnText ?? ''))
    throw Error('来源商品不匹配或演出已结束')
  if (!/^[¥￥]/.test(live.priceRange.trim())) throw Error('来源详情缺少人民币票价')
  const offer = asOffer(
    {
      id: row.itemId,
      name: row.itemName,
      venueCity: row.cityName,
      venueName: data.venue.venueName,
      showTime: row.showTime,
      formattedPriceStr: live.priceRange,
      verticalPic: row.itemPic,
    },
    now,
  )
  if (!offer) throw Error('来源详情缺少可核对的演出日期或票价')
  const rules = (live.promotions ?? [])
    .flatMap((entry) => {
      const rule = promotion.safeParse(entry)
      if (!rule.success) return []
      const title = clean(rule.data.tag, 36)
      const content = clean(load(rule.data.content).root().text(), 540)
      return title && content ? [{ title, content }] : []
    })
    .slice(0, 8)
  return { offer, rules }
}

async function documentText(url: string, kind: 'html' | 'javascript', request: typeof fetch) {
  const res = await request(url, {
    credentials: 'omit',
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
    headers: { Accept: 'text/' + kind, Referer: damaiHome },
  })
  const body = res.body
  if (!res.ok || !body || !res.headers.get('content-type')?.includes('text/' + kind)) {
    await body?.cancel()
    throw Error('来源暂时无法获取 · HTTP ' + res.status)
  }
  const reader = body.getReader()
  const decoder = new TextDecoder(
    /charset\s*=\s*gb/i.test(res.headers.get('content-type') ?? '') ? 'gb18030' : 'utf-8',
  )
  let size = 0
  let result = ''
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 500_000) throw Error('来源响应超过大小限制')
      result += decoder.decode(part.value, { stream: true })
    }
    return result + decoder.decode()
  } finally {
    await reader.cancel()
  }
}

export async function readDamaiDetail(offerId: string, request: typeof fetch = fetch) {
  const code = /^a([1-9]\d{3,14})$/.exec(offerId)?.[1]
  if (!code) throw Error('来源演出编号无效')
  const html = await documentText(desktop + code, 'html', request)
  try {
    return parseDamaiDetail(html, code, Date.now())
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('来源')) throw err
    throw Error('来源详情没有可核对的演出和票价')
  }
}

export async function pullDamai(request: typeof fetch = fetch) {
  const now = Date.now()
  const offers = new Map<string, Offer>()
  const conflicts = new Set<string>()
  for (const city of cities) {
    const jobs = categories.map(async (category) => {
      const query = new URLSearchParams({ cat: category, destCity: city, callback: 'yangmao' })
      const response = await documentText(catalog + '?' + query, 'javascript', request)
      const payload = /^yangmao\(([\s\S]+)\);?$/.exec(response.trim())?.[1]
      if (!payload) throw Error('来源目录格式有变')
      return damaiOffers(JSON.parse(payload), city, now)
    })
    for (const result of await Promise.allSettled(jobs)) {
      if (result.status === 'rejected') continue
      for (const row of result.value) {
        const previous = offers.get(row.id)
        if (previous && (previous.price !== row.price || previous.offer !== row.offer)) {
          conflicts.add(row.id)
          offers.delete(row.id)
        } else if (!conflicts.has(row.id)) offers.set(row.id, row)
      }
    }
  }
  if (!offers.size) throw Error('来源当前没有可核对的北京或上海演出报价')
  return [...offers.values()]
}
