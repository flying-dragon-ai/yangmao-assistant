const paths = new Set(['/views/product/item2', '/ecommerce/trade/detail/index.html'])
export const douyinProductId = /^[1-9]\d{7,18}$/

export function douyinLink(input: string) {
  const urls = input.match(/https:\/\/[^\s，。；、！）】<>"'“”]+/g)
  if (!urls || urls.length !== 1) return null
  try {
    const url = new URL(urls[0])
    if (
      url.origin !== 'https://haohuo.jinritemai.com' ||
      url.username ||
      url.password ||
      !paths.has(url.pathname)
    )
      return null
    const ids = url.searchParams.getAll('id')
    if (ids.length !== 1 || !douyinProductId.test(ids[0])) return null
    return { id: ids[0], url: url.origin + url.pathname + '?id=' + ids[0] }
  } catch {
    return null
  }
}

export type DouyinQuote = {
  title: string
  price: number | null
  coupon: number | null
  available: boolean | null
}
export type DouyinPreview = NonNullable<ReturnType<typeof douyinLink>> & {
  status: 'unconfigured' | 'unavailable' | 'no-match' | 'quoted'
  quote: DouyinQuote | null
  checked: number
}
