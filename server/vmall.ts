import { z } from 'zod'
import { cents, yuan } from '../src/model.ts'

const pageId = '301'
const catalogueUrl = 'https://openapi.vmall.com/mcp/content/getPageInfoListAsync'
const identifier = z
  .union([z.string(), z.number().int().safe()])
  .transform(String)
  .pipe(z.string().regex(/^\d{4,22}$/))
const money = z.union([z.string(), z.number().finite()]).transform((value) => cents(String(value)))
const entry = z.object({
  dataType: z.enum(['prod', 'selectionSet']),
  productPageType: z.literal(0),
  prdId: identifier,
  skuCode: identifier,
  prdName: z.string().trim().min(1).max(160),
  sbomName: z.string().trim().max(160).nullish(),
  displayPrice: money,
  originPrice: money.nullish(),
  salePrice: money.nullish(),
  estPrice: money.nullish(),
  priceEndWithQi: z.union([z.literal(1), z.literal('1'), z.literal(0), z.literal('0')]).nullish(),
  priceMode: z.union([z.literal(1), z.literal('1')]),
  photoPath: z.string().optional(),
  photoName: z.string().optional(),
})
const shape = z.object({
  code: z.union([z.literal(0), z.literal('0')]),
  pageInfos: z.array(
    z.object({
      pageId: z.union([z.number(), z.string()]).transform(String),
      cards: z.array(z.unknown()),
    }),
  ),
})
const cardSchema = z.object({
  cardType: z.literal('prod'),
  pcDataSourceList: z.array(z.unknown()).nullish(),
  dataSourceList: z.array(z.unknown()).nullish(),
})
const shelfSchema = z.object({
  dataSourceType: z.literal('prod'),
  product: z.object({ dataInfos: z.array(z.unknown()) }),
})

export function vmallProductUrl(productId: string, sku: string) {
  return (
    'https://www.vmall.com/product/comdetail/index.html?' +
    new URLSearchParams({ prdId: productId, sbomCode: sku })
  )
}

export function vmallPicture(base?: string, filename?: string) {
  if (
    !base ||
    !filename ||
    !/^\/(?:FssCdnProxy|uomcdn)\/(?:[A-Za-z0-9_-]+\/)+$/.test(base) ||
    !/^[\w-]+\.(?:png|jpe?g|webp)$/i.test(filename)
  )
    return null
  return 'https://res.vmallres.com' + base + filename
}

export function parseVmallCatalogue(raw: unknown) {
  const home = shape.parse(raw).pageInfos.find((page) => page.pageId === pageId)
  if (!home) throw Error('华为商城未返回当前首页目录')
  const products = new Map<
    string,
    { id: string; title: string; url: string; image: string | null; price: number; offer: string }
  >()
  const conflicted = new Set<string>()
  for (const candidate of home.cards) {
    const card = cardSchema.safeParse(candidate)
    if (!card.success) continue
    for (const source of [...(card.data.pcDataSourceList ?? []), ...(card.data.dataSourceList ?? [])]) {
      const shelf = shelfSchema.safeParse(source)
      if (!shelf.success) continue
      for (const raw of shelf.data.product.dataInfos) {
        const result = entry.safeParse(raw)
        if (!result.success) continue
        const item = result.data
        const price = item.displayPrice
        const estimated = item.estPrice != null && item.estPrice > 0 && item.estPrice === price
        if (!price || (item.salePrice != null && item.salePrice !== price && !estimated)) continue
        const id = 'h' + item.prdId + '-' + item.skuCode
        if (conflicted.has(id)) continue
        const label = estimated
          ? '商城预估到手价'
          : String(item.priceEndWithQi) === '1'
            ? '商城起价'
            : '商城标价'
        const offer = (
          label +
          ' ¥' +
          yuan(price) +
          (item.originPrice && item.originPrice > price ? ' · 页面参考原价 ¥' + yuan(item.originPrice) : '') +
          (item.sbomName ? ' · 规格 ' + item.sbomName : '')
        ).slice(0, 200)
        const existing = products.get(id)
        if (existing && (existing.offer !== offer || existing.title !== item.prdName)) {
          products.delete(id)
          conflicted.add(id)
          continue
        }
        if (!existing)
          products.set(id, {
            id,
            title: item.prdName,
            url: vmallProductUrl(item.prdId, item.skuCode),
            image: vmallPicture(item.photoPath, item.photoName),
            price,
            offer,
          })
      }
    }
  }
  const found = [...products.values()].slice(0, 200)
  if (!found.length) throw Error('未解析出华为商城公开商品')
  return found
}

export async function pullVmall(request = fetch) {
  const url = catalogueUrl + '?' + new URLSearchParams({ pageId, lang: 'zh_CN', country: 'CN', portal: '1' })
  const response = await request(url, {
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
    credentials: 'omit',
    headers: { Accept: 'application/json' },
  })
  if (!response.ok || !response.body || !response.headers.get('content-type')?.includes('application/json')) {
    await response.body?.cancel()
    throw Error('华为商城目录响应异常')
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let data = ''
  let bytes = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      if (bytes > 2_000_000) throw Error('华为商城目录超过大小限制')
      data += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
  return parseVmallCatalogue(JSON.parse(data + decoder.decode()))
}
