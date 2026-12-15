import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as wait } from 'node:timers/promises'
import { URL } from 'node:url'
import { catalogSources as sources } from '../src/model.ts'
import { openStore } from '../server/store.ts'
import { synchronizer } from '../server/sync.ts'

const base = 'http://127.0.0.1:17393'
const now = Date.now()
const expired = now - 31 * 86400000
mkdirSync('.local/qa', { recursive: true })
const online = await fetch(base + '/health', { signal: globalThis.AbortSignal.timeout(500) })
  .then(() => true)
  .catch(() => false)
assert.equal(online, false, '隔离测试采集端口已占用')
const offer = (seq) => ({
  id: 'g' + seq,
  source: '逛丢',
  platform: '京东',
  category: '数码家电',
  title: '补拉测试公开报价 ' + seq,
  price: 19900 - seq,
  url: 'https://guangdiu.com/detail.php?id=' + seq,
  image: null,
  buy: null,
  offer: '公开报价',
})

async function withCollector(retained, check) {
  const dir = mkdtempSync(resolve('.local/qa/cloud-retention-'))
  const file = join(dir, 'catalog.sqlite')
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,created INTEGER NOT NULL,source TEXT NOT NULL,items TEXT NOT NULL); CREATE TABLE logs(source TEXT PRIMARY KEY,checked INTEGER,found INTEGER,status TEXT)',
  )
  for (const source of sources) db.prepare('INSERT INTO logs VALUES(?,?,?,?)').run(source, now, 1, 'ok')
  const insert = db.prepare('INSERT INTO events(created,source,items) VALUES(?,?,?)')
  for (let seq = 1; seq <= 2 + retained; seq++) {
    insert.run(seq <= 2 ? expired + seq : now - 10000 + seq, '逛丢', JSON.stringify([offer(seq)]))
  }
  db.close()
  const child = spawn(process.execPath, ['dist/collector.cjs'], {
    env: { ...process.env, PORT: '17393', DATA_DIR: dir, COLLECTOR_CONTAINER: '0' },
    stdio: 'inherit',
    windowsHide: true,
  })
  const closed = new Promise((done) => child.once('exit', done))
  try {
    for (let i = 0; i < 80; i++) {
      const ready = await fetch(base + '/health', { signal: globalThis.AbortSignal.timeout(650) })
        .then((r) => r.json())
        .then((r) => r.expiredThrough === 2)
        .catch(() => false)
      if (ready) break
      if (i === 79) throw Error('隔离采集端没有完成过期清理')
      await wait(200)
    }
    const confirm = new DatabaseSync(file, { readOnly: true })
    try {
      assert.equal(
        confirm.prepare('SELECT count(*) AS n FROM events WHERE created < ?').get(now - 30 * 86400000).n,
        0,
      )
    } finally {
      confirm.close()
    }
    await check(join(dir, 'local.sqlite'))
  } finally {
    child.kill()
    await closed
  }
}

function connect(input, options) {
  const requested = new URL(input)
  return fetch(base + requested.pathname + requested.search, options)
}

await withCollector(31, async (file) => {
  const legacy = await fetch(base + '/catalog?after=1').then((r) => r.json())
  assert.equal(legacy.first, 3)
  assert.equal(legacy.last, 33)
  assert.equal(legacy.events.length, 10)
  const store = openStore(file)
  const checks = []
  try {
    store.record('逛丢', [offer(1)], expired, null, 1)
    store.save('g1', null, null)
    const interrupted = synchronizer(store, (input, options) => {
      checks.push(new URL(input).searchParams.get('after'))
      if (checks.length === 2) throw Error('测试中断第二页')
      return connect(input, options)
    })
    await assert.rejects(interrupted(), /测试中断第二页/)
    assert.deepEqual(checks, ['1', '32'])
    assert.equal(store.sync().cursor, 32)
    assert.equal(store.get('g2'), undefined)
    assert.equal(store.state().notices.filter((n) => n.title === '云端历史有缺口').length, 1)
  } finally {
    store.close()
  }
  const resumed = openStore(file)
  try {
    const sync = synchronizer(resumed, connect)
    assert.deepEqual(await sync(), { count: 1, gap: false })
    assert.equal(resumed.sync().cursor, 33)
    assert.equal(resumed.state().items.length, 32)
    assert.deepEqual(await sync(), { count: 0, gap: false })
    assert.equal(resumed.state().tracking.length, 1)
    assert.equal(resumed.state().notices.length, 1)
    assert.equal(resumed.state().alarms.length, 0)
  } finally {
    resumed.close()
  }
})

await withCollector(0, async (file) => {
  const existing = openStore(file)
  const fresh = openStore(':memory:')
  try {
    const data = await fetch(base + '/catalog?after=1').then((r) => r.json())
    assert.deepEqual(
      { first: data.first, last: data.last, expiredThrough: data.expiredThrough },
      { first: null, last: 2, expiredThrough: 2 },
    )
    existing.record('逛丢', [offer(1)], expired, null, 1)
    const sync = synchronizer(existing, connect)
    assert.deepEqual(await sync(), { count: 0, gap: true })
    assert.deepEqual(await sync(), { count: 0, gap: false })
    assert.equal(existing.state().notices.length, 1)
    assert.equal(existing.sync().cursor, 1)
    assert.deepEqual(await synchronizer(fresh, connect)(), { count: 0, gap: false })
  } finally {
    existing.close()
    fresh.close()
  }
})
const slow = openStore(':memory:')
try {
  const sync = synchronizer(slow, async (input) => {
    const after = Number(new URL(input).searchParams.get('after'))
    return globalThis.Response.json({
      first: 1,
      last: 310,
      events: after < 310 ? [{ seq: after + 1, created: now, source: '逛丢', items: [] }] : [],
    })
  })
  assert.deepEqual(await sync(), { count: 0, gap: false })
  assert.equal(slow.sync().cursor, 310)
} finally {
  slow.close()
}
console.log('30-day pruning, empty catalogue, interrupted pagination and durable gap notices verified')
