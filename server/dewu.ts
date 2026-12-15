import { load } from 'cheerio'
import { cents } from '../src/model.ts'
import { dewuProduct, dewuShare, dewuUrl, type DewuPreview } from '../src/dewu-link.ts'

export function dewuPage(html: string) {
  const $ = load(html)
  const title = $('[class^="_priceCon_"]')
    .first()
    .siblings('[class^="_title_"]')
    .first()
    .text()
    .trim()
    .slice(0, 180)
  if (!title) throw Error('得物商品资料暂时无法读取，请在 App 打开原商品')
  const specs = new Map<string, string>()
  $('[class^="_itemTitle_"]').each((_, node) => {
    const row = $(node)
    specs.set(row.text().trim(), row.siblings('[class^="_itemValue_"]').first().text().trim())
  })
  const model = specs.get('主货号') || specs.get('货号') || ''
  const retail = cents((specs.get('发售价格') || '').replace(/^[¥￥]\s*/, ''))
  const image = $('img[src^="https://webimg.dewucdn.com/pro-img/"]').first().attr('src')
  return {
    title,
    model: model.length && model.length <= 90 ? model : null,
    retail: retail || null,
    image: image && image.length < 2048 ? image : null,
  }
}

async function dewuDestination(share: URL, request: typeof fetch, signal: AbortSignal) {
  let product = dewuProduct(share)
  if (!product) {
    if (share.hostname !== 'dw4.co') return null
    const response = await request(share, { credentials: 'omit', redirect: 'manual', signal })
    const destination = response.headers.get('location')
    await response.body?.cancel()
    if (destination && [301, 302, 303, 307, 308].includes(response.status)) {
      product = dewuProduct(new URL(destination, share))
    }
  }
  return product ? { product, url: dewuUrl(product) } : null
}

export async function inspectDewu(input: string, request = fetch): Promise<DewuPreview> {
  const share = dewuShare(input)
  if (!share) throw Error('请粘贴一个得物商品或分享链接')
  const signal = AbortSignal.timeout(14000)
  const resolved = await dewuDestination(share, request, signal)
  if (!resolved) throw Error('分享链接未指向单件得物商品')
  const { product, url } = resolved
  const res = await request(url, { credentials: 'omit', redirect: 'error', signal })
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/html')) {
    await res.body?.cancel()
    throw Error('得物商品页暂时不可用，请在 App 打开')
  }
  const reader = res.body.getReader()
  let size = 0
  const chunks: Uint8Array[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 2_000_000) throw Error('得物商品页超出读取限制')
      chunks.push(value)
    }
  } finally {
    await reader.cancel()
  }
  return { ...product, ...dewuPage(Buffer.concat(chunks).toString()), url, checked: Date.now() }
}
