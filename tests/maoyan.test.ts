import { expect, it } from 'vitest'
import { articleId, reviews } from '../server/article.ts'
import { maoyanOffers, pullMaoyan, recheckMaoyan } from '../server/maoyan.ts'
import { openStore } from '../server/store.ts'
import { synchronizer } from '../server/sync.ts'

const sample = {
  performanceId: 509495,
  ticketStatus: 3,
  cityId: 1,
  cityName: '上海',
  name: '南京东路脱口秀',
  showTimeRange: '2026.12.15 - 2027.01.03',
  shopName: '食光剧场',
  posterUrl: 'https://p0.meituan.net/myvideodistribute/example.jpg',
  sellPriceDisplay: {
    minPrice: '9.9',
    maxPrice: '372',
    isUndetermined: false,
    currencySymbol: '￥',
    suffixText: '起',
    priceDisplayText: '￥9.9起',
  },
}
const data = (...rows: unknown[]) => ({ code: 200, success: true, data: rows })
const response = (...rows: unknown[]) => Response.json(data(...rows))
const lower = {
  ...sample,
  sellPriceDisplay: { ...sample.sellPriceDisplay, minPrice: '8.8', priceDisplayText: '￥8.8起' },
}
const id = 'y509495'
const url = 'https://show.maoyan.com/qqw/detail?id=509495'

it('只收录上海在售项目展示的人民币价格，保留起价、演出日期和场馆', async () => {
  const result = await pullMaoyan(async (input, options) => {
    const url = new URL(input.toString())
    expect(url.origin).toBe('https://show.maoyan.com')
    expect(url.searchParams.get('cityId')).toBe('1')
    expect(options?.credentials).toBe('omit')
    expect(options?.redirect).toBe('error')
    return response(sample, { ...sample, performanceId: 1, ticketStatus: 2 })
  })
  expect(result).toEqual([
    {
      id,
      url,
      platform: '猫眼',
      source: '猫眼',
      image: sample.posterUrl,
      title: sample.name,
      category: '演出娱乐',
      price: 990,
      buy: null,
      offer: '演出公开起价 ￥9.9起 · 上海 · 2026.12.15 - 2027.01.03 · 食光剧场',
    },
  ])
  expect(articleId(url + '&fromTag=share')).toBe(id)
  expect(articleId(url + '&id=219091')).toBeNull()
  expect(articleId(url.replace('maoyan.com', 'maoyan.com.example.org'))).toBeNull()
  expect(maoyanOffers(data(sample, lower))).toEqual([])
  expect(
    maoyanOffers(
      data(
        { ...sample, ticketStatus: 5 },
        { ...sample, cityId: 2 },
        { ...sample, sellPriceDisplay: { ...sample.sellPriceDisplay, priceDisplayText: '￥9.9' } },
        { ...sample, sellPriceDisplay: { ...sample.sellPriceDisplay, currencySymbol: '$' } },
      ),
    ),
  ).toEqual([])
  await expect(pullMaoyan(async () => new Response(null, { status: 403 }))).rejects.toThrow('HTTP 403')
})

it('只回查同一个演出，来源移除后保留原报价和历史', async () => {
  const [item] = maoyanOffers(data(sample))
  const store = openStore(':memory:')
  const review = reviews(store, (previous) => recheckMaoyan(previous, async () => response(lower)))
  try {
    store.record(item.source, [item], Date.now() - 600000)
    store.save(id, null, url)
    await expect(review.check(id)).resolves.toBe(true)
    expect(store.history(id).map((point) => point.price)).toEqual([990, 880])
    expect(store.state().tracking[0].note).toBe('已回查演出公开报价')
    await expect(
      recheckMaoyan(item, async () => response({ ...sample, performanceId: 520971 })),
    ).rejects.toThrow('保留上次记录')
  } finally {
    await review.stop()
    store.close()
  }
})

it('兼容仅支持原有来源的采集器，升级时校验票价与官方演出编号一致', async () => {
  const [item] = maoyanOffers(data(sample))
  const store = openStore(':memory:')
  const requests: string[] = []
  let state = 'old'
  const sync = synchronizer(store, async (input) => {
    const sources = new URL(input.toString()).searchParams.get('sources')!
    requests.push(sources)
    if (state === 'old' && sources.includes('y')) return new Response(null, { status: 404 })
    if (state === 'old') return Response.json({ first: 1, last: 1, events: [] })
    return Response.json({
      first: 1,
      last: 2,
      events: [
        {
          seq: 2,
          created: Date.now(),
          source: item.source,
          items: [{ ...item, url: state === 'invalid' ? url.replace('509495', '520971') : url }],
        },
      ],
    })
  })
  try {
    expect((await sync()).count).toBe(0)
    expect(requests).toEqual(['zgmhdsya', 'zgmhdsy', 'zgmhds'])
    state = 'invalid'
    await expect(sync()).rejects.toThrow('拒绝无效采集批次')
    state = 'ready'
    expect((await sync()).count).toBe(1)
    expect(store.get(id).price).toBe(990)
  } finally {
    store.close()
  }
})
