import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL || 'http://127.0.0.1:3787'
const id = process.argv[2] || 'h10086876262582-3102010033901'
const feed = await fetch(base + '/api/feed').then((r) => r.json())
const item = feed.items.find((i) => i.id === id && i.source === '华为商城')
assert.ok(item, '本机尚未收录该华为商城规格')
const original = new URL(item.url)
const b = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await b.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(item.url)
  await page.locator('article.card .detailButton').first().click()
  const link = page.getByRole('dialog').getByRole('link', { name: '官方商品页' })
  assert.equal(await link.getAttribute('href'), item.url)
  const [remote] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await remote.waitForFunction((title) => document.title === title, item.title, { timeout: 25000 })
  const url = new URL(remote.url())
  assert.ok(['www.vmall.com', 'item.vmall.com'].includes(url.hostname))
  assert.equal(url.searchParams.get('prdId'), original.searchParams.get('prdId'))
  assert.equal(url.searchParams.get('sbomCode'), original.searchParams.get('sbomCode'))
  const price = '¥' + String(item.price / 100)
  if (item.offer.startsWith('商城标价'))
    await remote.getByText(price, { exact: true }).first().waitFor({ timeout: 15000 })
  console.log('Official title and SKU verified', item.title, id, item.offer)
} finally {
  await b.close()
}
