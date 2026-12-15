import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = 4982
const base = 'http://127.0.0.1:' + port
const dangdang = 'https://product.dangdang.com/30129856.html'
const special = 'https://book.kongfz.com/569401/10747563744/'
const xinhua = 'https://item.xhsd.com/items/1010000103261680'
const used = 'https://book.kongfz.com/515017/7196469442/'
const xinhuaAnotherEdition = 'https://item.xhsd.com/items/1010000101274876'
await mkdir('.local/qa', { recursive: true })
const data = await mkdtemp('.local/qa/books-')
const server = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, PORT: String(port), DATA_DIR: data },
  stdio: 'inherit',
})
let browser

try {
  for (let i = 0; i < 40; i++) {
    const health = await fetch(base + '/api/health').catch(() => null)
    if (health?.ok) break
    if (i === 39) throw Error('比价测试服务启动超时')
    await wait(250)
  }
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(base)
  await page.getByRole('button', { name: '打开菜单' }).click()
  await page.getByRole('button', { name: '我的关注', exact: true }).click()
  const tools = page.locator('details').filter({ hasText: '图书按 ISBN 比价' })
  await tools.locator('summary').click()

  async function compare(left, right, message) {
    await tools.getByLabel('商品链接 1', { exact: true }).fill(left)
    await tools.getByLabel('商品链接 2', { exact: true }).fill(right)
    await tools.getByRole('button', { name: '核对版本和报价' }).click()
    await tools.getByText(message, { exact: true }).waitFor({ timeout: 15000 })
    const prices = await tools.getByText(/公开标价 ¥/).allTextContents()
    assert.equal(prices.length, 2)
    const original = tools.getByRole('link', { name: '打开原商品' })
    assert.deepEqual(await original.evaluateAll((links) => links.map((link) => link.href)), [left, right])
    return { original, prices }
  }

  const liveDifferent = await compare(xinhuaAnotherEdition, used, '版本不同 · ISBN 不同')
  assert.equal(await tools.getByText(/标价最低/).count(), 0)
  console.log('different editions', liveDifferent.prices)

  const secondhand = await compare(xinhua, used, '同 ISBN · 成色不同，报价分别展示')
  assert.equal(await tools.getByText(/9787506365437/).count(), 2)
  assert.equal(await tools.getByText(/标价最低/).count(), 0)
  for (const [index, link, title] of [
    [0, xinhua, '活着/余华作品'],
    [1, used, '活着'],
  ]) {
    const popupEvent = page.waitForEvent('popup')
    await secondhand.original.nth(index).click()
    const popup = await popupEvent
    await popup.getByRole('heading', { name: title, exact: true }).first().waitFor()
    assert.equal(popup.url(), link)
    await popup.close()
  }
  console.log('condition mismatch', secondhand.prices)

  await tools.getByLabel('商品链接 1', { exact: true }).fill(dangdang)
  await tools.getByLabel('商品链接 2', { exact: true }).fill(special)
  await tools.getByRole('button', { name: '核对版本和报价' }).click()
  await tools.getByText(/待核对 · 涉及签名|比价未完成/).waitFor({ timeout: 15000 })
  assert.ok((await tools.getByText(/9787580813589/).count()) >= 1)
  assert.equal(await tools.getByText(/标价最低/).count(), 0)
  console.log('signed edition or blocked access', await tools.getByRole('status').innerText())

  if (process.env.TEST_BOOK_MATCH_LEFT && process.env.TEST_BOOK_MATCH_RIGHT) {
    const matching = await compare(
      process.env.TEST_BOOK_MATCH_LEFT,
      process.env.TEST_BOOK_MATCH_RIGHT,
      '同一版本 · 装帧和新书成色一致',
    )
    assert.ok(matching.prices.some((line) => line.includes('标价最低')))
    console.log('same edition', matching.prices)
  }

  assert.deepEqual(errors, [])
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await compare(xinhua, used, '同 ISBN · 成色不同，报价分别展示')
  await page.evaluate(() => document.documentElement.scrollTo(0, 0))
  await page.screenshot({ path: data + '/books-mobile.png', fullPage: true })
  console.log('book comparison verified', data)
} finally {
  await browser?.close()
  server.kill()
}
