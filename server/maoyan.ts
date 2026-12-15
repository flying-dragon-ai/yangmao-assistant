import { z } from 'zod'
import { cents } from '../src/model.ts'
import type { Offer } from './sources.ts'

export const maoyanHome = 'https://show.maoyan.com/qqw/'
const shanghaiFeed =
  'https://show.maoyan.com/maoyansh/myshow/ajax/recommend/performances?pageNo=1&pageSize=20&cityId=1'
const row = z.object({
  performanceId: z.number().int().min(1000).max(999999999999),
  ticketStatus: z.literal(3),
  cityId: z.literal(1),
  cityName: z.literal('上海'),
  name: z.string(),
  showTimeRange: z.string(),
  shopName: z.string(),
  posterUrl: z.string().optional().nullable(),
  sellPriceDisplay: z.object({
    minPrice: z.string(),
    maxPrice: z.string(),
    isUndetermined: z.literal(false),
    currencySymbol: z.enum(['￥', '¥']),
    suffixText: z.enum(['', '起']),
    priceDisplayText: z.string(),
  }),
})
const envelope = z.object({
  code: z.literal(200),
  success: z.literal(true),
  data: z.array(z.unknown()).max(40),
})
const displayText = (text: string, length: number) => text.replace(/\s+/g, ' ').trim().slice(0, length)

export function maoyanOffers(payload: unknown): Offer[] {
  const offers = new Map<string, Offer>()
  const conflicts = new Set<string>()
  for (const value of envelope.parse(payload).data) {
    const result = row.safeParse(value)
    if (!result.success) continue
    const { performanceId, name, showTimeRange, shopName, posterUrl, sellPriceDisplay } = result.data
    const id = 'y' + performanceId
    const title = displayText(name, 160)
    const dates = displayText(showTimeRange, 60)
    const venue = displayText(shopName, 60)
    const { minPrice, maxPrice, currencySymbol, suffixText, priceDisplayText } = sellPriceDisplay
    const price = cents(minPrice)
    const ceiling = cents(maxPrice)
    if (
      !title ||
      !venue ||
      /待定/.test(venue) ||
      !/^\d{4}\.\d{1,2}\.\d{1,2}(?:\s|$)/.test(dates) ||
      !price ||
      !ceiling ||
      ceiling < price ||
      (ceiling > price && suffixText !== '起') ||
      priceDisplayText !== currencySymbol + minPrice + suffixText ||
      conflicts.has(id)
    )
      continue
    const url = maoyanHome + 'detail?id=' + performanceId
    const label = suffixText ? '演出公开起价' : '演出公开价'
    const offer = label + ' ' + priceDisplayText + ' · 上海 · ' + dates + ' · ' + venue
    const previous = offers.get(id)
    if (previous && (previous.title !== title || previous.offer !== offer)) {
      offers.delete(id)
      conflicts.add(id)
      continue
    }
    const image = /^https:\/\/p\d{1,2}\.meituan\.net\/myvideodistribute\/[\w.-]+$/.test(posterUrl ?? '')
      ? posterUrl!
      : null
    offers.set(id, {
      id,
      source: '猫眼',
      platform: '猫眼',
      title,
      category: '演出娱乐',
      price,
      offer,
      url,
      buy: null,
      image,
    })
  }
  return [...offers.values()]
}

export async function pullMaoyan(request = fetch) {
  const response = await request(shanghaiFeed, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { Accept: 'application/json', 'Accept-Language': 'zh-CN,zh;q=0.9', Referer: maoyanHome },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) {
    await response.body?.cancel()
    throw Error('来源响应异常 · HTTP ' + response.status)
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 300_000) throw Error('来源响应超过大小限制')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel()
  }
  const offers = maoyanOffers(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  if (!offers.length) throw Error('来源当前没有可核对的上海演出报价')
  return offers
}

export async function recheckMaoyan<T extends { id: string; url: string }>(item: T, request = fetch) {
  const current = (await pullMaoyan(request)).find((row) => row.id === item.id && row.url === item.url)
  if (!current) throw Error('来源当前没有该演出的公开报价，保留上次记录')
  return { ...item, ...current }
}
