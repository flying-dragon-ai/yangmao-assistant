import { vipIds } from './vip-link.ts'
import { dewuProduct, dewuUrl } from './dewu-link.ts'
import { douyinLink } from './douyin-link.ts'
import { productLink } from './product-link.ts'
import { xhsListing } from './xiaohongshu-link.ts'

export type Breakdown = {
  quantity: number
  subtotal: number
  discount: number
  freight: number
  extra: number
  due: number
}
export type Statement = Breakdown & {
  deal: string
  shop: string
  variant: string
  region: string
  account: string
  product: string
}
export type CheckoutCondition = Pick<
  Statement,
  'product' | 'shop' | 'variant' | 'region' | 'account' | 'quantity'
>
export type CheckoutEvidence = { observed: number; source: 'confirmed-checkout' }
export type Receipt = Statement & { time: number; id: number; evidence?: CheckoutEvidence }
export function audit(input: Breakdown) {
  const { quantity, subtotal, discount, freight, extra, due } = input
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 9999) return null
  if (
    ![subtotal, discount, freight, extra, due].every(
      (x) => Number.isSafeInteger(x) && x >= 0 && x <= 999999999,
    )
  )
    return null
  if (subtotal <= 0 || discount > subtotal + freight + extra) return null
  const amount = subtotal + freight + extra - discount
  return { amount, match: amount === due }
}
function productIdentity(value: string) {
  try {
    const url = new URL(value)
    const douyin = douyinLink(value)
    if (douyin) return 'haohuo.jinritemai.com/' + douyin.id
    const dewu = dewuProduct(url)
    if (dewu) return dewuUrl(dewu)
    const vip = vipIds(url)
    if (vip) return 'https://detail.vip.com/detail-' + vip.brand + '-' + vip.goods + '.html'
    if (url.hostname === 'www.xiaohongshu.com') return xhsListing(value)?.sku ?? null
    if (url.hostname === 'm.damai.cn' || url.hostname === 'detail.damai.cn') {
      const match = productLink(value)
      return match ? 'damai.cn/' + match.id : null
    }
    return [
      url.hostname === 'item.vmall.com' ? 'https://www.vmall.com' : url.origin,
      url.hostname === 'www.mi.com' && /^\/shop\/buy(?:\/detail)?$/.test(url.pathname)
        ? '/shop/buy'
        : url.pathname,
      ...['id', 'goods_id', 'skuId', 'product_id', 'prdId', 'sbomCode'].map((k) => url.searchParams.get(k)),
    ].join('|')
  } catch {
    return null
  }
}
export function checkoutCondition(input: CheckoutCondition): CheckoutCondition {
  const { product, shop, variant, region, account, quantity } = input
  return { product, shop, variant, region, account, quantity }
}
export function sameProduct(a: string, b: string) {
  const identity = productIdentity(a)
  return identity !== null && identity === productIdentity(b)
}
export function comparable(a: CheckoutCondition, b: CheckoutCondition) {
  return (
    sameProduct(a.product, b.product) &&
    a.shop === b.shop &&
    a.variant === b.variant &&
    a.region === b.region &&
    a.account === b.account &&
    a.quantity === b.quantity
  )
}
