import { expect, it } from 'vitest'
import { articleId, reviews } from '../server/article.ts'
import { openStore } from '../server/store.ts'
import { synchronizer } from '../server/sync.ts'
import { pullSuning, recheckSuning, suningCards, suningPrices } from '../server/suning.ts'

const id = 's0000000000-12415673222'
const url = 'https://product.suning.com/0000000000/12415673222.html'
const image = 'https://imgservice4.suning.cn/uimg1/b2c/image/example.jpg_200w_200h_4e'
const html = `<a href="${url}?srcpoint=home">
  <img class="pro-pic" lazy-src="${image}"><p class="name">美的微波炉 25 L</p>
  <p class="price-box"><span class="price"><i>¥</i><em></em></span></p>
</a><a href="https://example.com/0000000000/12415673222.html"><p class="name">外站</p>
<p class="price-box"><span class="price"><em>1</em></span></p></a>`
const observed = {
  cmmdtyCode: '000000012415673222',
  bizCode: '0000000000',
  supplierCode: '0010361250',
  price: '621.00',
  snPrice: '699.00',
}
const callback = (...rows: unknown[]) => 'pricecallback(' + JSON.stringify(rows) + ');'
const response = (body: string, type = 'text/plain') =>
  new Response(body, { headers: { 'content-type': type } })

it('只把相同店铺和商品编号的区域报价用于首页卡片', async () => {
  const offers = await pullSuning(async (input, options) => {
    expect(options?.credentials).toBe('omit')
    expect(options?.redirect).toBe('error')
    const address = new URL(input.toString())
    if (address.hostname === 'www.suning.com') return response(html, 'text/html')
    expect(address.hostname).toBe('icps.suning.com')
    expect(address.pathname).toContain('/000000012415673222_021_0210101_0000000000_')
    return response(callback(observed, { ...observed, bizCode: '0010361250', price: '1' }))
  })
  expect(offers).toEqual([
    { id, url, image, title: '美的微波炉 25 L', price: 62100, offer: '上海公开报价 ¥621 · 参考价 ¥699' },
  ])
  expect(articleId(url + '?srcpoint=home')).toBe(id)
  expect(articleId(url.replace('suning.com', 'suning.com.example.com'))).toBeNull()
  expect(suningCards(html.replace(url, url.replace('https:', 'http:')))).toEqual([])
  expect(suningPrices(callback(observed, { ...observed, price: '620.00' })).has(id)).toBe(false)
  expect(suningPrices(callback({ ...observed, price: '0' })).has(id)).toBe(false)
  expect(() => suningPrices(callback(observed) + 'alert(1)')).toThrow()
})

it('已关注商品可以在首页轮换后复查，失败时保留历史和同一购买条件', async () => {
  const item = {
    id,
    url,
    image,
    price: 62100,
    offer: '上海公开报价 ¥621',
    title: '美的微波炉 25 L',
    source: '苏宁易购' as const,
    platform: '苏宁易购',
    category: '数码家电',
    buy: null,
  }
  const store = openStore(':memory:')
  const review = reviews(store, (previous) =>
    recheckSuning(previous, async () => response(callback({ ...observed, price: '590.00' }))),
  )
  try {
    const before = Date.now() - 600000
    store.record(item.source, [item], before)
    store.save(id, null, item.url)
    await review.missing(Date.now() - 1000)
    expect(store.history(id).map((point) => point.price)).toEqual([62100, 59000])
    expect(store.state().tracking[0].note).toBe('已回查上海公开报价')
    await expect(
      recheckSuning(item, async () => response(callback({ ...observed, bizCode: '0010361250' }))),
    ).rejects.toThrow('保留上次报价')
    expect(store.get(id).price).toBe(59000)
  } finally {
    await review.stop()
    store.close()
  }
})

it('仅旧版采集拒绝新来源时重试原有目录，升级后继续同步新来源', async () => {
  const store = openStore(':memory:')
  const time = Date.now()
  let upgraded = false
  const sync = synchronizer(store, async (input) => {
    const params = new URL(input.toString()).searchParams
    const after = Number(params.get('after'))
    const requested = params.get('sources')!
    if (!upgraded && requested.includes('s')) return new Response('{}', { status: 404 })
    if (upgraded) expect(requested).toContain('s')
    const event = upgraded
      ? {
          seq: 2,
          source: '苏宁易购',
          items: [
            {
              id,
              source: '苏宁易购',
              title: '微波炉',
              platform: '苏宁易购',
              category: '数码家电',
              price: 62100,
              offer: '上海公开报价 ¥621',
              url,
              buy: null,
              image,
            },
          ],
        }
      : { seq: 1, source: '逛丢', items: [] }
    return Response.json({
      first: 1,
      last: event.seq,
      events: after < event.seq ? [{ ...event, created: time }] : [],
    })
  })
  try {
    expect((await sync()).count).toBe(0)
    expect(store.sync().cursor).toBe(1)
    upgraded = true
    expect((await sync()).count).toBe(1)
    expect(store.get(id).price).toBe(62100)
    expect((await sync()).count).toBe(0)
  } finally {
    store.close()
  }
})
