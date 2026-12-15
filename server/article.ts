import { load } from 'cheerio'
import {
  isOfficialStore,
  isTicketSource,
  offerIdPattern,
  sourcePrefixes,
  catalogSources,
  type Item,
} from '../src/model.ts'
import { platformBatches, platformName } from '../src/platform-catalog.ts'
import {
  category,
  imageLink,
  officialOfferId,
  purchaseLink,
  sourcePrice,
  productLink,
  pull,
} from './sources.ts'
import type { Store } from './store.ts'
import { recheckSuning } from './suning.ts'
import { recheckMaoyan } from './maoyan.ts'
import { readDamaiDetail } from './damai.ts'
import { readVmallDetail } from './vmall-detail.ts'
import { browserPath } from './windows.ts'
import { readXhsOffer } from './xiaohongshu.ts'
import { xhsListing } from '../src/xiaohongshu-link.ts'

export function articleUrl(id: string) {
  if (/^g\d{1,26}$/.test(id)) return 'https://guangdiu.com/detail.php?id=' + id.slice(1)
  if (/^z\d{1,26}$/.test(id)) return 'https://www.smzdm.com/p/' + id.slice(1) + '/'
  throw Error('无效来源')
}
export function articleId(value: string) {
  const xhs = xhsListing(value)
  if (xhs) return 'r' + xhs.sku
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    if (['www.smzdm.com', 'smzdm.com'].includes(url.hostname)) {
      const id = url.pathname.match(/^\/p\/(\d{1,26})\/?$/)?.[1]
      return id ? 'z' + id : null
    }
    if (['guangdiu.com', 'www.guangdiu.com'].includes(url.hostname) && url.pathname === '/detail.php') {
      const [id, ...repeated] = url.searchParams.getAll('id')
      return id && !repeated.length && /^\d{1,26}$/.test(id) ? 'g' + id : null
    }
    return officialOfferId(productLink(url.href))
  } catch {
    /* Invalid URL. */
  }
  return null
}
function clean(value: string) {
  return value.replace(/\s+/g, ' ').trim()
}
export function parseOfferPage(id: string, html: string) {
  const url = articleUrl(id)
  const $ = load(html)
  const guang = id.startsWith('g')
  const heading = $(guang ? '.detaildisplay .dtitlelink' : '.detail-product-header__title').first()
  const label = clean(
    (guang ? heading.find('.emphricepart') : $('.detail-product-header__price-main')).first().text(),
  )
  const title = clean(heading.clone().find('.emphricepart').remove().end().text()).slice(0, 160)
  const state = $('.detaildisplay .dtitle,.detail-product-header,[class*=expired],[class*=sold-out]').text()
  if (/已过期|已失效|已售罄|已结束|已下架/.test(state)) throw Error('来源已标记结束')
  if (!title) throw Error('原文没有可识别的商品标题')
  const price = sourcePrice(label)
  if (!price) throw Error('原文报价待核实')
  const known = new Set<string>(platformBatches.flat())
  const platform = guang
    ? ($('.detaildisplay .dabstract a')
        .toArray()
        .map((a) => clean($(a).text()))
        .find((m) => known.has(m)) ?? '其他')
    : platformName(clean($('.detail-product-header__shop-name').first().text()))
  const buy = purchaseLink(
    $(guang ? '.detaildisplay .dtitlegotobuy' : '.detail-product-header__cover-frame')
      .first()
      .attr('href'),
    url,
  )
  const image = imageLink(
    $(guang ? '.detaildisplay .simgaheadleftimg' : '.detail-product-header__cover')
      .first()
      .attr('src'),
    url,
  )
  const terms = clean(
    $(guang ? '.detaildisplay .dabstract' : '.detail-buy-steps__list')
      .first()
      .text(),
  )
  return {
    id,
    url,
    buy,
    image,
    title,
    price,
    platform,
    category: category(title),
    source: guang ? ('逛丢' as const) : ('什么值得买' as const),
    offer: ('【原文报价】' + label + (terms ? ' · ' + terms : '')).slice(0, 280),
  }
}
export function parseArticle(item: Item, html: string) {
  const current = parseOfferPage(item.id, html)
  const normalize = (s: string) => s.normalize('NFKC').replace(/\s/g, '').toLowerCase()
  if (normalize(current.title) !== normalize(item.title)) throw Error('原文标题或页面结构有变')
  if (
    current.platform !== '其他' &&
    item.platform !== '其他' &&
    current.platform !== platformName(item.platform)
  )
    throw Error('原文所示平台有变')
  const prior = item.offer.replace(/^【原文报价】.*? · /, '')
  const offer = current.offer.includes(' · ') ? current.offer : (current.offer + ' · ' + prior).slice(0, 280)
  return { ...item, price: current.price, offer }
}
async function fetchArticle(id: string) {
  const res = await fetch(articleUrl(id), { redirect: 'manual', signal: AbortSignal.timeout(9000) })
  if (!res.ok || !res.body || !res.headers.get('content-type')?.includes('text/html')) {
    await res.body?.cancel()
    throw Error(res.status >= 300 && res.status < 400 ? '原文已重定向，优惠当前不可用' : '原文暂时无法获取')
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder(
    /charset=gb/i.test(res.headers.get('content-type') || '') ? 'gb18030' : 'utf8',
  )
  let size = 0
  let html = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 5000000) throw Error('原文页面过大')
      html += decoder.decode(value, { stream: true })
    }
  } finally {
    await reader.cancel()
  }
  return html + decoder.decode()
}
export async function readArticle(item: Item) {
  if (item.source === '苏宁易购') return recheckSuning(item)
  if (item.source === '猫眼') return recheckMaoyan(item)
  if (item.source === '大麦') return { ...item, ...(await readDamaiDetail(item.id)).offer }
  if (item.source === '小红书') return { ...item, ...(await readXhsOffer(item.id)), url: item.url }
  if (item.source === '华为商城') {
    if (!item.offer.startsWith('商城标价')) throw Error('来源此前为起价或预估价，保留上次报价')
    return { ...item, ...(await readVmallDetail(item.id)) }
  }
  return parseArticle(item, await fetchArticle(item.id))
}
export async function importArticle(id: string, existing?: Item) {
  if (existing?.source === '苏宁易购') return recheckSuning(existing)
  if (existing?.source === '猫眼') return recheckMaoyan(existing)
  if (existing?.source === '华为商城' && browserPath()) return readArticle(existing)
  if (!existing && /^h\d{4,22}-\d{4,22}$/.test(id) && browserPath()) return readVmallDetail(id)
  const official = catalogSources.find(
    (source) => isOfficialStore(source) && sourcePrefixes[source] === id[0] && offerIdPattern.test(id),
  )
  if (official) {
    const item = (await pull(official)).find((row) => row.id === id)
    if (!item) throw Error('来源当前没有该商品的公开报价')
    return item
  }
  const html = await fetchArticle(id)
  return existing ? parseArticle(existing, html) : parseOfferPage(id, html)
}
export function reviews(store: Store, read = readArticle) {
  const flights = new Map<string, Promise<boolean>>()
  const failed = new Map<string, number>()
  let stopped = false
  function check(id: string) {
    if (stopped) return Promise.resolve(false)
    const flight = flights.get(id)
    if (flight) return flight
    if (flights.size >= 2 || !store.watching(id)) return Promise.resolve(false)
    const prior = store.reviewTime(id)
    const minutes = Math.min(
      6 * 60,
      Math.max(1, failed.get(id) || 0 ? 10 * 2 ** Math.min(5, failed.get(id)! - 1) : 1),
    )
    if (prior && Date.now() - prior < minutes * 60000) return Promise.resolve(false)
    const started = Date.now()
    const item = store.get(id)
    if (
      isOfficialStore(item.source) &&
      !['苏宁易购', '猫眼', '大麦', '华为商城', '小红书'].includes(item.source)
    )
      return Promise.resolve(false)
    const result = read(item)
      .then((updated) => {
        if (stopped || !store.watching(id) || store.get(id).checked > started) return false
        store.record(item.source, [updated], Date.now(), null, undefined, true)
        store.reviewed(
          id,
          Date.now(),
          isTicketSource(item.source)
            ? '已回查演出公开报价'
            : item.source === '苏宁易购'
              ? '已回查上海公开报价'
              : item.source === '华为商城' || item.source === '小红书'
                ? '已回查同规格商城标价'
                : '已回查原文报价',
        )
        failed.delete(id)
        return true
      })
      .catch((e) => {
        if (!stopped && store.watching(id)) {
          failed.set(id, (failed.get(id) || 0) + 1)
          const message =
            e instanceof Error && /^(原文|来源)/.test(e.message) ? e.message : '回查失败，保留上次报价'
          store.reviewed(id, Date.now(), message)
        }
        return false
      })
      .finally(() => flights.delete(id))
    flights.set(id, result)
    return result
  }
  return {
    check,
    async missing(since: number) {
      const queue = store.missing(since)
      for (const { id } of queue) {
        if (stopped) break
        await check(id)
      }
    },
    async stop() {
      stopped = true
      await Promise.allSettled(flights.values())
    },
  }
}
