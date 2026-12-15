import { load } from 'cheerio'
import { z } from 'zod'
import {
  wechatProductId,
  wechatShopLink,
  type WechatShopPreview,
  type WechatShopQuote,
} from '../src/wechat-shop.ts'

const share = z.object({
  isWxShop: z.literal(true),
  resp: z.object({ code: z.number().int() }),
  error: z.object({ title: z.string().optional() }).optional(),
  productInfo: z
    .object({ title: z.string().trim().min(1).max(300).optional(), copyWxappUrl: z.string().optional() })
    .optional(),
})
const tagPattern = /^#微信小店:\/\/([^/\r\n]{1,64})\/([a-zA-Z0-9]{8,64})$/u

export function parseWechatShare(html: string, url: string, checked: number): WechatShopPreview {
  const $ = load(html)
  const data = $('script')
    .toArray()
    .map((el) => /^\s*window\.data\s*=\s*({[\s\S]+});?\s*$/.exec($(el).text())?.[1])
    .filter((value): value is string => value !== undefined)
  const base = { url, checked }
  if (data.length !== 1 || data[0].length > 48_000) return { ...base, status: 'unavailable' }
  const response = share.safeParse(JSON.parse(data[0]))
  if (!response.success) return { ...base, status: 'unavailable' }
  const { resp, error, productInfo } = response.data
  if (resp.code !== 0) {
    const title = error?.title?.trim()
    if (title === '商品已下架') return { ...base, status: 'removed' }
    if (title === '商品链接无效' || title === '链接已失效') return { ...base, status: 'invalid' }
    return { ...base, status: 'unavailable' }
  }
  if (!productInfo?.title) return { ...base, status: 'unavailable' }
  const candidate = tagPattern.exec(productInfo.copyWxappUrl ?? '')
  const tag = candidate && !/\p{Cc}/u.test(candidate[1]) ? candidate : null
  return { ...base, status: 'ready', title: productInfo.title, shop: tag?.[1] ?? null, tag: tag?.[0] ?? null }
}

async function readText(response: Response, expected: string) {
  const body = response.body
  const limit = 700_000
  if (!body) throw Error('微信小店响应无内容')
  const type = response.headers.get('content-type') ?? ''
  if (
    !response.ok ||
    type.split(';')[0].trim().toLowerCase() !== expected ||
    Number(response.headers.get('content-length')) > limit
  ) {
    await body.cancel()
    throw Error('微信小店响应不可用')
  }
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) return text + decoder.decode()
      size += value.length
      if (size > limit) throw Error('微信小店响应超过大小限制')
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
}

export async function previewWechatShop(
  input: string,
  request: typeof fetch = fetch,
): Promise<WechatShopPreview> {
  const link = wechatShopLink(input)
  if (!link) throw Error('请粘贴微信小店官方商品短链')
  try {
    const response = await request(link.fetchUrl, {
      redirect: 'manual',
      credentials: 'omit',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(9000),
    })
    return parseWechatShare(await readText(response, 'text/html'), link.url, Date.now())
  } catch {
    return { status: 'unavailable', url: link.url, checked: Date.now() }
  }
}

const identifier = z.string().regex(wechatProductId)
const product = z.object({
  product_id: identifier,
  status: z.number().int(),
  title: z.string().trim().min(1).max(300),
  timing_onsale_info: z
    .object({ status: z.number().int(), is_hide_price: z.number().int().optional() })
    .nullish(),
  skus: z.array(z.unknown()).max(500).optional(),
})
const sku = z.object({
  sku_id: identifier,
  status: z.union([z.literal(0), z.literal(5)]),
  sale_price: z.number().int().positive().max(999999999),
  stock_num: z.number().int().min(0).optional(),
  sku_attrs: z
    .array(z.object({ attr_key: z.string().max(70), attr_value: z.string().max(100) }))
    .max(20)
    .optional(),
})

export function parseWechatQuote(text: string, id: string, checked: number): WechatShopQuote | null {
  const raw = JSON.parse(text, (key, value: unknown, context?: { source?: string }) =>
    (key === 'sku_id' || key === 'product_id') && typeof value === 'number' ? context?.source : value,
  )
  const envelope = z.object({ errcode: z.number().int(), product: z.unknown().optional() }).parse(raw)
  if (envelope.errcode === 10020052 || envelope.errcode === 10020065) return null
  if (envelope.errcode !== 0) throw Error('微信小店网关拒绝查询')
  const row = product.safeParse(envelope.product)
  if (
    !row.success ||
    row.data.product_id !== id ||
    row.data.status !== 5 ||
    row.data.timing_onsale_info?.is_hide_price === 1
  )
    return null
  const duplicates = new Set<string>()
  const specs = new Map<string, WechatShopQuote['skus'][number]>()
  for (const entry of row.data.skus ?? []) {
    const parsed = sku.safeParse(entry)
    if (!parsed.success) continue
    const item = parsed.data
    if (duplicates.has(item.sku_id)) continue
    if (specs.has(item.sku_id)) {
      duplicates.add(item.sku_id)
      specs.delete(item.sku_id)
      continue
    }
    specs.set(item.sku_id, {
      id: item.sku_id,
      specs: (item.sku_attrs ?? [])
        .map(({ attr_key, attr_value }) => attr_key + ' ' + attr_value)
        .join(' · ')
        .slice(0, 240),
      price: item.sale_price,
      inStock: item.stock_num === undefined ? null : item.stock_num > 0,
    })
  }
  return { id, checked, title: row.data.title, skus: [...specs.values()].slice(0, 50) }
}

export async function queryWechatShop(token: string, id: string, request: typeof fetch = fetch) {
  const url = new URL('https://api.weixin.qq.com/channels/ec/product/get')
  url.searchParams.set('access_token', token)
  const response = await request(url, {
    redirect: 'manual',
    credentials: 'omit',
    method: 'POST',
    body: JSON.stringify({ product_id: identifier.parse(id), data_type: 1 }),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  })
  return parseWechatQuote(await readText(response, 'application/json'), id, Date.now())
}
