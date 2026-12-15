import { mkdirSync, mkdtempSync, existsSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it } from 'vitest'
import { createApp } from '../server/api.ts'
import { dailyLogger, pruneLocalLogs } from '../server/local-logs.ts'
import { localScreenshots } from '../server/screenshots.ts'
import { screenshotRetention } from '../src/evidence.ts'
import { dateInChina } from '../src/savings.ts'

const day = 86400000
const fixture = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  'base64',
)
function directory() {
  const root = resolve('.local/qa')
  mkdirSync(root, { recursive: true })
  return mkdtempSync(join(root, 'evidence-'))
}

it('按北京时间保留最近 14 个自然日，只识别本应用的日志文件', () => {
  const root = directory()
  const now = Date.parse('2026-12-15T00:15:00+08:00')
  for (const name of [
    'app-2026-12-01.log',
    'app-2026-12-02.log',
    'launcher-2026-11-11.log',
    'another.log',
    'app.log',
  ]) {
    writeFileSync(join(root, name), 'fixture')
    const stamp = new Date(now - 15 * day)
    utimesSync(join(root, name), stamp, stamp)
  }
  pruneLocalLogs(root, now)
  expect(existsSync(join(root, 'app-2026-12-01.log'))).toBe(false)
  expect(existsSync(join(root, 'app-2026-12-02.log'))).toBe(true)
  expect(existsSync(join(root, 'launcher-2026-11-11.log'))).toBe(false)
  expect(existsSync(join(root, 'app.log'))).toBe(false)
  expect(existsSync(join(root, 'another.log'))).toBe(true)
  dailyLogger(root).info('portable evidence log')
  expect(readFileSync(join(root, 'app-' + dateInChina(Date.now()) + '.log'), 'utf8')).toContain(
    'portable evidence log',
  )
})

it('隔离账号截图，到期立即停止读取并清理文件', () => {
  const root = directory()
  let now = Date.now()
  const service = localScreenshots(root, () => now)
  const account = '00000000-0000-4000-8000-000000000001'
  const other = '00000000-0000-4000-8000-000000000002'
  const old = service.save(account, fixture)!
  const current = service.save(other, fixture)!
  expect(service.read(other, old)).toBeNull()
  expect(service.read(other, current)).toEqual(fixture)
  const target = join(root, account + '_' + old + '.png')
  const past = new Date(now - screenshotRetention - 10000)
  utimesSync(target, past, past)
  expect(service.read(account, old)).toBeNull()
  expect(existsSync(target)).toBe(true)
  service.prune()
  expect(existsSync(target)).toBe(false)
  expect(service.save(account, Buffer.from('not an image'))).toBeNull()
  expect(service.clear(account)).toBe(0)
  expect(service.list(other)).toHaveLength(1)
  now += screenshotRetention + 10000
  expect(service.list(other)).toHaveLength(0)
  expect(service.clear()).toBe(1)
})

it('启动就清理 90 天前的运行记录，保留价格历史和已兑现台账', async () => {
  const file = join(directory(), 'yangmao.sqlite')
  const { app, store } = createApp(file, { fetcher: async () => [] })
  const recent = Date.now() - day
  const previous = recent - 100 * day
  const db = new DatabaseSync(file)
  db.prepare('INSERT INTO activity VALUES(?,?,?,?,?)').run('逛丢', previous, 0, 0, '历史错误')
  db.prepare('INSERT INTO activity VALUES(?,?,?,?,?)').run('逛丢', recent, 0, 0, null)
  db.prepare('INSERT INTO items VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'g5',
    '逛丢',
    '样本',
    '京东',
    '其他',
    3000,
    '价格',
    'https://guangdiu.com/detail.php?id=5',
    null,
    null,
    previous,
    previous,
  )
  db.prepare('INSERT INTO prices VALUES(?,?,?)').run('g5', previous, 3000)
  db.prepare(
    'INSERT INTO entries(platform,label,kind,requested,settled,time,settledAt) VALUES(?,?,?,?,?,?,?)',
  ).run('京东', '已核销', '优惠券', 300, 300, previous, previous)
  db.close()
  try {
    await app.ready()
    expect(store.state().runs).toHaveLength(1)
    expect(store.history('g5')).toEqual([{ time: previous, price: 3000 }])
    expect(store.state().entries[0]).toMatchObject({ settled: 300, settledAt: previous })
  } finally {
    await app.close()
  }
})

it('截图只可用自己的账号和有效图片访问，可立即清除并拒绝跨站上传', async () => {
  const { app, store } = createApp(join(directory(), 'yangmao.sqlite'), { fetcher: async () => [] })
  const platform = '京东'
  try {
    store.addAccount({ platform, name: '截图甲', group: '' })
    store.addAccount({ platform, name: '截图乙', group: '' })
    const [first, second] = store.state().accounts
    const path = '/api/accounts/' + first.id + '/screenshots'
    const headers = { 'content-type': 'image/png', 'x-yangmao': 'local' }
    const submit = (payload: Buffer, origin?: string) =>
      app.inject({
        method: 'POST',
        url: path,
        headers: { ...headers, ...(origin ? { origin } : {}) },
        payload,
      })
    expect((await submit(fixture, 'https://example.net')).statusCode).toBe(403)
    expect((await submit(Buffer.from('invalid png'))).statusCode).toBe(400)
    const result = await submit(fixture)
    expect(result.statusCode).toBe(201)
    const { id } = result.json()
    const screenshot = await app.inject(path + '/' + id)
    expect(screenshot.headers['content-type']).toBe('image/png')
    expect(screenshot.headers['cache-control']).toBe('no-store')
    expect(screenshot.rawPayload).toEqual(fixture)
    expect((await app.inject(path.replace(first.id, second.id) + '/' + id)).statusCode).toBe(404)
    expect(
      (await app.inject({ method: 'DELETE', url: path, headers: { 'x-yangmao': 'local' } })).json(),
    ).toEqual({ removed: 1 })
    expect((await app.inject(path + '/' + id)).statusCode).toBe(404)
  } finally {
    await app.close()
  }
})
