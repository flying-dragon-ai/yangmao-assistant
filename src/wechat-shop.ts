const origin = 'https://store.weixin.qq.com'
const shopPath = /^\/shop\/a\/[a-zA-Z0-9]{8,64}\/?$/
export const wechatProductId = /^[1-9][0-9]{5,23}$/

export function wechatShopLink(input: string) {
  const links = input.match(/https:\/\/[^\s，。；、！）】<>"'“”]+/g)
  if (!links || links.length !== 1 || links[0].length > 2048) return null
  try {
    const url = new URL(links[0])
    if (url.origin !== origin || url.username || url.password || !shopPath.test(url.pathname)) return null
    return { url: url.href, fetchUrl: origin + url.pathname.replace(/\/$/, '') }
  } catch {
    return null
  }
}

export type WechatShopPreview = {
  url: string
  checked: number
} & (
  | { status: 'ready'; title: string; shop: string | null; tag: string | null }
  | { status: 'removed' | 'invalid' | 'unavailable' }
)

export type WechatShopQuote = {
  id: string
  title: string
  checked: number
  skus: { id: string; specs: string; price: number; inStock: boolean | null }[]
}
