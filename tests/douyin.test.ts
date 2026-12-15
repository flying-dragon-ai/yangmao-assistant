import { expect, it, vi } from 'vitest'
import { createApp } from '../server/api.ts'
import { douyinRequest, parseDouyinQuote } from '../server/douyin-open.ts'
import { destination } from '../server/resolve.ts'
import { douyinLink } from '../src/douyin-link.ts'
import { sameProduct } from '../src/check.ts'

const id = '3844860747389731062'
const url = 'https://haohuo.jinritemai.com/ecommerce/trade/detail/index.html?id=' + id
const old = 'https://haohuo.jinritemai.com/views/product/item2?id=' + id
const item = {
  base_info: { product_id: id, title: '测试保温杯', price: 2599, in_stock: true },
  coupon_info: { success: true, coupon_price: 1999 },
}
const body = (...products: unknown[]) => JSON.stringify({ code: 10000, data: { products } })

it('只认可官方商品地址，长编号保持原样并去除推广参数', () => {
  expect(douyinLink('分享商品 ' + url + '&pick_source=sample，打开查看')).toEqual({ id, url })
  expect(douyinLink(url + '&id=98765432')).toBeNull()
  expect(douyinLink(url.replace('haohuo.jinritemai.com', 'haohuo.jinritemai.com.invalid'))).toBeNull()
  expect(douyinLink('https://v.douyin.com/share-code/')).toBeNull()
  expect(destination(url + '&session=abc', '抖音商城')).toBe(url)
  expect(sameProduct(url, old)).toBe(true)
})

it('签名使用原样发送的业务 JSON，忽略未授权的券价和不匹配商品编号', () => {
  const req = douyinRequest(
    { key: 'fixture-app', secret: 'fixture-secret', token: 'fixture-token' },
    id,
    new Date('2026-12-15T05:30:18Z'),
  )
  expect(req.body).toBe('{"fields":"base_info,coupon_info","product_ids":[' + id + ']}')
  expect(req.url.pathname).toBe('/buyin/kolProductsDetail')
  expect(req.url.searchParams.get('timestamp')).toBe('2026-12-15 13:30:18')
  expect(req.url.searchParams.get('sign')).toBe(
    '822200beeea43828bbcb8134fe3559c1b5f6c0449d89aebf6fc59c550f20d450',
  )
  const expected = { title: '测试保温杯', price: 2599, coupon: 1999, available: true }
  expect(parseDouyinQuote(body(item).replace('"' + id + '"', id), id)).toEqual(expected)
  expect(
    parseDouyinQuote(body({ ...item, coupon_info: { ...item.coupon_info, success: false } }), id)?.coupon,
  ).toBeNull()
  expect(
    parseDouyinQuote(body({ ...item, coupon_info: { success: true, coupon_price: 'protected' } }), id)
      ?.coupon,
  ).toBeNull()
  expect(
    parseDouyinQuote(
      body({ ...item, base_info: { ...item.base_info, product_id: '3844860747389731063' } }),
      id,
    ),
  ).toBeNull()
  expect(parseDouyinQuote(body(item, item), id)).toBeNull()
  expect(() => parseDouyinQuote('{"code":40003}', id)).toThrow('拒绝查询')
})

it('没配授权时仅返回商品定位，授权报价与本机历史独立', async () => {
  const key = 'YANGMAO_DOUYIN_APP_KEY'
  const secret = 'YANGMAO_DOUYIN_APP_SECRET'
  const token = 'YANGMAO_DOUYIN_ACCESS_TOKEN'
  vi.stubEnv(key, '')
  vi.stubEnv(secret, '')
  vi.stubEnv(token, '')
  const gateway = vi.fn<typeof fetch>().mockResolvedValue(new Response(body(item)))
  const request = {
    method: 'POST' as const,
    url: '/api/douyin/preview',
    headers: { 'x-yangmao': 'local' },
    payload: { url },
  }
  const unconfigured = createApp(':memory:', { dev: true, douyinRequest: gateway })
  try {
    const res = await unconfigured.app.inject(request)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'unconfigured', id, url, quote: null })
    expect(gateway).not.toHaveBeenCalled()
  } finally {
    await unconfigured.app.close()
  }
  vi.stubEnv(key, 'fixture-app')
  vi.stubEnv(secret, 'fixture-secret')
  vi.stubEnv(token, 'fixture-token')
  const configured = createApp(':memory:', { dev: true, douyinRequest: gateway })
  try {
    const res = await configured.app.inject(request)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ status: 'quoted', quote: { coupon: 1999 } })
    expect(gateway).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({ redirect: 'error', credentials: 'omit' }),
    )
    expect(res.body).not.toContain('fixture-token')
    expect(configured.store.state().items).toHaveLength(0)
  } finally {
    await configured.app.close()
    vi.unstubAllEnvs()
  }
})
