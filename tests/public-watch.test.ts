import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { publicWatchHeader, publicWatchPath } from '../src/cloud-watch.ts'
import { cloudWatchSync } from '../server/cloud-watch.ts'
import { openStore } from '../server/store.ts'
import { publicWatches } from '../server/public-watch.ts'

const target = 's0000000000-12415673222'
const detail = 'https://product.suning.com/0000000000/12415673222.html'
const time = Date.now()
const sample = {
  id: target,
  source: '苏宁易购' as const,
  platform: '苏宁易购',
  title: '公开样本',
  price: 62100,
  category: '数码家电',
  offer: '上海公开报价 ¥621',
  url: detail,
  image: null,
  buy: null,
}
const headers = { [publicWatchHeader]: '1' }

it('通过 HTTP 仅接收公开 ID，立即停掉选定商品并拒绝在途旧结果', async () => {
  const db = new DatabaseSync(':memory:')
  let now = time
  let delayed = false
  let finish: (() => void) | undefined
  const watches = publicWatches(
    db,
    async (products) => {
      expect(products).toEqual([{ vendor: '0000000000', id: '12415673222' }])
      if (delayed)
        await new Promise<void>((resolve) => {
          finish = resolve
        })
      return new Map([[target, { price: 62100, offer: '上海公开报价 ¥621' }]])
    },
    () => now,
  )
  const server = createServer((req, res) => {
    const [path, query] = req.url!.split('?')
    if (!watches.routes(req, res, path, query)) res.writeHead(404).end()
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + publicWatchPath + target
  try {
    expect((await fetch(url, { method: 'PUT' })).status).toBe(403)
    expect(
      (await fetch(url, { method: 'PUT', headers: { ...headers, Origin: 'https://example.org' } })).status,
    ).toBe(403)
    expect((await fetch(url, { method: 'PUT', headers, body: '{"target":123}' })).status).toBe(400)
    expect((await fetch(url + '?target=100', { method: 'PUT', headers })).status).toBe(400)
    expect((await fetch(url, { method: 'PUT', headers })).status).toBe(200)
    expect((await fetch(url, { method: 'PUT', headers })).status).toBe(200)
    await watches.refresh()
    expect(await (await fetch(url, { headers })).json()).toEqual({
      checked: time,
      error: null,
      points: [{ time, price: 62100 }],
      more: false,
    })
    expect((await (await fetch(url + '?after=' + time, { headers })).json()).points).toEqual([])
    now += 31 * 60_000
    delayed = true
    const inFlight = watches.refresh()
    expect(finish).toBeTruthy()
    expect((await fetch(url, { method: 'DELETE', headers })).status).toBe(200)
    expect((await fetch(url, { method: 'PUT', headers })).status).toBe(200)
    finish!()
    await inFlight
    expect(await (await fetch(url, { headers })).json()).toEqual({
      checked: null,
      error: null,
      points: [],
      more: false,
    })
  } finally {
    await new Promise<void>((closed) => server.close(() => closed()))
    db.close()
  }
})

it('持久化逐条授权与待取消操作，补拉历史不影响个人到手价或发送降价提醒', async () => {
  const store = openStore(':memory:')
  let connected = false
  const calls: Array<[string, string]> = []
  const request: typeof fetch = async (input, init) => {
    const url = new URL(input.toString())
    expect(url.pathname).toBe(publicWatchPath + target)
    expect(init?.headers).toEqual(headers)
    expect(init?.body).toBeUndefined()
    calls.push([init?.method ?? '', url.search])
    if (!connected) throw Error('offline')
    return init?.method === 'GET'
      ? Response.json({
          checked: time - 1,
          error: null,
          more: false,
          points: url.search === '?after=0' ? [{ time: time - 1, price: 59000 }] : [],
        })
      : Response.json({ ok: true })
  }
  let client = cloudWatchSync(store, request)
  try {
    store.record(sample.source, [sample], time)
    store.save(target, 50000, detail)
    expect(await client.sync()).toBe(0)
    expect(calls).toEqual([])
    store.setCloudWatch(target, true)
    await client.sync()
    expect(client.status(target)).toMatchObject({ state: 'pending', error: '云端暂时无法确认' })
    await client.stop()
    client = cloudWatchSync(store, request)
    connected = true
    expect(await client.sync()).toBe(1)
    expect(await client.sync()).toBe(0)
    expect(client.status(target).state).toBe('active')
    expect(store.history(target).map((point) => point.price)).toEqual([59000, 62100])
    expect(store.get(target).price).toBe(62100)
    expect(store.state().notices).toEqual([])
    expect(calls).toContainEqual(['GET', '?after=' + (time - 1)])
    connected = false
    store.remove(target)
    await client.sync()
    expect(client.status(target).state).toBe('removing')
    connected = true
    await client.sync()
    expect(client.status(target).state).toBe('off')
    expect(calls.at(-1)).toEqual(['DELETE', ''])
    expect(store.history(target)).toHaveLength(2)
  } finally {
    await client.stop()
    store.close()
  }
})
