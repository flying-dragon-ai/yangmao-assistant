import { describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/api'
import { articleId, reviews } from '../server/article'
import { readXhsOffer, xhsPublicOffer } from '../server/xiaohongshu'
import { openStore } from '../server/store'
import { sameProduct } from '../src/check'
import { xhsListing, xhsProductUrl } from '../src/xiaohongshu-link'

const sku = '64cb5fc5f7e7660001fd8ff8'
const otherSku = '64cb5fc5f7e7660001fd8ff9'
const shop = '647b0a4f59544100014ee918'
const id = 'r' + sku
const url = xhsProductUrl(sku)
const share = url + '?xhsshare=example'
const data = {
  skuInfo: { type: 'normal' },
  descriptionH5: { skuId: sku, name: '围巾 · 红边大菱形' },
  sellerH5: { id: shop, name: '小皙家的店' },
  selectedH5: { text: '红边大菱形(现货现发)', skuId: sku },
  priceH5: { highlightPrice: 22, priceIntegerPart: '22', dealPrice: { price: 20, priceText: '券后价' } },
  profitBarV1: { profitType: 'COUPON', tags: ['商家券｜满10减2'] },
  bottomBarMainH5: {
    skuId: sku,
    seller: { sellerId: shop },
    price: 2200,
    isSingleVariant: false,
    buttons: [{ type: 'couponBuy', actionType: 'instantBuy' }],
    dealPrice: { price: 20, priceText: '券后' },
  },
  carouselH5: { images: [{ url: '//mall-i2.xhscdn.com/material_space/example.png' }] },
}
const body = (value: unknown = data) => ({ success: true, error_code: 0, data: { template_data: [value] } })

describe('Xiaohongshu exact SKU observations', () => {
  it('uses official item links and ignores marketing parameters when checking identity', () => {
    expect(xhsListing('分享 ' + share + '。')).toEqual({ sku, url: share })
    expect(articleId('分享 ' + share + '。')).toBe(id)
    expect(sameProduct(url, share)).toBe(true)
    expect(sameProduct(url, xhsProductUrl(otherSku))).toBe(false)
    expect(xhsListing(url.replace('/goods-detail/', '/explore/'))).toBeNull()
    expect(xhsListing(url.replace('www.xiaohongshu.com', 'www.xiaohongshu.com.example.org'))).toBeNull()
    expect(xhsListing(share + ' https://example.org')).toBeNull()
  })

  it('keeps the SKU shelf price as the observation and coupon terms as reference', () => {
    const offer = xhsPublicOffer(body(), sku)
    expect(offer).toMatchObject({ id, url, source: '小红书', category: '服饰运动', price: 2200 })
    expect(offer.offer).toContain('商城标价 ¥22 · 券后参考 ¥20 · 商家券｜满10减2')
    expect(offer.offer).toContain('规格 红边大菱形')
    expect(offer.image).toBe('https://mall-i2.xhscdn.com/material_space/example.png')
    const noCoupon = xhsPublicOffer(body({ ...data, profitBarV1: null }), sku)
    expect(noCoupon.price).toBe(2200)
    expect(noCoupon.offer).not.toContain('券后参考')
    expect(
      xhsPublicOffer(
        body({
          ...data,
          variantsParams: { list: [{ name: 'ISBN编号', value: '9787513364751' }] },
        }),
        sku,
      ).category,
    ).toBe('图书')
  })

  it('rejects mismatched SKUs, conflicting displayed prices, hidden and old resale data', () => {
    expect(() => xhsPublicOffer(body(), otherSku)).toThrow('不一致')
    expect(() =>
      xhsPublicOffer(body({ ...data, selectedH5: { skuId: otherSku, text: '白色' } }), sku),
    ).toThrow('不一致')
    expect(() =>
      xhsPublicOffer(body({ ...data, priceH5: { ...data.priceH5, isConfidential: true } }), sku),
    ).toThrow('公开标价')
    expect(() =>
      xhsPublicOffer(body({ ...data, priceH5: { ...data.priceH5, highlightPrice: 20 } }), sku),
    ).toThrow('公开标价')
    const removed = {
      ...data,
      bottomBarMainH5: {
        ...data.bottomBarMainH5,
        buttons: [{ type: 'unBuyableGoShop', actionType: 'goToShop' }],
      },
    }
    expect(() => xhsPublicOffer(body(removed), sku)).toThrow('无普通在售报价')
    expect(() => xhsPublicOffer({ success: false, error_code: 602, data: {} }, sku)).toThrow('商品已不存在')
  })

  it('uses the ordinary HTTPS request without login state or source redirect', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(body()))
    expect((await readXhsOffer(id, request)).price).toBe(2200)
    const [requestUrl, options] = request.mock.calls[0]
    expect(String(requestUrl)).toBe(
      'https://mall.xiaohongshu.com/api/store/jpd/edith/detail/h5/toc?version=0.0.5&item_id=' + sku,
    )
    expect(options).toMatchObject({ credentials: 'omit', redirect: 'manual', headers: { Referer: url } })
    await expect(readXhsOffer(id, async () => Response.redirect('https://example.org/'))).rejects.toThrow(
      '无法读取',
    )
  })

  it('imports an official SKU on the local API and retains the user-supplied purchase link', async () => {
    const request = vi.fn<typeof fetch>(async () => Response.json(body()))
    const { app, store } = createApp(':memory:', { xhsRequest: request, fetcher: async () => [] })
    const headers = { 'X-Yangmao': 'local' }
    try {
      const result = await app.inject({
        method: 'POST',
        url: '/api/articles/import',
        headers,
        payload: { url: '商品 ' + share },
      })
      expect(result.json()).toEqual({ id })
      expect(store.get(id)).toMatchObject({ url: share, price: 2200 })
      const different = await app.inject({
        method: 'PUT',
        url: '/api/tracking',
        headers,
        payload: { id, target: null, product: xhsProductUrl(otherSku) },
      })
      expect(different.statusCode).toBe(400)
      const watch = await app.inject({
        method: 'PUT',
        url: '/api/tracking',
        headers,
        payload: { id, target: null, product: null },
      })
      expect(watch.statusCode).toBe(200)
      expect(store.state().tracking[0]?.product).toBe(share)
    } finally {
      await app.close()
    }
  })

  it('records a verified public drop and preserves history after a changed or withdrawn SKU', async () => {
    const store = openStore(':memory:')
    const initial = xhsPublicOffer(body(), sku)
    const now = Date.now() - 5 * 60_000
    store.record(initial.source, [initial], now, null, undefined, true)
    store.save(id, null, url)
    store.configure({ ...store.readConfig(), priceHints: true })
    let payload: unknown = body({
      ...data,
      priceH5: { ...data.priceH5, highlightPrice: 21.5, priceIntegerPart: '21', priceDecimalPart: '.50' },
      bottomBarMainH5: { ...data.bottomBarMainH5, price: 2150 },
    })
    const runner = reviews(store, async (item) => ({ ...item, ...xhsPublicOffer(payload, sku) }))
    try {
      expect(await runner.check(id)).toBe(true)
      expect(store.history(id).map((point) => point.price)).toEqual([2200, 2150])
      expect(store.state().notices[0].title).toBe('来源报价下降 · 待核价')
      store.reviewed(id, now, '再次回查')
      payload = { success: false, error_code: 602 }
      expect(await runner.check(id)).toBe(false)
      expect(store.history(id).map((point) => point.price)).toEqual([2200, 2150])
      expect(store.state().tracking[0].note).toContain('保留上次报价')
    } finally {
      await runner.stop()
      store.close()
    }
  })
})
