import { expect, it } from 'vitest'
import { createApp } from '../server/api.ts'
import { savingsTotals } from '../src/savings.ts'

it('京东逐单跟踪冻结未决申请，只登记新增差额。现金实收与返券分开统计', async () => {
  const { app, store } = createApp(':memory:', { dev: true })
  const route = '/api/price-protection'
  const post = (suffix: string, payload: Record<string, unknown>) =>
    app.inject({
      method: 'POST',
      url: route + suffix,
      headers: { 'x-yangmao': 'local' },
      payload,
    })
  try {
    store.addAccount({ platform: '京东', name: '测试京东', group: '' })
    store.addAccount({ platform: '淘宝', name: '测试淘宝', group: '' })
    const jd = store.state().accounts.find((a) => a.platform === '京东')!
    const tb = store.state().accounts.find((a) => a.platform === '淘宝')!
    const caseInput = { reference: '跑鞋', paid: 19900, expires: Date.now() + 86400000 }
    expect((await post('', { ...caseInput, account: tb.id })).statusCode).toBe(400)
    expect((await post('', { ...caseInput, account: jd.id, expires: Date.now() - 1 })).statusCode).toBe(400)
    expect((await post('', { ...caseInput, account: jd.id })).statusCode).toBe(200)
    expect((await post('', { ...caseInput, account: jd.id })).statusCode).toBe(409)
    const id = store.protectionCases()[0].id
    const attempt = (difference: number, allowAdditional = false, checked = true) =>
      post('/' + id + '/attempts', { difference, allowAdditional, checked })
    expect((await attempt(3000, false, false)).statusCode).toBe(400)
    expect((await attempt(3000)).json()).toEqual({ requested: 3000 })
    expect((await attempt(4200, true)).statusCode).toBe(409)
    const first = store.protectionCases()[0].attempts[0].id
    const outcome = (id: number, outcome: string, received: number) =>
      post('/attempts/' + id + '/result', { outcome, received, checked: true })
    expect((await outcome(first, '现金到账', 3100)).statusCode).toBe(409)
    expect((await outcome(first, '现金到账', 1800)).statusCode).toBe(200)
    expect((await outcome(first, '现金到账', 1800)).statusCode).toBe(409)
    expect(savingsTotals(store.state().entries).cash).toBe(1800)
    expect((await attempt(3000, true)).statusCode).toBe(409)
    expect((await attempt(4200, false)).statusCode).toBe(409)
    expect((await attempt(4200, true)).json()).toEqual({ requested: 1200 })
    const second = store.protectionCases()[0].attempts[0].id
    expect((await outcome(second, '已收到返券', 1000)).statusCode).toBe(200)
    expect(savingsTotals(store.state().entries)).toMatchObject({ cash: 1800, realized: { 返券: 1000 } })
    store.pauseAccount(jd.id, true)
    expect((await attempt(4500, true)).statusCode).toBe(409)
    const list = (await app.inject(route)).json()
    expect(list[0].attempts).toHaveLength(2)
  } finally {
    await app.close()
  }
}, 20000)
