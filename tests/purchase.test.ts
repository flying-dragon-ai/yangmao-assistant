import { describe, expect, it } from 'vitest'
import { createApp } from '../server/api.ts'
import { extract } from '../server/sources.ts'
import type { Statement } from '../src/check.ts'

async function fixture(launch = async () => {}) {
  let now = Date.now()
  const { app, store } = createApp(':memory:', { dev: true, openAccount: launch, purchaseClock: () => now })
  const [offer] = extract(
    '逛丢',
    '<div class="gooditem"><a class="goodname" href="detail.php?id=12345">示例商品<span class="emphricepart">10元</span></a><a class="rightmallname">京东</a></div>',
  )
  store.record(offer.source, [offer], now)
  const product = 'https://item.jd.com/30010050.html'
  store.save(offer.id, 1100, product)
  store.addAccount({ platform: '京东', name: '测试账号', group: '' })
  const account = store.state().accounts[0].id
  const due = now - 1000
  store.setAlarm(offer.id, due)
  expect(store.fire(now)).toBe(1)
  const input: Statement = {
    account,
    deal: offer.id,
    shop: '示例店铺',
    variant: '白色',
    region: '上海市黄浦区',
    product,
    quantity: 2,
    subtotal: 1000,
    discount: 0,
    extra: 0,
    freight: 50,
    due: 1050,
  }
  const evidence = (values: Partial<Statement> = {}, time = now) => {
    store.checkStatement({ ...input, ...values }, { source: 'confirmed-checkout', observed: time })
    return store.checks(offer.id)[0].id
  }
  const path = '/api/purchases/' + offer.id
  const post = async (action: string, payload: unknown) =>
    app.inject({
      method: 'POST',
      url: path + '/' + action,
      payload: payload as Record<string, unknown>,
      headers: { 'x-yangmao': 'local' },
    })
  const prepare = (id: number, stockConfirmed = true) => post('prepare', { receipt: id, stockConfirmed })
  const peek = async () => JSON.parse((await app.inject(path)).body)
  return {
    app,
    store,
    offer,
    product,
    account,
    evidence,
    prepare,
    post,
    peek,
    due,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('开抢复核', () => {
  it('仅在开抢后取结算，库存与金额核对后逐次确认，同一确认只打开一次', async () => {
    let opened = 0
    const f = await fixture(async () => {
      opened++
    })
    try {
      const old = f.evidence({}, f.due - 1)
      expect((await f.prepare(old)).statusCode).toBe(409)
      const r = f.evidence()
      expect((await f.prepare(r, false)).statusCode).toBe(400)
      const pending = (await f.prepare(r)).json().review
      expect(pending.offer).toMatchObject({
        accountName: '测试账号',
        target: 1100,
        receipt: { due: 1050, quantity: 2 },
      })
      expect(opened).toBe(0)
      const confirmations = await Promise.all([
        f.post('confirm', { id: pending.id }),
        f.post('confirm', { id: pending.id }),
      ])
      expect(confirmations.map((x) => x.statusCode).sort()).toEqual([200, 409])
      expect(opened).toBe(1)
      expect((await f.peek()).review.status).toBe('opened')
      expect((await f.prepare(r)).statusCode).toBe(409)
    } finally {
      await f.app.close()
    }
  }, 20000)
  it('最新报价和库存复核更换后旧确认失效，暂停、恢复及超时遵循当前证据', async () => {
    const f = await fixture()
    try {
      const pending = (await f.prepare(f.evidence())).json().review
      f.advance(1000)
      const pricey = f.evidence({ freight: 150, due: 1150 })
      expect((await f.prepare(pricey)).statusCode).toBe(409)
      expect((await f.post('confirm', { id: pending.id })).statusCode).toBe(409)
      f.advance(1000)
      const r = f.evidence({ variant: '黑色' })
      expect((await f.prepare(pending.offer.receipt.id)).statusCode).toBe(409)
      const next = (await f.prepare(r)).json().review
      expect(next.id).not.toBe(pending.id)
      f.store.pauseAccount(f.account, true)
      expect((await f.post('confirm', { id: next.id })).statusCode).toBe(409)
      f.store.pauseAccount(f.account, false)
      f.advance(181000)
      expect((await f.post('confirm', { id: next.id })).statusCode).toBe(409)
      const last = (await f.prepare(r)).json().review
      expect((await f.post('cancel', { id: last.id })).statusCode).toBe(200)
      expect((await f.post('confirm', { id: last.id })).statusCode).toBe(409)
      expect((await f.peek()).review.status).toBe('cancelled')
    } finally {
      await f.app.close()
    }
  }, 20000)
  it('打开失败保留可查状态，重新定时才能创建新的确认', async () => {
    const f = await fixture(async () => {
      throw Error('浏览器启动失败')
    })
    try {
      const r = f.evidence()
      const pending = (await f.prepare(r)).json().review
      expect((await f.post('confirm', { id: pending.id })).statusCode).toBe(409)
      expect((await f.peek()).review.status).toBe('failed')
      expect((await f.prepare(r)).statusCode).toBe(409)
      f.store.setAlarm(f.offer.id, f.due + 5000)
      expect((await f.peek()).review).toBeNull()
    } finally {
      await f.app.close()
    }
  }, 20000)
})

it('在选定京东账号的独立环境打开官方券包和价保，一次请求只接受一种入口', async () => {
  const opened: string[] = []
  const { app, store } = createApp(':memory:', {
    dev: true,
    openAccount: async (account, _root, url) => {
      expect(account.name).toBe('京东测试')
      opened.push(url!)
    },
  })
  try {
    store.addAccount({ platform: '京东', name: '京东测试', group: '' })
    store.addAccount({ platform: '淘宝', name: '淘宝测试', group: '' })
    const accounts = store.state().accounts
    const jd = accounts.find((a) => a.platform === '京东')!
    const tb = accounts.find((a) => a.platform === '淘宝')!
    const call = (id: string, service: string, deal?: string) =>
      app.inject({
        method: 'POST',
        url: '/api/accounts/' + id + '/open',
        payload: { service, deal },
        headers: { 'x-yangmao': 'local' },
      })
    expect((await call(jd.id, 'price-protection')).statusCode).toBe(200)
    expect((await call(jd.id, 'coupon-wallet')).statusCode).toBe(200)
    expect((await call(tb.id, 'price-protection')).statusCode).toBe(400)
    expect((await call(jd.id, 'coupon-wallet', 'g12345')).statusCode).toBe(400)
    expect((await call(jd.id, 'https://example.org')).statusCode).toBe(400)
    expect(opened).toEqual(['https://pcsitepp-fm.jd.com/', 'https://quan.jd.com/user_quan.action'])
  } finally {
    await app.close()
  }
}, 20000)
