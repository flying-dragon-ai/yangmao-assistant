import { createHmac } from 'node:crypto'
import { z } from 'zod'
import { douyinProductId, type DouyinQuote } from '../src/douyin-link.ts'

const gateway = 'https://openapi-fxg.jinritemai.com/buyin/kolProductsDetail'
const method = 'buyin.kolProductsDetail'
type Credentials = { key: string; secret: string; token: string }
const time = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium',
})
const money = z.number().int().positive().max(999999999)
const rows = z.object({ products: z.array(z.unknown()).max(100) })
const copy = z.object({
  base_info: z.object({
    product_id: z.string().regex(douyinProductId),
    title: z.string().trim().min(1).max(300),
    price: z.unknown().optional(),
    in_stock: z.boolean().optional(),
  }),
  coupon_info: z.object({ success: z.boolean().optional(), coupon_price: z.unknown().optional() }).nullish(),
})
export function douyinRequest(credentials: Credentials, id: string, now = new Date()) {
  if (!douyinProductId.test(id)) throw Error('无效的抖音商品编号')
  const body = '{"fields":"base_info,coupon_info","product_ids":[' + id + ']}'
  const timestamp = time.format(now)
  const ordered =
    'app_key' + credentials.key + 'method' + method + 'param_json' + body + 'timestamp' + timestamp + 'v2'
  const sign = createHmac('sha256', credentials.secret)
    .update(credentials.secret + ordered + credentials.secret)
    .digest('hex')
  const url = new URL(gateway)
  url.search = new URLSearchParams({
    app_key: credentials.key,
    method,
    timestamp,
    v: '2',
    sign,
    sign_method: 'hmac-sha256',
    access_token: credentials.token,
  }).toString()
  return { url, body }
}

export function parseDouyinQuote(text: string, id: string): DouyinQuote | null {
  const raw = JSON.parse(text, (key, value: unknown, context?: { source?: string }) =>
    key === 'product_id' && typeof value === 'number' ? context?.source : value,
  )
  const envelope = z
    .object({ code: z.union([z.string(), z.number()]), data: z.unknown().optional() })
    .parse(raw)
  if (String(envelope.code) !== '10000') throw Error('抖音精选联盟拒绝查询')
  if (envelope.data == null) return null
  const items = rows.parse(envelope.data).products.flatMap((entry) => {
    const item = copy.safeParse(entry)
    return item.success && item.data.base_info.product_id === id ? [item.data] : []
  })
  if (items.length !== 1) return null
  const { base_info: base, coupon_info: promotion } = items[0]
  const price = money.safeParse(base.price).data ?? null
  const coupon = promotion?.success ? (money.safeParse(promotion.coupon_price).data ?? null) : null
  return {
    title: base.title,
    price,
    coupon: coupon !== null && price !== null && coupon <= price ? coupon : null,
    available: base.in_stock ?? null,
  }
}

export async function lookupDouyin(credentials: Credentials, id: string, request = fetch) {
  const { url, body } = douyinRequest(credentials, id)
  const response = await request(url, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw Error('抖音精选联盟网关不可用')
  }
  return parseDouyinQuote(await response.text(), id)
}
