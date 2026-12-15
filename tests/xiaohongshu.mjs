import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = '4984'
const base = 'http://127.0.0.1:' + port
const sku = '64cb5fc5f7e7660001fd8ff8'
const url = 'https://www.xiaohongshu.com/goods-detail/' + sku
const original = url + '?xhsshare=WeixinSession'
const removed = 'https://www.xiaohongshu.com/goods-detail/64a64dfa1d113d000143b8ea'
const book = 'https://www.xiaohongshu.com/goods-detail/6aa35e79f5fcb10001ae61dd'
const id = 'r' + sku
const feed = () => fetch(base + '/api/feed').then((response) => response.json())
await mkdir('.local/qa', { recursive: true })
const data = await mkdtemp('.local/qa/rednote-')
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, PORT: port, DATA_DIR: data },
  stdio: 'inherit',
})
let browser
try {
  for (let i = 0; i < 55; i++) {
    if ((await fetch(base + '/api/health').catch(() => null))?.ok) break
    if (i === 54) throw Error('小红书测试服务启动超时')
    await wait(250)
  }
  assert.equal((await feed()).items.filter((row) => row.source === '小红书').length, 0)
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  const input = page.getByLabel('搜索优惠')
  await input.fill('商品分享 ' + original + '。')
  await page.getByRole('button', { name: '读取小红书商品', exact: true }).click()
  const detail = page.getByRole('dialog')
  await detail.getByText(/商城标价 ¥22 · 券后参考 ¥20 · 商家券｜满10减2/).waitFor({ timeout: 20000 })
  await detail.getByText(/规格 红边大菱形.*小皙家的店/).waitFor()
  const officialLink = detail.getByRole('link', { name: '官方商品页' })
  assert.equal(await officialLink.getAttribute('href'), original)
  const [official] = await Promise.all([page.waitForEvent('popup'), officialLink.click()])
  await official.waitForURL((u) => u.pathname === '/goods-detail/' + sku, {
    waitUntil: 'domcontentloaded',
    timeout: 20000,
  })
  await official.getByText('红边大菱形(现货现发)', { exact: true }).first().waitFor({ timeout: 20000 })
  const prices = await official.locator('.price-left').first().innerText()
  assert.match(prices, /券后价/)
  assert.match(prices, /20/)
  assert.match(prices, /22/)
  await official.close()
  await detail.getByRole('button', { name: '加入我的关注' }).click()
  await detail.waitFor({ state: 'hidden' })
  let tracked
  for (let i = 0; i < 40; i++) {
    tracked = (await feed()).tracking.find((row) => row.id === id)
    if (tracked?.note === '已回查同规格商城标价') break
    await wait(400)
  }
  assert.equal(tracked?.product, original)
  assert.equal(tracked?.note, '已回查同规格商城标价')
  const history = await fetch(base + '/api/history/' + id).then((r) => r.json())
  assert.ok(history.length >= 2)
  assert.ok(history.every((point) => point.price === 2200))

  await input.fill(book)
  await input.press('Enter')
  await detail.getByText(/商城标价 ¥88 · 单一规格/).waitFor({ timeout: 20000 })
  await detail.getByRole('button', { name: '关闭', exact: true }).click()
  await wait(2100)
  await input.fill(removed)
  const missing = page.waitForResponse((r) => r.url().endsWith('/api/articles/import'))
  await input.press('Enter')
  const result = await missing
  assert.equal(result.status(), 422)
  assert.match((await result.json()).error, /当前无普通在售报价/)
  assert.equal((await feed()).items.filter((row) => row.source === '小红书').length, 2)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.deepEqual(errors, [])
  console.log(
    'RedNote direct import, exact variant, public coupon, original item, local watch and withdrawn listing verified',
    id,
    history.length,
  )
} finally {
  await browser?.close()
  server.kill()
}
