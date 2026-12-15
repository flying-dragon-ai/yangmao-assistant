import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL || 'http://127.0.0.1:3787'
const id = process.argv[2] || 'd30129856'
const feed = await fetch(base + '/api/feed').then((r) => r.json())
const book = feed.items.find((i) => i.id === id && i.source === '当当')
assert.ok(book, '本机尚未收录该当当图书')
const b = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await b.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(book.url)
  await page.locator('article.card .detailButton').first().click()
  const link = page.getByRole('dialog').getByRole('link', { name: '官方商品页' })
  assert.equal(await link.getAttribute('href'), book.url)
  const [remote] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await remote.waitForFunction(
    (title) => document.querySelector('h1')?.textContent?.includes(title),
    book.title,
    { timeout: 25000 },
  )
  const url = new URL(remote.url())
  assert.equal(url.hostname, 'product.dangdang.com')
  assert.equal(url.pathname, '/' + id.slice(1) + '.html')
  const amount = await remote
    .locator('#dd-price')
    .innerText({ timeout: 10000 })
    .catch(() => '暂无公开标价')
  console.log(
    'Official book verified',
    book.title,
    id,
    'catalogue',
    book.offer,
    'product page',
    amount.trim(),
  )
} finally {
  await b.close()
}
