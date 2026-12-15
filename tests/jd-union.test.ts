import { expect, it } from 'vitest'
import { jdSku, jdUnion, parsePromotion, queryForm } from '../server/jd-union.ts'

const credentials = { key: 'example-key', secret: 'example-secret' }
const sku = '10211378780594'
const envelope = (data: unknown[]) => ({
  jd_union_open_goods_promotiongoodsinfo_query_response: {
    code: '0',
    queryResult: JSON.stringify({ code: 200, data }),
  },
})
const item = { skuId: sku, goodsName: '示例商品', unitPrice: 19.99 }

it('按京东时区签名并使用公开推广查询，密钥留在进程内', () => {
  const form = queryForm(credentials, sku, new Date('2026-12-15T05:23:02Z'))
  expect(form.get('timestamp')).toBe('2026-12-15 13:23:02')
  expect(form.get('method')).toBe('jd.union.open.goods.promotiongoodsinfo.query')
  expect(form.get('360buy_param_json')).toBe('{"skuIds":"10211378780594"}')
  expect(form.has('access_token')).toBe(false)
  expect(form.toString()).not.toContain(credentials.secret)
  expect(form.get('sign')).toMatch(/^[0-9A-F]{32}$/)
  expect(jdSku('https://item.jd.com/' + sku + '.html')).toBe(sku)
  expect(jdSku('https://item.jd.com.example.org/' + sku + '.html')).toBeNull()
})

it('商品编号必须匹配，无效价格保留为未知', () => {
  expect(parsePromotion(envelope([{ ...item, skuId: '100001' }]), sku)).toBeNull()
  expect(parsePromotion(envelope([item]), sku)).toMatchObject({ sku, price: 1999 })
  expect(parsePromotion(envelope([{ ...item, unitPrice: -1 }]), sku)?.price).toBeNull()
  expect(() => parsePromotion({ errorResponse: { code: '12' } }, sku)).toThrow()
})

it('复用查询缓存，隔离请求失败并暂缓重新调用', async () => {
  let fetched = 0
  const service = jdUnion(credentials, async (url, options) => {
    expect(url).toBe('https://api.jd.com/routerjson')
    expect(options?.redirect).toBe('error')
    fetched++
    return Response.json(envelope([item]))
  })
  const first = await service.lookup(sku)
  expect(first.product?.price).toBe(1999)
  expect(await service.lookup(sku)).toEqual(first)
  expect(fetched).toBe(1)
  const rejected = jdUnion(credentials, async () => Response.json({ errorResponse: { code: '12' } }))
  await expect(rejected.lookup(sku)).rejects.toThrow('联盟查询失败')
  await expect(rejected.lookup(sku)).rejects.toThrow('查询间隔过短')
  await expect(jdUnion(null).lookup(sku)).rejects.toThrow('未配置')
})
