import { createHash } from 'node:crypto'
import { z } from 'zod'
import { cents } from '../src/model.ts'
import { productLink } from './sources.ts'

const gateway = 'https://api.jd.com/routerjson'
const method = 'jd.union.open.goods.promotiongoodsinfo.query'
const envelopeKey = 'jd_union_open_goods_promotiongoodsinfo_query'
const formatTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium',
})
type Credentials = { key: string; secret: string }

const resultSchema = z.object({
  code: z.union([z.string(), z.number()]),
  data: z.array(z.unknown()).nullish(),
})
const productSchema = z.object({
  skuId: z.union([z.number().int().safe(), z.string().regex(/^\d{4,22}$/)]),
  goodsName: z.string().trim().min(1).max(300),
  unitPrice: z.union([z.number(), z.string()]).nullish(),
})

export function jdSku(value: string) {
  if (productLink(value)?.platform !== '京东') return null
  return new URL(value).pathname.match(/(\d+)\.html$/)?.[1] ?? null
}

export function queryForm(credentials: Credentials, sku: string, now = new Date()) {
  if (!/^\d{4,22}$/.test(sku)) throw new Error('无效京东 SKU')
  const params = {
    method,
    app_key: credentials.key,
    format: 'json',
    v: '1.0',
    sign_method: 'md5',
    timestamp: formatTime.format(now),
    // The promotion goods endpoint expects a comma-separated string even for one SKU.
    '360buy_param_json': JSON.stringify({ skuIds: sku }),
  }
  const canonical = Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => key + value)
    .join('')
  const sign = createHash('md5')
    .update(credentials.secret + canonical + credentials.secret)
    .digest('hex')
    .toUpperCase()
  return new URLSearchParams({ ...params, sign })
}

export function parsePromotion(raw: unknown, sku: string) {
  const response = z.record(z.string(), z.unknown()).parse(raw)
  const envelope = z
    .object({
      code: z.union([z.string(), z.number()]).optional(),
      result: z.unknown().optional(),
      queryResult: z.unknown().optional(),
    })
    .parse(response[envelopeKey + '_response'] ?? response[envelopeKey + '_responce'])
  if (envelope.code !== undefined && ![0, 200].includes(Number(envelope.code)))
    throw new Error('接口拒绝查询')
  const value = envelope.result ?? envelope.queryResult
  const result = resultSchema.parse(typeof value === 'string' ? JSON.parse(value) : value)
  if (Number(result.code) !== 200) throw new Error('商品查询未成功')
  for (const data of result.data ?? []) {
    const item = productSchema.safeParse(data)
    if (!item.success || String(item.data.skuId) !== sku) continue
    const price = item.data.unitPrice == null ? null : cents(String(item.data.unitPrice))
    return { sku, title: item.data.goodsName, price: price && price > 0 ? price : null }
  }
  return null
}

export function jdUnion(credentials: Credentials | null, request = fetch) {
  const cache = new Map<string, { product: ReturnType<typeof parsePromotion>; checked: number }>()
  let availableAt = 0
  return {
    enabled: Boolean(credentials),
    async lookup(sku: string) {
      if (!credentials) throw new Error('京东联盟未配置')
      const now = Date.now()
      for (const [key, entry] of cache) if (now - entry.checked >= 600000) cache.delete(key)
      const cached = cache.get(sku)
      if (cached) return cached
      if (now < availableAt) throw new Error('查询间隔过短')
      availableAt = now + 2000
      try {
        const res = await request(gateway, {
          method: 'POST',
          body: queryForm(credentials, sku),
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        })
        if (!res.ok) throw new Error('联盟网关不可用')
        const entry = { product: parsePromotion(await res.json(), sku), checked: Date.now() }
        cache.set(sku, entry)
        return entry
      } catch {
        availableAt = Date.now() + 60000
        throw new Error('联盟查询失败，请检查应用权限后重试')
      }
    },
  }
}
