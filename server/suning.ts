import { load } from 'cheerio'
import { z } from 'zod'
import { cents, yuan } from '../src/model.ts'

export const suningHome = 'https://www.suning.com/'
const productOrigin = 'https://product.suning.com'
const pricePath = 'https://icps.suning.com/icps-web/getVarnishAllPrice014/'

type Product = { id: string; vendor: string }
type Card = Product & { title: string; url: string; image: string | null }

export function suningProduct(url: URL): Product | null {
  if (url.origin !== productOrigin || url.username || url.password) return null
  const match = url.pathname.match(/^\/(\d{10})\/([1-9]\d{3,17})\.html$/)
  return match ? { vendor: match[1], id: match[2] } : null
}

export function suningId({ vendor, id }: Product) {
  return 's' + vendor + '-' + id
}

export function suningCards(html: string): Card[] {
  const $ = load(html)
  const cards = new Map<string, Card>()
  $('a[href]:has(.name):has(.price-box .price em)').each((_, node) => {
    const anchor = $(node)
    const title = anchor.find('.name').first().text().replace(/\s+/g, ' ').trim().slice(0, 160)
    if (!title) return
    let url: URL
    try {
      url = new URL(anchor.attr('href')!, suningHome)
    } catch {
      return
    }
    const item = suningProduct(url)
    if (!item) return
    const rawImage = anchor.find('img.pro-pic').first().attr('lazy-src')
    let image: string | null = null
    if (/^(?:https:)?\/\/imgservice\d*\.suning\.cn\/uimg1\/[\w./-]+$/.test(rawImage ?? '')) {
      image = new URL(rawImage!, suningHome).href
    }
    cards.set(suningId(item), { ...item, title, url: url.origin + url.pathname, image })
  })
  return [...cards.values()].slice(0, 20)
}

const quotes = z.array(z.unknown()).max(100)
const quote = z.object({
  cmmdtyCode: z.string().regex(/^\d{18}$/),
  bizCode: z.string().regex(/^\d{10}$/),
  price: z.string(),
  snPrice: z.string().optional(),
})
type Quote = { price: number; offer: string }

export function suningPrices(text: string): Map<string, Quote> {
  const payload = text.trim().match(/^pricecallback\(([\s\S]*)\);?$/)?.[1]
  if (!payload) throw Error('苏宁返回了无法识别的报价')
  const prices = new Map<string, Quote>()
  const conflicts = new Set<string>()
  for (const value of quotes.parse(JSON.parse(payload))) {
    const row = quote.safeParse(value)
    if (!row.success) continue
    const data = row.data
    const id = suningId({ vendor: data.bizCode, id: data.cmmdtyCode.replace(/^0+/, '') })
    const price = cents(data.price)
    if (!price || conflicts.has(id)) continue
    const reference = cents(data.snPrice ?? '')
    const offer =
      '上海公开报价 ¥' + yuan(price) + (reference && reference > price ? ' · 参考价 ¥' + yuan(reference) : '')
    const previous = prices.get(id)
    if (previous && previous.offer !== offer) {
      prices.delete(id)
      conflicts.add(id)
      continue
    }
    prices.set(id, { price, offer })
  }
  return prices
}

async function responseText(url: string, accept: string, limit: number, request: typeof fetch) {
  const response = await request(url, {
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { Accept: accept, 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes(accept)) {
    await response.body?.cancel()
    throw Error('苏宁易购来源响应异常 · HTTP ' + response.status)
  }
  const chunks: Uint8Array[] = []
  let size = 0
  const reader = response.body.getReader()
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > limit) throw Error('苏宁易购来源响应超过大小限制')
      chunks.push(part.value)
    }
  } finally {
    await reader.cancel()
  }
  return Buffer.concat(chunks).toString('utf8')
}

async function pullPrices(products: Product[], request: typeof fetch) {
  const items = products.map((item) => item.id.padStart(18, '0')).join(',')
  const vendors = products.map((item) => item.vendor).join(',')
  // This fixed region is the Shanghai selection observed on the public homepage.
  const url = pricePath + items + '_021_0210101_' + vendors + '_1_pricecallback.vhtm'
  return suningPrices(await responseText(url, 'text/plain', 350_000, request))
}

export async function pullSuning(request = fetch) {
  const cards = suningCards(await responseText(suningHome, 'text/html', 4_000_000, request))
  if (!cards.length) throw Error('未找到苏宁易购首页的公开商品')
  const prices = await pullPrices(cards, request)
  const offers = cards.flatMap(({ vendor, id, ...card }) => {
    const key = suningId({ vendor, id })
    const current = prices.get(key)
    return current ? [{ ...card, ...current, id: key }] : []
  })
  if (!offers.length) throw Error('未找到与苏宁易购首页商品匹配的上海公开报价')
  return offers
}

export async function recheckSuning<T extends { id: string; url: string }>(item: T, request = fetch) {
  const product = suningProduct(new URL(item.url))
  if (!product || suningId(product) !== item.id) throw Error('来源商品或店铺编号不一致')
  const current = (await pullPrices([product], request)).get(item.id)
  if (!current) throw Error('来源当前没有该商品的上海公开报价，保留上次报价')
  return { ...item, ...current }
}
