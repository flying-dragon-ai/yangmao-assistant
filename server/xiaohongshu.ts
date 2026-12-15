import { z } from 'zod'
import { cents, yuan } from '../src/model.ts'
import { isbn13 } from '../src/book-compare.ts'
import { xhsOfferId, xhsProductUrl, xhsSku } from '../src/xiaohongshu-link.ts'
import { category, type Offer } from './sources.ts'

const detailApi = 'https://mall.xiaohongshu.com/api/store/jpd/edith/detail/h5/toc'
const hex = z.string().regex(xhsSku)
const value = z.number().int().positive().max(999999999)
const content = z.string().trim().min(1).max(400)
const displayPrice = z.object({ price: z.number().positive(), priceText: z.string() })
const entry = z.object({
  skuInfo: z.object({ type: z.literal('normal') }),
  descriptionH5: z.object({ name: content, skuId: hex }),
  sellerH5: z.object({ name: content, id: hex }),
  selectedH5: z.object({ text: content.nullish(), skuId: hex.nullish() }),
  bottomBarMainH5: z.object({
    skuId: hex,
    seller: z.object({ sellerId: hex }),
    price: value,
    isSingleVariant: z.boolean(),
    buttons: z
      .array(z.object({ type: z.string(), actionType: z.string(), isDepositSale: z.boolean().nullish() }))
      .min(1)
      .max(8),
    dealPrice: displayPrice.nullish(),
  }),
  priceH5: z.object({
    highlightPrice: z.number().positive(),
    priceIntegerPart: z.string().regex(/^\d{1,7}$/),
    priceDecimalPart: z
      .string()
      .regex(/^\.?\d{1,2}$/)
      .nullish(),
    isConfidential: z.boolean().nullish(),
    dealPrice: displayPrice.nullish(),
  }),
  profitBarV1: z
    .object({ profitType: z.string().nullish(), tags: z.array(z.string().max(90)).max(12) })
    .nullish(),
  carouselH5: z.object({ images: z.array(z.object({ url: z.string().max(1500) })).max(40) }).nullish(),
  variantsParams: z
    .object({ list: z.array(z.object({ name: z.string(), value: z.string() })).max(80) })
    .nullish(),
})
const envelope = z.object({
  success: z.boolean(),
  error_code: z.number().int(),
  data: z.unknown().optional(),
})
const template = z.object({ template_data: z.array(z.unknown()).length(1) })

function picture(value: string | undefined) {
  if (!value) return null
  try {
    const url = new URL(value.startsWith('//') ? 'https:' + value : value)
    if (
      url.protocol === 'https:' &&
      /^mall-i[0-9]+\.xhscdn\.com$/.test(url.hostname) &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^\/(?:material_space|arkgoods)\//.test(url.pathname)
    )
      return url.href
  } catch {
    return null
  }
  return null
}

export function xhsPublicOffer(payload: unknown, expectedSku: string): Offer {
  const result = envelope.safeParse(payload)
  if (!result.success) throw Error('来源商品详情格式已变化，无法核对价格')
  if (result.data.error_code === 602) throw Error('来源商品已不存在，保留上次报价')
  if (!result.data.success || result.data.error_code !== 0) throw Error('来源目前未返回公开详情')
  const page = template.safeParse(result.data.data)
  if (!page.success) throw Error('来源商品没有唯一的公开商品详情')
  const data = entry.safeParse(page.data.template_data[0])
  if (!data.success) throw Error('来源商品资料不完整，无法核对规格和标价')
  const { skuId, seller, buttons, isSingleVariant, price, dealPrice } = data.data.bottomBarMainH5
  const { descriptionH5, sellerH5, selectedH5, priceH5, profitBarV1, variantsParams, carouselH5 } = data.data
  if (
    skuId !== expectedSku ||
    descriptionH5.skuId !== expectedSku ||
    sellerH5.id !== seller.sellerId ||
    (selectedH5.skuId && selectedH5.skuId !== expectedSku) ||
    (!isSingleVariant && (!selectedH5.text || selectedH5.skuId !== expectedSku))
  )
    throw Error('来源返回的商品、规格或店铺与链接不一致')
  if (
    !buttons.some(
      (button) =>
        button.actionType === 'instantBuy' &&
        ['instantBuy', 'couponBuy'].includes(button.type) &&
        !button.isDepositSale,
    )
  )
    throw Error('来源该规格当前无普通在售报价，保留上次记录')
  const fractional = priceH5.priceDecimalPart?.replace(/^\./, '')
  const listed = cents(priceH5.priceIntegerPart + (fractional ? '.' + fractional : ''))
  if (priceH5.isConfidential || price !== listed || price !== cents(String(priceH5.highlightPrice)))
    throw Error('来源该规格的公开标价不一致，保留上次记录')
  const conditions =
    profitBarV1?.profitType === 'COUPON'
      ? profitBarV1.tags
          .filter((tag) => /券/.test(tag))
          .join('、')
          .slice(0, 74)
      : ''
  const shown = priceH5.dealPrice
  const coupon =
    conditions && shown?.priceText === '券后价' && dealPrice?.priceText === '券后'
      ? cents(String(shown.price))
      : null
  const title = descriptionH5.name.replace(/\s+/g, ' ').slice(0, 160)
  const offer = [
    '商城标价 ¥' + yuan(price),
    coupon && dealPrice && coupon < price && coupon === cents(String(dealPrice.price))
      ? '券后参考 ¥' + yuan(coupon)
      : '',
    conditions,
    selectedH5.text ? '规格 ' + selectedH5.text.slice(0, 45) : '单一规格',
    sellerH5.name.slice(0, 38),
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 200)
  return {
    id: 'r' + skuId,
    source: '小红书',
    platform: '小红书',
    category: variantsParams?.list.some((row) => row.name === 'ISBN编号' && isbn13(row.value))
      ? '图书'
      : category(title),
    title,
    price,
    offer,
    url: xhsProductUrl(skuId),
    buy: null,
    image: picture(carouselH5?.images[0]?.url),
  }
}

export async function readXhsOffer(id: string, request: typeof fetch = fetch) {
  if (!xhsOfferId.test(id)) throw Error('来源商品编号不正确')
  const code = id.slice(1)
  const url = new URL(detailApi)
  url.search = new URLSearchParams({ version: '0.0.5', item_id: code }).toString()
  const res = await request(url, {
    headers: { Accept: 'application/json', Referer: xhsProductUrl(code) },
    redirect: 'manual',
    credentials: 'omit',
    signal: AbortSignal.timeout(9000),
  })
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('application/json')) {
    await res.body?.cancel()
    throw Error('来源详情暂时无法读取，请打开商城核对')
  }
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 500_000) throw Error('来源商品详情超出大小限制')
      parts.push(value)
    }
  } finally {
    await reader.cancel()
  }
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.concat(parts, size).toString('utf-8'))
  } catch {
    throw Error('来源详情响应无法解析')
  }
  return xhsPublicOffer(payload, code)
}
