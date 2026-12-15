import { productLink, type Offer } from './sources.ts'
import { dewuProduct, dewuUrl } from '../src/dewu-link.ts'
import { douyinLink } from '../src/douyin-link.ts'

// Only inspect public landing-page metadata. Do not execute scripts, send cookies or request a merchant page.
const paths: Record<string, RegExp> = {
  'union-click.jd.com': /^\/(?:jdc|jda|jdb|jds)$/,
  'guangdiu.com': /^\/go\.php$/,
  'go.smzdm.com': /^\/[\w/-]+$/,
}
function safeUrl(value: string, base?: string) {
  try {
    const u = new URL(value, base)
    if (u.protocol === 'https:' && !u.port && !u.username && !u.password && u.href.length <= 10000) return u
  } catch {
    /* ignore malformed addresses */
  }
}
function vipRedirect(url: URL) {
  if (url.hostname !== 't.vip.com' || url.pathname !== '/redirect.php') return null
  const [value, repeated] = url.searchParams.getAll('url')
  if (!value || repeated !== undefined || value.length > 6000) return null
  try {
    if (value.startsWith('https://')) return destination(value, '唯品会')
    if (!/^[\w+/-]+={0,2}$/.test(value)) return null
    const payload: unknown = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
    if (payload && typeof payload === 'object' && 'desturl' in payload && typeof payload.desturl === 'string')
      return destination(payload.desturl, '唯品会')
  } catch {
    /* Invalid promotion metadata. */
  }
  return null
}
export function destination(value: string, platform: string) {
  const u = safeUrl(value)
  if (!u) return null
  if (platform === '抖音商城') return douyinLink(u.href)?.url ?? null
  if (platform === '得物') {
    const product = dewuProduct(u)
    return product && dewuUrl(product)
  }
  if (u.hostname === 'mobile.yangkeduo.com' && u.pathname === '/duo_coupon_landing.html') {
    const id = u.searchParams.get('goods_id')
    if (!id || !/^\d{4,22}$/.test(id)) return null
    return platform === '拼多多' ? 'https://mobile.yangkeduo.com/goods.html?goods_id=' + id : null
  }
  const product = productLink(u.href)
  if (!product || product.platform !== platform) return null
  const out = new URL(u.origin + u.pathname)
  for (const key of ['id', 'goods_id', 'skuId', 'product_id', 'prdId', 'sbomCode']) {
    const v = u.searchParams.get(key)
    if (v && /^\d{1,22}$/.test(v)) out.searchParams.set(key, v)
  }
  return out.href
}
export async function locate(
  item: Pick<Offer, 'platform' | 'buy'>,
  request = fetch,
  extractTaobao?: (href: string, platform: '淘宝' | '天猫') => Promise<string | null>,
) {
  let url = item.buy ? safeUrl(item.buy) : undefined
  const seen = new Set<string>()
  const signal = AbortSignal.timeout(12000)
  while (url && !seen.has(url.href) && seen.size <= 5) {
    const direct = destination(url.href, item.platform)
    if (direct) return direct
    if (item.platform === '唯品会' && url.hostname === 't.vip.com') return vipRedirect(url)
    if (
      extractTaobao &&
      url.hostname === 's.click.taobao.com' &&
      (item.platform === '淘宝' || item.platform === '天猫')
    )
      return extractTaobao(url.href, item.platform)
    if (!Object.hasOwn(paths, url.hostname) || !paths[url.hostname].test(url.pathname) || seen.size === 5)
      break
    seen.add(url.href)
    const response = await request(url.href, { redirect: 'manual', signal, credentials: 'omit' })
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel()
      url = safeUrl(response.headers.get('location') || '', url.href)
      continue
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      break
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let length = 0
    try {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        length += part.value.length
        if (length > 256 * 1024) return null
        chunks.push(part.value)
      }
    } finally {
      await reader.cancel()
    }
    const html = Buffer.concat(chunks).toString('utf8')
    const jump =
      html.match(
        /(?:\bhrl|(?:window\.|top\.|self\.)?location(?:\.href)?)\s*=\s*['"](https:\/\/[^'"\s]+)['"]/,
      )?.[1] ?? html.match(/https:\/\/mobile\.yangkeduo\.com\/duo_coupon_landing\.html\?[^'"\s<]+/)?.[0]
    const vip =
      item.platform === '唯品会' && url.hostname === 'guangdiu.com'
        ? html.match(
            /\bvar\s+([\w$]+)\s*=\s*['"](https:\/\/t\.vip\.com\/redirect\.php\?[^'"\s<>]+)['"]\s*;\s*window\.location\.href\s*=\s*\1\s*;/,
          )?.[2]
        : undefined
    const target = jump ?? vip
    url = target ? safeUrl(target.replaceAll('&amp;', '&')) : undefined
  }
  return null
}
