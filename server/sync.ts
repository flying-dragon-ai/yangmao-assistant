import { z } from 'zod'
import { sources, categories, sourcePrefixes, offerIdPattern, isOfficialStore } from '../src/model.ts'
import type { Store } from './store.ts'
import { officialOfferId, productLink, type Offer } from './sources.ts'

const link = z
  .string()
  .max(10000)
  .refine((value) => {
    try {
      const u = new URL(value)
      return (
        u.protocol === 'https:' &&
        !u.port &&
        !u.username &&
        !u.password &&
        (/^imgservice\d*\.suning\.cn$/.test(u.hostname) ||
          /(^|\.)(jd\.com|taobao\.com|tmall\.com|smzdm\.com|guangdiu\.com|vip\.com|yangkeduo\.com|pinduoduo\.com|suning\.com|jd\.hk|tb\.cn|alicdn\.com|zdmimg\.com|360buyimg\.com|mi\.com|mi-img\.com|mifile\.cn|vmall\.com|vmallres\.com|dangdang\.com|ddimg\.cn)$/.test(
            u.hostname,
          ))
      )
    } catch {
      return false
    }
  })
const source = z.enum(sources)
function hasMatchingProduct(item: Offer) {
  if (!isOfficialStore(item.source)) return true
  const product = productLink(item.url)
  if (!product || product.platform !== item.source || item.platform !== item.source) return false
  return item.id === officialOfferId(product)
}
const page = z.object({
  first: z.number().int().nullable(),
  last: z.number().int().nullable(),
  events: z
    .array(
      z.object({
        seq: z.number().int().positive(),
        created: z.number().int().positive(),
        source,
        items: z
          .array(
            z.object({
              id: z.string().regex(offerIdPattern),
              source,
              title: z.string().max(160),
              platform: z.string().max(20),
              category: z.enum(categories),
              price: z.number().int().min(1).max(999999999),
              offer: z.string().max(200),
              url: link,
              buy: link.nullable(),
              image: link.nullable(),
            }),
          )
          .max(500),
      }),
    )
    .max(10),
})
export function synchronizer(store: Store, request = fetch) {
  const prefixes = sources.map((source) => sourcePrefixes[source]).join('')
  let flight: Promise<{ count: number; gap: boolean }> | undefined
  async function read() {
    let count = 0,
      gap = false
    let supported = prefixes
    for (let pages = 0; pages < 300; pages++) {
      const cursor = store.sync().cursor
      const query = new URLSearchParams({ after: String(cursor), sources: supported })
      const options = {
        signal: AbortSignal.timeout(10000),
        redirect: 'error' as const,
      }
      let res = await request('http://127.0.0.1:17392/catalog?' + query, options)
      if (res.status === 404 && supported === prefixes) {
        await res.body?.cancel()
        supported = prefixes.replace(sourcePrefixes.苏宁易购, '')
        query.set('sources', supported)
        res = await request('http://127.0.0.1:17392/catalog?' + query, options)
      }
      if (!res.ok) throw Error('同步连接不可用')
      const data = page.parse(await res.json())
      if (data.last !== null && data.last < cursor) throw Error('远端记录发生变化，请检查版本')
      if (cursor && data.first && data.first > cursor + 1) gap = true
      for (const batch of data.events) {
        if (
          batch.seq <= store.sync().cursor ||
          batch.created > Date.now() + 300000 ||
          batch.items.some(
            (x) =>
              x.source !== batch.source || x.id[0] !== sourcePrefixes[batch.source] || !hasMatchingProduct(x),
          )
        )
          throw Error('拒绝无效采集批次')
        store.record(batch.source, batch.items, batch.created, null, batch.seq)
        count += batch.items.length
      }
      if (!data.events.length || store.sync().cursor === data.last) break
    }
    if (gap) store.notify('云端历史有缺口', '离线时间超出云端留存范围，已同步可用记录。')
    return { count, gap }
  }
  return () =>
    (flight ??= read().finally(() => {
      flight = undefined
    }))
}
