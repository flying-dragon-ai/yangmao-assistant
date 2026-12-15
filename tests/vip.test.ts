import { expect, it, vi } from 'vitest'
import { createApp } from '../server/api.ts'
import { destination, locate } from '../server/resolve.ts'
import { parseVipQuote, vipRequest } from '../server/vip-union.ts'
import { sameProduct } from '../src/check.ts'

const ids = { brand: '1713323238', goods: '6921754165172908166' }
const url = `https://detail.vip.com/detail-${ids.brand}-${ids.goods}.html`
const short = 'https://guangdiu.com/go.php?id=31128950'
const reference = {
  goodsId: ids.goods,
  brandId: ids.brand,
  goodsName: '示例新百伦休闲鞋',
  vipPrice: '659.90',
}
const callback = (...success: unknown[]) => JSON.stringify({ returnCode: '0', result: { success } })
const redirected = (desturl: string) =>
  'https://t.vip.com/redirect.php?url=' +
  encodeURIComponent(Buffer.from(JSON.stringify({ desturl })).toString('base64'))

it('从真实结构的逛丢中转恢复唯品会原商品编号，只读取认证过的来源入口', async () => {
  const fetcher = vi.fn(
    async () => new Response(`<script>var target='${redirected(url)}';window.location.href=target;</script>`),
  )
  expect(await locate({ buy: short, platform: '唯品会' }, fetcher)).toBe(url)
  expect(fetcher).toHaveBeenCalledExactlyOnceWith(
    short,
    expect.objectContaining({ redirect: 'manual', credentials: 'omit' }),
  )
  expect(
    await locate(
      { buy: redirected(url.replace('detail.vip.com', '127.0.0.1')), platform: '唯品会' },
      fetcher,
    ),
  ).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(1)
  expect(await locate({ buy: redirected(url) + '&url=x', platform: '唯品会' }, fetcher)).toBeNull()
  expect(await locate({ buy: redirected(url), platform: '京东' }, fetcher)).toBeNull()
  const mobile = url.replace('detail.vip.com/detail-', 'm.vip.com/product-')
  expect(sameProduct(url, mobile + '?source=share')).toBe(true)
  expect(sameProduct(url, mobile.replace(ids.brand, '1713323239'))).toBe(false)
  expect(destination(mobile + '?source=share', '唯品会')).toBe(mobile)
})

it('签名使用原样发送的 JSON 字符串并保留商品 ID 的所有位数', () => {
  const { url: endpoint, body } = vipRequest(
    { key: 'fixture-app', secret: 'fixture-secret' },
    ids.goods,
    1797320000000,
    'test-request',
  )
  expect(endpoint.searchParams.get('sign')).toBe('FDB488CC4CB674236E7B5932DD0A814A')
  expect(endpoint.searchParams.get('method')).toBe('getByGoodsIds')
  expect(JSON.parse(body)).toEqual({ goodsIdList: [ids.goods], requestId: 'test-request' })
  const expected = { title: reference.goodsName, price: 65990 }
  expect(parseVipQuote(callback(reference), ids)).toEqual(expected)
  expect(parseVipQuote(callback(reference).replace('"' + ids.goods + '"', ids.goods), ids)).toEqual(expected)
  expect(parseVipQuote(callback({ ...reference, goodsId: '6921754165172908167' }), ids)).toBeNull()
  expect(parseVipQuote(callback({ ...reference, brandId: '1713323239' }), ids)).toBeNull()
  expect(parseVipQuote(callback(reference, { ...reference, vipPrice: '3.5' }), ids)).toBeNull()
  expect(() => parseVipQuote('{"returnCode":"vipapis.miss-parameter"}', ids)).toThrow('唯品会联盟拒绝查询')
})

it('联盟报价只用于已关注的唯品会商品，单独返回且不会覆盖历史或出现应用凭证', async () => {
  vi.stubEnv('YANGMAO_VIP_APP_KEY', 'fixture-app')
  vi.stubEnv('YANGMAO_VIP_APP_SECRET', 'fixture-secret')
  const request = vi.fn(async () => new Response(callback(reference)))
  const { app, store } = createApp(':memory:', { dev: true, vipRequest: request, fetcher: async () => [] })
  const id = 'g31128950'
  const headers = { 'x-yangmao': 'local' }
  try {
    store.record(
      '逛丢',
      [
        {
          id,
          title: '休闲鞋',
          source: '逛丢',
          platform: '唯品会',
          category: '服饰运动',
          price: 66870,
          offer: '来源报价',
          url: 'https://guangdiu.com/detail.php?id=31128950',
          buy: short,
          image: null,
        },
      ],
      Date.now(),
    )
    const lookup = () => app.inject({ method: 'POST', url: '/api/vip-union/' + id, headers })
    expect((await lookup()).statusCode).toBe(400)
    const tracking = await app.inject({
      method: 'PUT',
      url: '/api/tracking',
      headers,
      payload: { id, target: null, product: url },
    })
    expect(tracking.statusCode).toBe(200)
    const result = await lookup()
    expect(result.statusCode).toBe(200)
    expect(result.json().product.price).toBe(65990)
    expect(request).toHaveBeenCalledTimes(1)
    const feed = await app.inject({ method: 'GET', url: '/api/feed' })
    expect(feed.json().channels.vip).toBe(true)
    expect(feed.body + result.body).not.toMatch(/fixture-app|fixture-secret/)
    expect(store.history(id).map((point) => point.price)).toEqual([66870])
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})
