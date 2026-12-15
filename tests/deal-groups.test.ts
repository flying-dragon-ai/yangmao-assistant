import { expect, it } from 'vitest'
import { createApp } from '../server/api.ts'
import { groupOffers } from '../src/deal-groups.ts'
import type { Item, Tracking } from '../src/model.ts'

const sku = 'https://item.jd.com/100255873567.html'
const title = '同款示例 200g × 6 瓶'
const item = (id: string, buy: string | null, more: Partial<Item> = {}): Item => ({
  id,
  buy,
  source: id.startsWith('g') ? '逛丢' : '什么值得买',
  title,
  price: 3990,
  platform: '京东',
  url: 'https://guangdiu.com/detail.php?id=' + id.slice(1),
  offer: '需购买两件',
  category: '食品生鲜',
  image: null,
  checked: 10,
  firstSeen: 10,
  ...more,
})
const ids = (groups: ReturnType<typeof groupOffers>) =>
  groups.map((group) => group.offers.map((row) => row.id))

it('精确商品规格归并保留来源顺序、商品价格与条目身份', () => {
  const sourceA = item('z1', sku, { offer: '会员券后价', price: 3990 })
  const sourceB = item('g1', 'https://item.m.jd.com/product/100255873567.html?track=sample', { price: 3250 })
  const another = item('g2', sku.replace('567', '568'))
  const unknown = item('g3', 'https://union-click.jd.com/jdc')
  const used = item('g4', sku, { offer: '二手展示机' })
  const rows = groupOffers([sourceA, another, sourceB, unknown, used], new Map())
  expect(ids(rows)).toEqual([['z1', 'g1'], ['g2'], ['g3'], ['g4']])
  expect(rows[0].offers).toEqual([sourceA, sourceB])
})

it('规格、店铺与未知商品条件不能混为同款', () => {
  const link = 'https://www.vmall.com/product/comdetail/index.html?prdId=12345&sbomCode=454545'
  const suning = 'https://product.suning.com/0010363744/12443556432.html'
  const taobao = 'https://item.taobao.com/item.htm?id=111111&skuId=222222'
  const records = [
    item('g1', link, { platform: '华为商城' }),
    item('g2', link.replace('454545', '454546'), { platform: '华为商城' }),
    item('g3', link.replace('www.vmall.com', 'item.vmall.com'), { platform: '华为商城' }),
    item('g4', suning, { platform: '苏宁易购' }),
    item('g5', suning.replace('0010363744', '0010363743'), { platform: '苏宁易购' }),
    item('g6', taobao, { platform: '淘宝' }),
    item('g7', taobao.split('&')[0], { platform: '淘宝' }),
    item('g8', taobao.split('&')[0], { platform: '淘宝' }),
    item('g9', taobao + '&skuId=333333', { platform: '淘宝' }),
  ]
  expect(ids(groupOffers(records, new Map()))).toEqual([
    ['g1', 'g3'],
    ['g2'],
    ['g4'],
    ['g5'],
    ['g6'],
    ['g7'],
    ['g8'],
    ['g9'],
  ])
})

it('推广线索要确认快照后才参与归并，原入口更新时撤销确认', async () => {
  const { app, store } = createApp(':memory:', { dev: true, fetcher: async () => [] })
  const first = item('z1', 'https://go.smzdm.com/example')
  const second = item('g1', sku)
  const tracking = () => new Map<string, Tracking>(store.state().tracking.map((row) => [row.id, row]))
  const track = (verify?: false | { title: string; buy: string | null }) =>
    app.inject({
      method: 'PUT',
      url: '/api/tracking',
      headers: { 'x-yangmao': 'local' },
      payload: { id: first.id, product: sku, target: null, verify },
    })
  try {
    store.record(first.source, [first], 10)
    store.record(second.source, [second], 10)
    expect((await track()).statusCode).toBe(200)
    expect(ids(groupOffers([first, second], tracking()))).toEqual([['z1'], ['g1']])
    expect((await track({ title: '其他商品', buy: first.buy })).statusCode).toBe(409)
    const mismatched = await app.inject({
      method: 'PUT',
      url: '/api/tracking',
      headers: { 'x-yangmao': 'local' },
      payload: {
        id: second.id,
        product: sku.replace('567', '568'),
        target: null,
        verify: { title, buy: sku },
      },
    })
    expect(mismatched.statusCode).toBe(400)
    expect((await track({ title, buy: first.buy })).statusCode).toBe(200)
    expect(ids(groupOffers([first, second], tracking()))).toEqual([['z1', 'g1']])
    store.record(first.source, [{ ...first, buy: 'https://go.smzdm.com/changed' }], 20)
    expect(tracking().get('z1')?.identityVerified).toBe(false)
    store.record(first.source, [first], 30)
    expect(ids(groupOffers([first, second], tracking()))).toEqual([['z1'], ['g1']])
    expect(store.history(first.id)).toHaveLength(3)
    expect(store.history(second.id)).toHaveLength(1)
  } finally {
    await app.close()
  }
})
