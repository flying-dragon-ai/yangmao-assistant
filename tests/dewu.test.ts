import { expect, it, vi } from 'vitest'
import { createApp } from '../server/api.ts'
import { dewuPage, inspectDewu } from '../server/dewu.ts'
import { destination } from '../server/resolve.ts'
import { sameProduct } from '../src/check.ts'
import { dewuShare } from '../src/dewu-link.ts'

const short = 'https://dw4.co/t/A/HmkJzPmhZ'
const router =
  'https://fast.dewu.com/router/product/ProductDetail?spuId=5683483&skuId=628797897&propertyValueId=12345'
const product = router.replace('/router/product/ProductDetail?', '/page/productDetail?')
const html = `<span><div class="_priceCon_hash"><div class="_priceIcon_hash">¥</div><div class="_priceNumber_hash"></div></div>
  <div class="_title_hash">示例包</div></span><div class="_item_hash"><span class="_itemTitle_hash">主货号</span><span class="_itemValue_hash">EXAMPLE</span></div>
  <div class="_item_hash"><span class="_itemTitle_hash">发售价格</span><span class="_itemValue_hash">¥24500</span></div>
  <img src="https://webimg.dewucdn.com/pro-img/sample.jpg">`

it('从得物分享短链读取商品资料，只请求正式商品地址并去除分享跟踪参数', async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response('', {
        status: 302,
        headers: { Location: router + '&fromUserId=example&__sid__=abc123' },
      }),
    )
    .mockResolvedValueOnce(new Response(html, { headers: { 'Content-Type': 'text/html' } }))
  const info = await inspectDewu('〖得物〗包款 ' + short + '，点开查看', request)
  expect(info).toMatchObject({
    title: '示例包',
    model: 'EXAMPLE',
    retail: 2450000,
    id: '5683483',
    sku: '628797897',
    option: '12345',
    url: product,
  })
  expect(info).not.toHaveProperty('price')
  expect(
    request.mock.calls.map(([u, options]) => [u.toString(), options?.redirect, options?.credentials]),
  ).toEqual([
    [short, 'manual', 'omit'],
    [product, 'error', 'omit'],
  ])
  expect(dewuPage(html.replace('发售价格', '建议关注')).retail).toBeNull()
  expect(sameProduct(router, product)).toBe(true)
  expect(sameProduct(router, router.replace('628797897', '628797898'))).toBe(false)
  expect(sameProduct(router, router.split('&propertyValueId')[0])).toBe(false)
  expect(destination(router, '得物')).toBe(product)
})

it('外部重定向、社区动态和重复规格不进入商品读取', async () => {
  for (const href of [
    'http://127.0.0.1:3787',
    'https://m.dewu.com/rn-activity/community-share?spuId=5683483',
    router + '&skuId=88888',
  ]) {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { Location: href } }))
    await expect(inspectDewu(short, request)).rejects.toThrow('未指向单件得物商品')
    expect(request).toHaveBeenCalledTimes(1)
  }
  expect(dewuShare('https://wrong.example/?url=' + short)).toBeNull()
  expect(dewuShare(short + ' ' + router)).toBeNull()
})

it('预览接口只返回公开商品资料，目录和价格历史保持独立', async () => {
  const { app, store } = createApp(':memory:', {
    dev: true,
    dewuRequest: async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }),
  })
  try {
    const request = { method: 'POST' as const, url: '/api/dewu/preview', payload: { url: product } }
    expect((await app.inject(request)).statusCode).toBe(403)
    const result = await app.inject({ ...request, headers: { 'x-yangmao': 'local' } })
    expect(result.statusCode).toBe(200)
    expect(result.json()).toMatchObject({ title: '示例包', retail: 2450000, url: product })
    expect(store.state().items).toEqual([])
    expect(store.state().tracking).toEqual([])
  } finally {
    await app.close()
  }
})
