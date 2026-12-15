import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { dateInChina } from '../src/savings.ts'
const base = 'http://127.0.0.1:3787/api/'
mkdirSync('.local/qa', { recursive: true })
const root = mkdtempSync(resolve('.local/qa/package-'))
await promisify(execFile)(
  'python',
  ['-m', 'zipfile', '-e', resolve('release/羊毛助手-Windows-x64.zip'), root],
  { windowsHide: true },
)
const launch = async (cmd) =>
  promisify(execFile)(resolve(root, '羊毛助手', cmd + '羊毛助手.exe'), [], {
    windowsHide: true,
    timeout: 40000,
    env: { ...process.env, YM_NO_BROWSER: '1' },
  })
const healthy = async () =>
  fetch(base + 'health')
    .then((r) => r.ok)
    .catch(() => false)
if (await healthy()) throw Error('端口已被使用，测试未启动任何服务')
const logs = resolve(root, '羊毛助手', 'logs')
const yesterday = dateInChina(Date.now() - 86400000)
const today = dateInChina(Date.now())
const recentLog = resolve(logs, 'app-' + yesterday + '.log')
const todayLog = resolve(logs, 'app-' + today + '.log')
const oldLog = resolve(logs, 'app-2000-01-01.log')
const oldLauncher = resolve(logs, 'launcher-2000-01-01.log')
const legacyLog = resolve(logs, 'app.log')
for (const file of [recentLog, oldLog, oldLauncher, legacyLog]) writeFileSync(file, '验收日志')
const expired = new Date(Date.now() - 15 * 86400000)
utimesSync(legacyLog, expired, expired)
await launch('启动')
try {
  assert.ok(await healthy())
  assert.equal(existsSync(recentLog), true)
  for (const file of [oldLog, oldLauncher, legacyLog]) assert.equal(existsSync(file), false)
  assert.match(readFileSync(todayLog, 'utf8'), /羊毛助手.*127\.0\.0\.1:3787/)
  const sync = async () =>
    fetch(base + 'sync', { method: 'POST', headers: { 'X-Yangmao': 'local' } }).then((r) => r.json())
  if (process.env.TEST_TUNNEL) {
    const first = await sync(),
      second = await sync()
    console.log('public sync', first, second)
    assert.ok(first.count > 0)
    assert.equal(second.count, 0)
  }
  let data
  for (let i = 0; i < 40; i++) {
    data = await fetch(base + 'feed').then((r) => r.json())
    if (!data.busy) break
    await delay(600)
  }
  console.log('first launch', data.items.length, data.sync)
  assert.ok(data.items.length > 0)
  const alarm = { deal: data.items[0].id, due: Date.now() + 4500 }
  const res = await fetch(base + 'alarms', {
    method: 'POST',
    headers: { 'X-Yangmao': 'local', 'Content-Type': 'application/json' },
    body: JSON.stringify(alarm),
  })
  assert.ok(res.ok)
  await delay(5100)
  const notified = await fetch(base + 'feed').then((r) => r.json())
  assert.equal(notified.alarms[0].state, 'sent')
  assert.ok(notified.notices.some((n) => n.deal === alarm.deal && n.title === '开抢时间到了'))
  const coupon = await fetch(base + 'entries', {
    method: 'POST',
    headers: { 'X-Yangmao': 'local', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: '优惠券',
      platform: '京东',
      label: '便携回归券',
      requested: 1000,
      settled: null,
      expires: Date.now() + 3600000,
    }),
  })
  assert.ok(coupon.ok)
  await delay(400)
  const coupons = await fetch(base + 'feed').then((r) => r.json())
  assert.equal(coupons.notices.filter((n) => n.title === '优惠券将到期').length, 1)
  console.log('background reminder delivered')
  await launch('停止')
  assert.equal(await healthy(), false)
  await launch('启动')
  const saved = await fetch(base + 'feed').then((r) => r.json())
  assert.equal(saved.sync.cursor, data.sync.cursor)
  assert.equal(saved.items.length, data.items.length)
  assert.equal(saved.notices.filter((n) => n.title === '开抢时间到了').length, 1)
  assert.equal(saved.notices.filter((n) => n.title === '优惠券将到期').length, 1)
  console.log('restart persisted', saved.items.length)
} finally {
  await launch('停止')
}
assert.equal(await healthy(), false)
console.log('portable stop OK')
