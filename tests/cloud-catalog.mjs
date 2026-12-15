import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { catalogSources as sources, sourcePrefixes } from '../src/model.ts'

const base = 'http://127.0.0.1:17393'
const active = await fetch(base + '/health', { signal: globalThis.AbortSignal.timeout(1000) })
  .then(() => true)
  .catch(() => false)
assert.equal(active, false, '测试端口已被占用')
mkdirSync('.local/qa', { recursive: true })
const directory = mkdtempSync(resolve('.local/qa/cloud-compat-'))
const db = new DatabaseSync(join(directory, 'catalog.sqlite'))
db.exec(
  'CREATE TABLE events(seq INTEGER PRIMARY KEY AUTOINCREMENT,created INTEGER NOT NULL,source TEXT NOT NULL,items TEXT NOT NULL); CREATE TABLE logs(source TEXT PRIMARY KEY,checked INTEGER,found INTEGER,status TEXT)',
)
const now = Date.now()
for (const source of sources) {
  db.prepare('INSERT INTO logs VALUES(?,?,?,?)').run(source, now, 1, 'ok')
  db.prepare('INSERT INTO events(created,source,items) VALUES(?,?,?)').run(now, source, '[]')
}
db.close()
const child = spawn(process.execPath, ['dist/collector.cjs'], {
  env: { ...process.env, PORT: '17393', DATA_DIR: directory, COLLECTOR_CONTAINER: '0' },
  stdio: 'inherit',
  windowsHide: true,
})
try {
  for (let i = 0; i < 60; i++) {
    const ok = await fetch(base + '/health', { signal: globalThis.AbortSignal.timeout(900) })
      .then((r) => r.ok)
      .catch(() => false)
    if (ok) break
    if (i === 59) throw Error('测试采集服务未能启动')
    await sleep(250)
  }
  const old = await fetch(base + '/catalog?after=0').then((r) => r.json())
  assert.deepEqual(
    old.events.map((item) => item.source),
    ['什么值得买', '逛丢'],
  )
  assert.equal(old.last, sources.length)
  const recent = await fetch(
    base + '/catalog?after=0&sources=' + sources.map((source) => sourcePrefixes[source]).join(''),
  ).then((r) => r.json())
  assert.deepEqual(
    recent.events.map((item) => item.source),
    [...sources],
  )
  const ch = await fetch(base + '/catalog?after=0&sources=hd').then((r) => r.json())
  assert.deepEqual(
    ch.events.map((item) => item.source),
    ['华为商城', '当当'],
  )
  assert.equal((await fetch(base + '/catalog?after=0&sources=h1')).status, 404)
  assert.equal((await fetch(base + '/catalog?after=0&sources=r')).status, 404)
  console.log('Catalogue negotiation and legacy sequence verified')
} finally {
  child.kill()
}
