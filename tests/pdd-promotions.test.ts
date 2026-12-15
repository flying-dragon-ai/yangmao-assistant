import { expect, it } from 'vitest'
import { parsePddPromotion, pddForm, pddPromotions } from '../server/pdd-promotions.ts'

const credentials = { client: 'sample-client', secret: 'sample-secret', pid: '11111_22222' }
const sign = 'example_goods_sign'
const id = '821083389131'
const item = { goods_sign: sign, goods_id: id, goods_name: '测试商品', min_group_price: 1620 }
const envelope = (data: unknown[]) => ({ goods_detail_response: { goods_details: data } })

it('签名用平台商品标识，数字商品 ID 不用于官方查询', () => {
  const form = pddForm(credentials, sign, 1797319500000)
  expect(form.get('type')).toBe('pdd.ddk.goods.detail')
  expect(form.get('timestamp')).toBe('1797319500')
  expect(form.get('goods_sign_list')).toBe('["example_goods_sign"]')
  expect(form.has('goods_id_list')).toBe(false)
  expect(form.toString()).not.toContain(credentials.secret)
})

it('只接受相同商品标识，数字编号缺失时保留待核对', async () => {
  expect(parsePddPromotion(envelope([item]), sign, id)).toEqual({
    title: '测试商品',
    price: 1620,
    matchingGoodsId: true,
  })
  expect(parsePddPromotion(envelope([{ ...item, goods_id: undefined }]), sign, id)?.matchingGoodsId).toBe(
    false,
  )
  expect(parsePddPromotion(envelope([{ ...item, goods_id: '123456' }]), sign, id)).toBeNull()
  expect(parsePddPromotion(envelope([{ ...item, goods_sign: 'other_item' }]), sign, id)).toBeNull()
  const f = pddPromotions(credentials, async (url, options) => {
    expect(url).toBe('https://gw-api.pinduoduo.com/api/router')
    expect(options?.redirect).toBe('error')
    return Response.json(envelope([item]))
  })
  expect((await f(sign, id)).product?.price).toBe(1620)
})
