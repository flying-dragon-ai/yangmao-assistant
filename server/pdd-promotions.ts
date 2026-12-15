import { createHash } from 'node:crypto'
import { z } from 'zod'

const gateway = 'https://gw-api.pinduoduo.com/api/router'
type Credentials = { client: string; secret: string; pid: string }
export const pddGoodsSign = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{8,250}$/)
const dataSchema = z.object({
  goods_detail_response: z.object({
    goods_details: z.array(z.unknown()),
  }),
})
const entrySchema = z.object({
  goods_sign: pddGoodsSign,
  goods_id: z.union([z.number().int().safe(), z.string().regex(/^\d{4,22}$/)]).optional(),
  goods_name: z.string().trim().min(1).max(300),
  min_group_price: z.number().int().positive().max(999999999).nullish(),
})
export function pddForm(credentials: Credentials, goodsSign: string, now = Date.now()) {
  const params = {
    type: 'pdd.ddk.goods.detail',
    data_type: 'JSON',
    client_id: credentials.client,
    timestamp: String(Math.floor(now / 1000)),
    pid: credentials.pid,
    goods_sign_list: JSON.stringify([pddGoodsSign.parse(goodsSign)]),
  }
  const ordered = Object.keys(params).sort() as (keyof typeof params)[]
  const text = credentials.secret + ordered.map((key) => key + params[key]).join('') + credentials.secret
  return new URLSearchParams({ ...params, sign: createHash('md5').update(text).digest('hex').toUpperCase() })
}
export function parsePddPromotion(raw: unknown, goodsSign: string, goodsId: string) {
  const data = dataSchema.parse(raw).goods_detail_response.goods_details
  for (const entry of data) {
    const parsed = entrySchema.safeParse(entry)
    if (!parsed.success || parsed.data.goods_sign !== goodsSign) continue
    const item = parsed.data
    const confirmedSku = String(item.goods_id ?? '') === goodsId
    if (item.goods_id != null && !confirmedSku) continue
    return { title: item.goods_name, price: item.min_group_price ?? null, matchingGoodsId: confirmedSku }
  }
  return null
}
export function pddPromotions(credentials: Credentials, request = fetch) {
  return async (goodsSign: string, goodsId: string) => {
    const res = await request(gateway, {
      method: 'POST',
      body: pddForm(credentials, goodsSign),
      signal: AbortSignal.timeout(8000),
      redirect: 'error',
    })
    if (!res.ok) throw new Error('多多进宝网关不可用')
    return { product: parsePddPromotion(await res.json(), goodsSign, goodsId), checked: Date.now() }
  }
}
