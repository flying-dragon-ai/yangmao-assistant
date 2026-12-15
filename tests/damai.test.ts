import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/api'
import { articleId, reviews } from '../server/article'
import { damaiOffers, parseDamaiDetail, pullDamai, readDamaiDetail } from '../server/damai'
import { openStore } from '../server/store'
import { sameProduct } from '../src/check'

const id = 'a1106125774331'
const number = 1106125774331
const url = 'https://m.damai.cn/shows/item.html?itemId=' + number
const desktop = 'https://detail.damai.cn/item.htm?id=' + number
const now = Date.parse('2026-12-15T12:00+08:00')
const catalog = {
  id: number,
  name: '音乐剧《边城》',
  venueCity: '北京',
  venueName: '天桥艺术中心-大剧场',
  showTime: '2099.01.29-01.31',
  formattedPriceStr: '180-680',
}
const rules = [{ tag: '优惠', content: '指定场次480元、580元、680元票价满4件打8.30折' }]
function detail(priceRange = '¥180 - ¥680', itemId = number) {
  return (
    '<div id="staticDataDefault">' +
    JSON.stringify({
      itemBase: {
        itemId,
        itemType: 1,
        itemName: '【北京】音乐剧《边城》',
        showTime: catalog.showTime,
        nationalStandardCityId: 110100,
        cityName: '北京市',
      },
      venue: { venueName: catalog.venueName },
    }) +
    '</div><div id="dataDefault">' +
    JSON.stringify({ priceRange, buyBtnText: '请到大麦App购买', promotions: rules }) +
    '</div>'
  )
}
const html = (text: string) => new Response(text, { headers: { 'content-type': 'text/html;charset=utf-8' } })

describe('Damai public theatre and ticket prices', () => {
  it('accepts exact official desktop and mobile listing IDs', () => {
    expect(articleId(desktop + '&spm=test')).toBe(id)
    expect(articleId(url)).toBe(id)
    expect(articleId(url + '&itemId=999999')).toBeNull()
    expect(articleId(url.replace('m.damai.cn', 'm.damai.cn.example.org'))).toBeNull()
    expect(sameProduct(desktop, url)).toBe(true)
    expect(sameProduct(url, url.replace(String(number), '999999'))).toBe(false)
  })

  it('ignores expired dates, wrong-city entries, merchandise and inconsistent ticket ranges', () => {
    const items = [
      catalog,
      { ...catalog, showTime: '2025.12.31', id: number + 1 },
      { ...catalog, venueCity: '广州', id: number + 2 },
      { ...catalog, venueName: '实物周边不涉及', id: number + 3 },
      { ...catalog, formattedPriceStr: '680-180', id: number + 4 },
      { ...catalog, showTime: '2099.02.30', id: number + 5 },
    ]
    expect(damaiOffers({ data: items }, '北京', now)).toEqual([
      expect.objectContaining({
        id,
        url,
        price: 18000,
        offer: expect.stringContaining('区间 ¥180–¥680'),
      }),
    ])
    const lastDay = { ...catalog, showTime: '2026.12.12-12.15' }
    expect(damaiOffers({ data: [lastDay] }, '北京', Date.parse('2026-12-15T23:59+08:00'))).toHaveLength(1)
    expect(damaiOffers({ data: [lastDay] }, '北京', Date.parse('2026-12-16T00:00+08:00'))).toHaveLength(0)
  })

  it('rejects executable responses and conflicting duplicates while keeping other available catalogues', async () => {
    const request = vi.fn<typeof fetch>(async (input) => {
      const query = new URL(String(input)).searchParams
      const city = query.get('destCity')
      const cat = query.get('cat')
      if (cat === '6') return new Response('no', { status: 503 })
      const rows =
        city === '北京'
          ? [{ ...catalog, formattedPriceStr: cat === '3' ? '190-680' : '180-680' }]
          : [{ ...catalog, venueCity: '上海', id: number + 6 }]
      const payload = 'yangmao(' + JSON.stringify({ data: rows }) + ');'
      return new Response(cat === '100' ? payload + 'alert(1)' : payload, {
        headers: { 'content-type': 'text/javascript' },
      })
    })
    expect(await pullDamai(request)).toEqual([
      expect.objectContaining({ id: 'a' + (number + 6), price: 18000 }),
    ])
    expect(request).toHaveBeenCalledTimes(8)
  })

  it('checks exact detail identity and retains the original wording of conditional discounts separately', () => {
    expect(parseDamaiDetail(detail(), String(number), now)).toEqual({
      offer: expect.objectContaining({ id, url, price: 18000 }),
      rules: [{ title: '优惠', content: rules[0].content }],
    })
    expect(() => parseDamaiDetail(detail('¥180', number + 1), String(number), now)).toThrow('不匹配')
    expect(() => parseDamaiDetail(detail('HK$180'), String(number), now)).toThrow('人民币')
  })

  it('imports details through the local API, reads rules and rejects a target set on public prices', async () => {
    const { app } = createApp(':memory:', {
      fetcher: async () => [],
      damaiRequest: vi.fn<typeof fetch>(async () => html(detail())),
    })
    const headers = { 'x-yangmao': 'local' }
    try {
      const imported = await app.inject({
        method: 'POST',
        url: '/api/articles/import',
        headers,
        payload: { url },
      })
      expect(imported.json()).toEqual({ id })
      const result = await app.inject({ method: 'POST', url: '/api/damai/' + id + '/rules', headers })
      expect(result.json().rules).toEqual([{ title: '优惠', content: rules[0].content }])
      const target = await app.inject({
        method: 'PUT',
        url: '/api/tracking',
        headers,
        payload: { id, target: 18000, product: url },
      })
      expect(target.statusCode).toBe(400)
    } finally {
      await app.close()
    }
  })

  it('writes a new observation on a price change for the same event', async () => {
    const store = openStore(':memory:')
    const [offer] = damaiOffers({ data: [catalog] }, '北京', now)
    store.record(offer.source, [offer], now)
    store.save(id, null, url)
    const runner = reviews(store, async (item) => ({
      ...item,
      ...(await readDamaiDetail(item.id, async () => html(detail('¥150 - ¥680')))).offer,
    }))
    try {
      await expect(runner.check(id)).resolves.toBe(true)
      expect(store.history(id).map((point) => point.price)).toEqual([18000, 15000])
    } finally {
      await runner.stop()
      store.close()
    }
  })

  it('keeps both cities discoverable when a large source fills the same batch', () => {
    const store = openStore(':memory:')
    const [beijing] = damaiOffers({ data: [catalog] }, '北京', now)
    const [shanghai] = damaiOffers(
      {
        data: [{ ...catalog, id: number + 6, venueCity: '上海' }],
      },
      '上海',
      now,
    )
    const otherOffers = Array.from({ length: 315 }, (_, n) => ({
      ...shanghai,
      id: 'm' + (10000 + n),
      source: '小米商城' as const,
      platform: '小米商城',
    }))
    try {
      store.record('小米商城', otherOffers, now)
      store.record('大麦', [shanghai, beijing], now)
      const items = store.state().items
      expect(items).toHaveLength(300)
      expect(items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: shanghai.id }),
          expect.objectContaining({ id: beijing.id }),
        ]),
      )
    } finally {
      store.close()
    }
  })
})
