import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { publicWatchHeader, publicWatchPath } from '../src/cloud-watch.ts'

const id = 's0000000000-12415673222'
const base = 'http://127.0.0.1:4990'
const cloud = 'http://127.0.0.1:17392'
const remote = (method = 'GET') =>
  fetch(cloud + publicWatchPath + id, {
    method,
    headers: { [publicWatchHeader]: '1' },
  })
const alive = () =>
  fetch(base + '/api/health')
    .then((res) => res.ok)
    .catch(() => false)
async function until(check, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const result = await check()
    if (result) return result
    await wait(500)
  }
  throw Error('未能在等待时间内获得状态')
}
assert.equal(await alive(), false)
assert.equal((await remote()).status, 404, '测试商品应无现有云端关注')
await mkdir('.local/qa', { recursive: true })
const directory = resolve(await mkdtemp('.local/qa/cloud-watch-live-'))
let child
let browser
let authorized = false
async function boot() {
  child = spawn(process.execPath, ['dist/server.cjs'], {
    env: { ...process.env, PORT: '4990', DATA_DIR: directory },
    stdio: 'inherit',
    windowsHide: true,
  })
  await until(alive)
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const ended = new Promise((done) => child.once('exit', done))
  child.kill()
  await ended
}
try {
  await boot()
  const sync = await fetch(base + '/api/sync', { method: 'POST', headers: { 'X-Yangmao': 'local' } })
  assert.equal(sync.ok, true)
  const feed = () => fetch(base + '/api/feed').then((res) => res.json())
  const item = await until(async () => (await feed()).items.find((row) => row.id === id))
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(item.url)
  await page.locator('article.card .detailButton').first().click()
  await page.getByRole('button', { name: '加入我的关注' }).click()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.locator('article.card .detailButton').first().click()
  assert.equal((await remote()).status, 404, '本机关注默认不上传')
  const enable = page.getByRole('button', { name: '开启云端追踪' })
  await enable.waitFor()
  authorized = true
  await enable.click()
  await until(async () => (await remote()).ok)
  await browser.close()
  browser = undefined
  await stop()
  const offlineSince = Date.now()
  assert.equal(await alive(), false)
  const point = await until(async () => {
    const response = await remote()
    const data = await response.json()
    if (data.error) throw Error(data.error)
    return data.points?.find((row) => row.time > offlineSince)
  }, 90000)
  assert.ok(point.price > 0)
  await boot()
  await until(async () => {
    const history = await fetch(base + '/api/history/' + id).then((res) => res.json())
    return history.some((row) => row.time === point.time && row.price === point.price)
  })
  const previous = (await feed()).items.find((row) => row.id === id)
  assert.equal(previous.id, id)
  const cancel = await fetch(base + '/api/tracking/' + id + '/cloud', {
    method: 'DELETE',
    headers: { 'X-Yangmao': 'local' },
  })
  assert.equal(cancel.ok, true)
  await until(async () => (await remote()).status === 404)
  authorized = false
  const history = await fetch(base + '/api/history/' + id).then((res) => res.json())
  assert.ok(history.some((row) => row.time === point.time))
  console.log(
    'Suning public observation collected while local app stopped, then imported and unsubscribed',
    id,
    point,
  )
} finally {
  if (browser) await browser.close()
  await stop()
  if (authorized) {
    const response = await remote('DELETE')
    assert.equal(response.ok, true, '清理测试商品订阅失败')
  }
}
