const origin = 'https://www.xiaohongshu.com'
export const xhsSku = /^[0-9a-f]{24}$/
export const xhsOfferId = /^r[0-9a-f]{24}$/
export const xhsProductUrl = (sku: string) => origin + '/goods-detail/' + sku

export function xhsListing(input: string) {
  const links = input.match(/https:\/\/[^\s，。；、！）】<>"'“”]+/g)
  if (!links || links.length !== 1 || links[0].length > 2048) return null
  try {
    const url = new URL(links[0])
    if (url.origin !== origin || url.username || url.password) return null
    const sku = /^\/goods-detail\/([0-9a-f]{24})\/?$/.exec(url.pathname)?.[1]
    return sku ? { sku, url: url.href } : null
  } catch {
    return null
  }
}
