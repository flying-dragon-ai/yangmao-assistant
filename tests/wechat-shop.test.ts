import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/api'
import { parseWechatQuote, previewWechatShop, queryWechatShop } from '../server/wechat-shop'
import { wechatShopLink } from '../src/wechat-shop'

const original = 'https://store.weixin.qq.com/shop/a/Abc123Def456?from=test'
const canonical = original.split('?')[0]
const tag = '#微信小店://测试商家/A1bcDEFx21'
const credentials = 'only-for-regression'
const productId = '19876543210123456789'
const skuId = '29876543210123456789'
const html = (value: unknown) =>
  new Response('<script>window.data = ' + JSON.stringify(value) + ';</script>', {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })
const publicData = {
  isWxShop: true,
  resp: { code: 0 },
  productInfo: {
    title: '测试图书',
    copyWxappUrl: tag,
    openlink: 'weixin://dl/business/?st=not-exposed',
    appid: 'internal-mapping',
    promotion: { price: 10 },
  },
}
const shopReply = (overrides = {}) =>
  JSON.stringify({
    errcode: 0,
    product: {
      product_id: productId,
      title: '测试图书',
      status: 5,
      skus: [
        {
          sku_id: skuId,
          status: 5,
          sale_price: 1920,
          stock_num: 0,
          sku_attrs: [{ attr_key: '装帧', attr_value: '平装' }],
        },
        { sku_id: '100000101', status: 11, sale_price: 2200, stock_num: 4 },
        { sku_id: '100000200', status: 0, sale_price: 880, stock_num: 4 },
        { sku_id: '100000200', status: 0, sale_price: 990, stock_num: 4 },
      ],
      ...overrides,
    },
  })
const json = (text: string) => new Response(text, { headers: { 'Content-Type': 'application/json' } })

describe('Wechat Shop public sharing and authorized seller quotes', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('accepts official product H5 links only and preserves the original action URL', () => {
    expect(wechatShopLink('分享商品 ' + original + '。')).toEqual({ url: original, fetchUrl: canonical })
    for (const url of [
      'https://store.weixin.qq.com.evil.example/shop/a/Abc123Def456',
      'https://mall@store.weixin.qq.com/shop/a/Abc123Def456',
      'https://store.weixin.qq.com:8443/shop/a/Abc123Def456',
      'https://weixin.qq.com/sph/Abc123Def456',
      'https://store.weixin.qq.com/shop/other/Abc123Def456',
      original + ' https://example.com/',
    ])
      expect(wechatShopLink(url)).toBeNull()
  })

  it('shows public share data without returning internal mapping fields or a purported price', async () => {
    const transport = vi.fn<typeof fetch>(async () => html(publicData))
    const result = await previewWechatShop(original, transport)
    expect(transport).toHaveBeenCalledExactlyOnceWith(
      canonical,
      expect.objectContaining({
        redirect: 'manual',
        credentials: 'omit',
      }),
    )
    expect(result).toEqual({
      checked: expect.any(Number),
      url: original,
      status: 'ready',
      title: '测试图书',
      shop: '测试商家',
      tag,
    })
    const badTag = await previewWechatShop(original, async () =>
      html({ ...publicData, productInfo: { title: '测试图书', copyWxappUrl: 'javascript:alert(1)' } }),
    )
    expect(badTag).toMatchObject({ status: 'ready', tag: null })
  })

  it('distinguishes removed and invalid links from temporary failure', async () => {
    const outcome = (title: string) => async () =>
      html({
        isWxShop: true,
        resp: { code: 11 },
        error: { title },
        productInfo: { path: '' },
      })
    expect(await previewWechatShop(original, outcome('商品已下架'))).toHaveProperty('status', 'removed')
    expect(await previewWechatShop(original, outcome('商品链接无效'))).toHaveProperty('status', 'invalid')
    expect(await previewWechatShop(original, outcome('访问验证'))).toHaveProperty('status', 'unavailable')
    const transport = vi.fn<typeof fetch>(async () => Response.redirect('https://example.org/'))
    expect(await previewWechatShop(original, transport)).toHaveProperty('status', 'unavailable')
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('verifies exact product and SKU IDs without rounding, and accepts only live SKU prices', async () => {
    const reply = shopReply()
      .replace('"' + productId + '"', productId)
      .replace('"' + skuId + '"', skuId)
    const transport = vi.fn<typeof fetch>(async () => json(reply))
    expect(await queryWechatShop(credentials, productId, transport)).toEqual({
      id: productId,
      title: '测试图书',
      checked: expect.any(Number),
      skus: [{ id: skuId, specs: '装帧 平装', price: 1920, inStock: false }],
    })
    const [url, request] = transport.mock.calls[0]
    expect(String(url)).toBe('https://api.weixin.qq.com/channels/ec/product/get?access_token=' + credentials)
    expect(JSON.parse(String(request?.body))).toEqual({ product_id: productId, data_type: 1 })
    expect(parseWechatQuote(reply, '19876543210123456788', 5)).toBeNull()
    expect(parseWechatQuote(shopReply({ status: 11 }), productId, 5)).toBeNull()
    expect(
      parseWechatQuote(shopReply({ timing_onsale_info: { status: 1, is_hide_price: 1 } }), productId, 5),
    ).toBeNull()
    expect(parseWechatQuote('{"errcode":10020065}', productId, 5)).toBeNull()
    expect(() => parseWechatQuote('{"errcode":41001}', productId, 5)).toThrow('网关拒绝')
  })

  it('guards local routes and keeps marketplace and merchant results out of the price feed', async () => {
    vi.stubEnv('YANGMAO_WECHAT_SHOP_ACCESS_TOKEN', credentials)
    const transport = vi.fn<typeof fetch>(async (value) =>
      String(value) === canonical ? html(publicData) : json(shopReply()),
    )
    const { app, store } = createApp(':memory:', { wechatRequest: transport })
    const headers = { 'x-yangmao': 'local' }
    try {
      const route = { method: 'POST' as const, url: '/api/wechat-shop/preview', payload: { url: original } }
      expect((await app.inject(route)).statusCode).toBe(403)
      expect(
        (await app.inject({ ...route, headers, payload: { url: 'https://example.com/' } })).statusCode,
      ).toBe(400)
      expect(transport).not.toHaveBeenCalled()
      expect((await app.inject({ ...route, headers })).json()).toHaveProperty('status', 'ready')
      const result = await app.inject({
        method: 'POST',
        url: '/api/wechat-shop/quote',
        headers,
        payload: { id: productId },
      })
      expect(result.json().quote.skus).toHaveLength(1)
      expect(result.body).not.toContain(credentials)
      expect(store.state().items).toEqual([])
    } finally {
      await app.close()
    }
  })
})
