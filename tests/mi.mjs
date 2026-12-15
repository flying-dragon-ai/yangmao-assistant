import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL || 'http://127.0.0.1:3787'
const id = process.argv[2] || 'm25971'
const feed = await fetch(base + '/api/feed').then((r) => r.json())
const item = feed.items.find((i) => i.id === id && i.source === '小米商城')
assert.ok(item, '本机尚未收录该小米商品')
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(item.url)
  await page.locator('article.card .detailButton').first().click()
  const a = page.getByRole('dialog').getByRole('link', { name: '官方商品页' })
  assert.equal(await a.getAttribute('href'), item.url)
  const [store] = await Promise.all([page.context().waitForEvent('page'), a.click()])
  const heading = store.getByRole('heading', { name: item.title, exact: true }).first()
  await heading.waitFor({ timeout: 25000 })
  const url = new URL(store.url())
  assert.equal(url.origin, 'https://www.mi.com')
  assert.equal(url.searchParams.get('product_id'), id.slice(1))
  console.log('Official product title and ID verified', item.title, id, item.offer)
} finally {
  await browser.close()
}
