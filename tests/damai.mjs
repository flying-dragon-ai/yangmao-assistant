import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = '4985'
const base = 'http://127.0.0.1:' + port
const code = '1106125774331'
const id = 'a' + code
const mobile = 'https://m.damai.cn/shows/item.html?itemId=' + code
const desktop = 'https://detail.damai.cn/item.htm?id=' + code
const feed = () => fetch(base + '/api/feed').then((res) => res.json())
await mkdir('.local/qa', { recursive: true })
const data = await mkdtemp('.local/qa/damai-')
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, PORT: port, DATA_DIR: data },
  stdio: 'inherit',
})
let browser
try {
  let catalogue
  for (let i = 0; i < 125; i++) {
    const state = await feed().catch(() => null)
    catalogue = state?.items.filter((row) => row.source === '大麦')
    if (catalogue?.length) break
    await wait(400)
  }
  assert.ok(
    catalogue?.some((row) => row.offer.includes(' · 北京 · ')),
    '应收录北京演出',
  )
  assert.ok(
    catalogue?.some((row) => row.offer.includes(' · 上海 · ')),
    '应收录上海演出',
  )
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.goto(base)
  await page.getByRole('button', { name: '演出娱乐', exact: true }).click()
  await page.getByLabel('来源', { exact: true }).selectOption('大麦')
  await page.locator('article.card').first().waitFor()
  const search = page.getByLabel('搜索优惠')
  await search.fill(desktop)
  await search.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: /边城/ }).waitFor()
  await dialog.getByText(/演出公开起价 ¥180（区间 ¥180–¥680）/).waitFor()
  assert.equal(await dialog.getByLabel('目标到手价（可选）').count(), 0)
  await dialog.getByRole('button', { name: '查看场次优惠' }).click()
  await dialog.getByText(/2027-01-29.*满4件打8\.30折/).waitFor()
  const jump = dialog.getByRole('link', { name: '官方演出页' })
  assert.equal(await jump.getAttribute('href'), mobile)
  const [remote] = await Promise.all([page.waitForEvent('popup'), jump.click()])
  await remote.waitForURL(mobile, { timeout: 20000 })
  await remote.getByText('【北京】音乐剧《边城》', { exact: true }).first().waitFor({ timeout: 22000 })
  const official = await remote.locator('body').innerText()
  assert.match(official, /天桥艺术中心-大剧场/)
  assert.match(official, /180[\s\S]{0,30}680/)
  await remote.close()
  await dialog.getByRole('button', { name: '加入我的关注' }).click()
  await dialog.waitFor({ state: 'hidden' })
  let tracking
  for (let i = 0; i < 35; i++) {
    tracking = (await feed()).tracking.find((row) => row.id === id)
    if (tracking?.note === '已回查演出公开报价') break
    await wait(400)
  }
  assert.equal(tracking?.note, '已回查演出公开报价')
  assert.equal(tracking?.product, mobile)
  assert.equal(tracking?.target, null)
  const history = await fetch(base + '/api/history/' + id).then((res) => res.json())
  assert.ok(history.length >= 2)
  assert.ok(history.every((point) => point.price === 18000))
  assert.deepEqual(errors, [])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  console.log(
    'Damai catalogue, mobile listing, conditional discounts and tracked history verified',
    catalogue.length,
    id,
    history.length,
  )
} finally {
  await browser?.close()
  server.kill()
}
