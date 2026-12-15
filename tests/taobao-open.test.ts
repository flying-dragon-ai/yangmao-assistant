import { expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from '../server/api.ts'
import { openStore } from '../server/store.ts'
import { taobaoClickForm, taobaoLocator, taobaoSessions } from '../server/taobao-open.ts'
import { locate } from '../server/resolve.ts'

const credentials = { key: 'sample-key', secret: 'sample-secret' }
const href = 'https://s.click.taobao.com/t?e=sample'
it('解析使用固定官方网关，按原样传送推广链接，密钥仅用于签名', () => {
  const form = taobaoClickForm(credentials, href, new Date('2026-12-15T07:00:00Z'))
  expect(form.get('method')).toBe('taobao.tbk.item.click.extract')
  expect(form.get('timestamp')).toBe('2026-12-15 15:00:00')
  expect(form.get('click_url')).toBe(href)
  expect(form.has('session')).toBe(false)
  expect(form.toString()).not.toContain(credentials.secret)
})
it('只使用数字商品 ID，分别定位淘宝和天猫，混淆 ID 不作为原商品', async () => {
  const testResolver = taobaoLocator(credentials, async (url, options) => {
    expect(url).toBe('https://eco.taobao.com/router/rest')
    expect(options?.redirect).toBe('error')
    return Response.json({ tbk_item_click_extract_response: { item_id: '1029384756', open_iid: 'redacted' } })
  })
  const noRedirect = async () => {
    throw Error('unexpected request')
  }
  expect(await locate({ platform: '淘宝', buy: href }, noRedirect, testResolver)).toBe(
    'https://item.taobao.com/item.htm?id=1029384756',
  )
  expect(await locate({ platform: '天猫', buy: href }, noRedirect, testResolver)).toBe(
    'https://detail.tmall.com/item.htm?id=1029384756',
  )
  expect(await testResolver('https://s.click.taobao.com.evil.test/a', '淘宝')).toBeNull()
  const withOnlyOpaque = taobaoLocator(credentials, async () =>
    Response.json({ tbk_item_click_extract_response: { open_iid: '123123123' } }),
  )
  expect(await withOnlyOpaque(href, '淘宝')).toBeNull()
})

it('按本机账号复核淘宝授权，匹配、串号和接口失败均只返回状态', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ym-tao-'))
  const file = join(dir, 'state.sqlite')
  const store = openStore(file)
  store.addAccount({ platform: '淘宝', name: '家庭', group: '' })
  store.addAccount({ platform: '天猫', name: '测试', group: '' })
  const home = store.state().accounts.find((a) => a.platform === '淘宝')!
  const other = store.state().accounts.find((a) => a.platform === '天猫')!
  store.close()
  const tokens = {
    [home.id]: { session: 'mock-home-token', expected: 'mock-home-id' },
    [other.id]: { session: 'mock-other-token', expected: 'mock-other-id' },
  }
  vi.stubEnv('YANGMAO_TAOBAO_APP_KEY', 'example-key')
  vi.stubEnv('YANGMAO_TAOBAO_APP_SECRET', 'example-secret')
  vi.stubEnv('YANGMAO_TAOBAO_ACCOUNTS', JSON.stringify(tokens))
  let fail = false
  let calls = 0
  const { app, store: current } = createApp(file, {
    dev: true,
    taobaoRequest: async (url, options) => {
      expect(url).toBe('https://eco.taobao.com/router/rest')
      expect(options?.redirect).toBe('error')
      const body = new URLSearchParams(String(options?.body))
      expect(body.get('method')).toBe('taobao.openuid.get')
      expect(body.has('click_url')).toBe(false)
      expect(String(options?.body)).not.toContain('example-secret')
      expect(body.get('session')).toMatch(/^mock-(home|other)-token$/)
      calls++
      return Response.json(
        fail ? { error_response: { code: 50 } } : { openuid_get_response: { open_uid: 'mock-home-id' } },
      )
    },
  })
  const verify = (id: string) =>
    app.inject({ method: 'POST', url: '/api/accounts/' + id + '/verify', headers: { 'x-yangmao': 'local' } })
  try {
    expect(taobaoSessions('{bad JSON')).toEqual({})
    expect((await verify(home.id)).json()).toMatchObject({ state: 'verified' })
    expect((await verify(other.id)).json()).toMatchObject({ state: 'mismatch' })
    fail = true
    expect((await verify(home.id)).json()).toMatchObject({ state: 'unavailable' })
    current.pauseAccount(home.id, true)
    expect((await verify(home.id)).statusCode).toBe(409)
    expect(calls).toBe(3)
    const raw = (await app.inject('/api/feed')).body
    expect(raw).not.toMatch(/mock-home-(id|token)|example-secret/)
    expect(JSON.parse(raw).accounts.find((a: { id: string }) => a.id === other.id).identity.state).toBe(
      'mismatch',
    )
  } finally {
    vi.unstubAllEnvs()
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
}, 20000)
