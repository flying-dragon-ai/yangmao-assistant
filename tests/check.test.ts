import { it, expect } from 'vitest'
import { audit, comparable, type Statement } from '../src/check.ts'
import { createApp } from '../server/api.ts'
import { extract } from '../server/sources.ts'
const input: Statement = {
  subtotal: 19900,
  discount: 0,
  freight: 800,
  extra: 0,
  due: 20700,
  shop: '京东店铺',
  region: '上海',
  quantity: 1,
  variant: '红色',
  account: 'A',
  deal: 'g20000',
  product: 'https://item.jd.com/100000123.html',
}
it('核算按整单金额算入运费，未知、虚假减免与不符金额都不能通过', () => {
  expect(audit(input)).toEqual({ match: true, amount: 20700 })
  expect(audit({ ...input, due: 16900 })?.match).toBe(false)
  expect(audit({ ...input, freight: NaN })).toBeNull()
  expect(audit({ ...input, discount: 21000 })).toBeNull()
  expect(audit({ ...input, discount: 1000, quantity: 2, subtotal: 4498, freight: 0, due: 3498 })?.match).toBe(
    true,
  )
})
it('账号、地区、规格、数量、商品、店铺变更时不合并', () => {
  const differentPrice = { ...input, due: 100 }
  expect(comparable(input, differentPrice)).toBe(true)
  for (const key of ['account', 'region', 'variant', 'quantity', 'product', 'shop'])
    expect(comparable(input, { ...input, [key]: 'other' })).toBe(false)
})
it('保存前校验购买条件与金额，仅对已复核的同一购买条件发送达标和新低通知', async () => {
  const { app, store } = createApp(':memory:', { dev: true })
  try {
    const items = extract(
      '逛丢',
      '<div class="gooditem"><a class="goodname" href="detail.php?id=20000">测试<span class="emphricepart">1元</span></a><a class="rightmallname">京东</a></div>',
    )
    store.record('逛丢', items, Date.now())
    store.save(input.deal, 30000, input.product)
    store.addAccount({ platform: '京东', name: '本地别名', group: '' })
    const account = store.state().accounts[0].id
    const save = async (extra: Partial<Statement> & { checkoutObserved?: number; pinCheckout?: boolean }) =>
      app.inject({
        method: 'POST',
        url: '/api/checks',
        payload: { ...input, account, ...extra },
        headers: { 'x-yangmao': 'local' },
      })
    expect((await save({ due: 16900 })).statusCode).toBe(400)
    expect((await save({ product: 'https://item.jd.com/99999.html' })).statusCode).toBe(409)
    expect((await save({})).json()).toMatchObject([{ due: 20700 }])
    store.pauseAccount(account, true)
    expect((await save({})).statusCode).toBe(409)
    expect(store.state().notices).toHaveLength(0)
    expect(store.checks(input.deal)).toHaveLength(1)
    store.pauseAccount(account, false)
    store.save(input.deal, 18000, input.product)
    const now = Date.now()
    const sample = (discount: number, observed: number, extra: Parameters<typeof save>[0] = {}) =>
      save({ discount, due: 20700 - discount, checkoutObserved: observed, ...extra })
    expect((await sample(4000, now + 10000)).statusCode).toBe(400)
    expect((await sample(7000, now - 3600000, { pinCheckout: true })).statusCode).toBe(409)
    expect((await sample(0, now - 17000, { pinCheckout: true })).statusCode).toBe(200)
    expect(store.state().tracking[0].checkoutCondition).toMatchObject({ account, variant: '红色' })
    expect((await sample(8000, now - 16000, { variant: '蓝色' })).statusCode).toBe(200)
    expect(store.state().notices).toHaveLength(0)
    expect((await sample(3000, now - 15000)).statusCode).toBe(200)
    expect((await sample(3000, now - 15000)).statusCode).toBe(200)
    expect(store.checks(input.deal).filter((r) => r.evidence?.observed === now - 15000)).toHaveLength(1)
    expect((await sample(3000, now - 14000)).statusCode).toBe(200)
    expect((await sample(5000, now - 16000)).statusCode).toBe(200)
    expect((await sample(5000, now - 13000)).statusCode).toBe(200)
    expect((await sample(0, now - 12000)).statusCode).toBe(200)
    expect((await sample(4000, now - 11000)).statusCode).toBe(200)
    expect(store.state().notices.map((n) => n.title)).toEqual(['结算复核出现新低', '结算复核已达目标价'])
    await app.inject({
      method: 'DELETE',
      url: '/api/checks/' + input.deal + '/watch',
      headers: { 'x-yangmao': 'local' },
    })
    expect((await sample(6000, now - 10000)).statusCode).toBe(200)
    expect(store.state().notices).toHaveLength(2)
    store.remove(input.deal)
    expect(store.state().tracking).toHaveLength(0)
    expect(store.checks(input.deal).length).toBeGreaterThan(3)
  } finally {
    await app.close()
  }
}, 20000)
