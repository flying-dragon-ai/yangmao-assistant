import { createHmac, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { cents } from '../src/model.ts'
import { vipIds } from '../src/vip-link.ts'

const gateway = 'https://gw.vipapis.com/'
type Credentials = { key: string; secret: string }
type Product = NonNullable<ReturnType<typeof vipIds>>
const goodsId = z.string().regex(/^[1-9]\d{3,18}$/)
const matches = z.object({
  goodsId,
  goodsName: z.string().trim().min(1).max(300),
  brandId: z.string().nullish(),
  vipPrice: z.union([z.string(), z.number()]).nullish(),
})
const response = z.object({
  returnCode: z.union([z.string(), z.number()]),
  result: z.unknown().optional(),
})

export function vipRequest(
  credentials: Credentials,
  goods: string,
  now = Date.now(),
  requestId: string = randomUUID(),
) {
  const body = JSON.stringify({ goodsIdList: [goodsId.parse(goods)], requestId })
  const params = {
    appKey: credentials.key,
    format: 'json',
    method: 'getByGoodsIds',
    service: 'com.vip.adp.api.open.service.UnionGoodsService',
    timestamp: String(Math.floor(now / 1000)),
    version: '1.0.0',
  }
  const canonical = Object.entries(params)
    .sort()
    .map(([key, value]) => key + value)
    .join('')
  const sign = createHmac('md5', credentials.secret)
    .update(canonical + body)
    .digest('hex')
    .toUpperCase()
  const url = new URL(gateway)
  url.search = new URLSearchParams({ ...params, sign }).toString()
  return { url, body }
}

export function parseVipQuote(text: string, product: Product) {
  const data = response.parse(
    JSON.parse(text, (key, value: unknown, context?: { source?: string }) => {
      return (key === 'goodsId' || key === 'brandId') && typeof value === 'number' ? context?.source : value
    }),
  )
  if (!['0', '0000'].includes(String(data.returnCode))) throw new Error('唯品会联盟拒绝查询')
  const result = z.object({ success: z.array(z.unknown()).max(100) }).parse(data.result)
  const candidates = result.success.flatMap((record) => {
    const item = matches.safeParse(record)
    if (!item.success || item.data.goodsId !== product.goods) return []
    if (item.data.brandId && item.data.brandId !== product.brand) return []
    const price = cents(String(item.data.vipPrice ?? ''))
    return [{ title: item.data.goodsName, price: price || null }]
  })
  if (candidates.length !== 1) return null
  return candidates[0]
}

export function vipUnion(credentials: Credentials | null, request = fetch) {
  let next = 0
  let busy = false
  return {
    enabled: !!credentials,
    async lookup(product: Product) {
      if (!credentials) throw new Error('唯品会联盟未配置')
      const now = Date.now()
      if (busy || now < next) throw new Error('刚发起过查询，请稍后再试')
      next = now + 2000
      busy = true
      try {
        const { url, body } = vipRequest(credentials, product.goods)
        const res = await request(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body,
          credentials: 'omit',
          redirect: 'error',
          signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) {
          await res.body?.cancel()
          throw new Error('联网失败')
        }
        return { product: parseVipQuote(await res.text(), product), checked: Date.now() }
      } catch {
        next = Date.now() + 60000
        throw new Error('唯品会联盟查询失败，请检查本机应用权限后重试')
      } finally {
        busy = false
      }
    },
  }
}
