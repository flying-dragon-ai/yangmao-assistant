// Read-only smoke test on an already running local instance. No credentials, checkout or retries.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { URL } from 'node:url'
const base = 'http://127.0.0.1:3787'
const id = process.argv[2]
if (!/^g\d+$/.test(id || '')) throw Error('传入本机已收录的逛丢条目标识，例如 g31126531')
const feed = await fetch(base + '/api/feed').then((r) => r.json())
const item = feed.items.find((x) => x.id === id && x.platform === '京东')
if (!item) throw Error('本机列表中没有此条京东优惠')
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(item.url)
  await page.locator('article.card .detailButton').first().click()
  const modal = page.getByRole('dialog')
  assert.equal(await modal.getByText('查看原文', { exact: true }).getAttribute('href'), item.url)
  console.log('来源', item.url, item.title, item.price / 100)
  await modal.getByRole('button', { name: '从推广链接定位原商品' }).click()
  const original = modal.getByRole('link', { name: '打开原商品' })
  const url = await original.getAttribute('href', { timeout: 16000 })
  assert.match(url, /^https:\/\/item(?:\.m)?\.jd\.com\/(?:product\/)?\d+\.html/)
  console.log('商品地址', url)
  const [shop] = await Promise.all([page.context().waitForEvent('page'), original.click()])
  await shop.waitForLoadState('domcontentloaded', { timeout: 15000 }).catch(() => {})
  await shop.waitForTimeout(3500)
  const host = new URL(shop.url()).hostname
  console.log('实际到达', host, (await shop.title()).slice(0, 80))
  if (!['item.jd.com', 'item.m.jd.com'].includes(host) || !shop.url().startsWith(url.split('?')[0])) {
    console.log('未到达预期商品，停止验证')
    process.exitCode = 2
  } else {
    const title = await shop
      .locator('.sku-name, h1')
      .first()
      .innerText({ timeout: 3000 })
      .catch(() => '')
    console.log('网页标题字段', title.trim().slice(0, 100) || '未取到，停止验证')
    if (!title.trim()) process.exitCode = 2
  }
} finally {
  await browser.close()
}
