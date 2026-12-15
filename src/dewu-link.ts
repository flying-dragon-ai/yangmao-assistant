export type DewuProduct = { id: string; sku: string | null; option: string | null }

export function dewuProduct(url: URL): DewuProduct | null {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const page = url.hostname === 'fast.dewu.com' && url.pathname === '/page/productDetail'
  const router =
    ['fast.dewu.com', 'm.dewu.com'].includes(url.hostname) && url.pathname === '/router/product/ProductDetail'
  if (!page && !router) return null
  const read = (key: string) => {
    const values = url.searchParams.getAll(key)
    if (!values.length) return null
    return values.length === 1 && /^[1-9]\d{2,19}$/.test(values[0]) ? values[0] : undefined
  }
  const id = read('spuId')
  const sku = read('skuId')
  const option = read('propertyValueId')
  return id && sku !== undefined && option !== undefined ? { id, sku, option } : null
}

export function dewuUrl(product: DewuProduct) {
  const url = new URL('https://fast.dewu.com/page/productDetail')
  url.searchParams.set('spuId', product.id)
  if (product.sku) url.searchParams.set('skuId', product.sku)
  if (product.option) url.searchParams.set('propertyValueId', product.option)
  return url.href
}

export function dewuShare(input: string) {
  const matches = input.match(/https:\/\/[^\s，。；、！）】<>"'“”]+/g)
  if (!matches || matches.length !== 1) return null
  try {
    const url = new URL(matches[0])
    if (dewuProduct(url)) return url
    return url.origin === 'https://dw4.co' &&
      !url.username &&
      !url.password &&
      /^\/t\/A\/[\w-]{4,40}$/.test(url.pathname)
      ? new URL(url.origin + url.pathname)
      : null
  } catch {
    return null
  }
}

export type DewuPreview = DewuProduct & {
  title: string
  url: string
  model: string | null
  image: string | null
  retail: number | null
  checked: number
}
