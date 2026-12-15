import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL
assert.ok(base, '请设置使用独立测试库的 BASE_URL')
const feed = async () => fetch(base + '/api/feed').then((r) => r.json())
const state = await feed()
const offer = state.items.find((row) => row.source === '逛丢' && row.platform === '唯品会' && row.buy)
assert.ok(offer, '测试库中没有可定位的唯品会优惠')
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(offer.url)
  await page.locator('article.card .detailButton').first().click()
  const dialog = page.getByRole('dialog')
  const original = dialog.getByRole('link', { name: '去商城 · 推广链接' })
  assert.equal(await original.getAttribute('href'), offer.buy)
  await dialog.getByRole('button', { name: '从推广链接定位原商品' }).click()
  const link = dialog.getByRole('link', { name: '打开原商品' })
  await link.waitFor()
  const product = await link.getAttribute('href')
  assert.match(product, /^https:\/\/(?:detail\.vip\.com\/detail|m\.vip\.com\/product)-\d+-\d+\.html$/)
  const [remote] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await remote.waitForLoadState('domcontentloaded')
  const login = await remote
    .waitForURL((u) => ['passport.vip.com', 'mlogin.vip.com'].includes(u.hostname), { timeout: 9000 })
    .then(() => true)
    .catch(() => false)
  const final = new URL(remote.url())
  if (!login) assert.equal(final.origin + final.pathname, product)
  await dialog.getByRole('button', { name: '填入关注设置' }).click()
  await dialog.getByRole('button', { name: '加入我的关注' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal((await feed()).tracking.find((row) => row.id === offer.id)?.product, product)
  const history = await fetch(base + '/api/history/' + offer.id).then((r) => r.json())
  assert.ok(history.some((point) => point.price === offer.price))
  console.log('Vipshop linked and followed', offer.id, offer.price, product, final.hostname)
} finally {
  await browser.close()
}
