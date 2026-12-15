import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL
assert.ok(base, '请设置 BASE_URL，指向使用独立测试数据库启动的实例')
const feed = await fetch(base + '/api/feed').then((r) => r.json())
const items = feed.items.filter((i) => i.source === '苏宁易购')
const item = items.find((row) => row.id === (process.argv[2] || 's0000000000-12415673222')) ?? items[0]
assert.ok(item, '本机尚未收录苏宁易购上海报价')
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(item.url)
  await page.locator('article.card .detailButton').first().click()
  const detail = page.getByRole('dialog')
  await detail.getByText('上海公开报价', { exact: true }).waitFor()
  const link = detail.getByRole('link', { name: '官方商品页' })
  assert.equal(await link.getAttribute('href'), item.url)
  const [remote] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await remote.waitForURL(/suning\.com\//, { timeout: 20000 })
  await remote.waitForLoadState('domcontentloaded')
  const login = await remote
    .waitForURL(/passport\.suning\.com\//, { timeout: 8000 })
    .then(() => true)
    .catch(() => false)
  const final = new URL(remote.url())
  if (login) {
    const service = new URL(final.searchParams.get('service'))
    assert.equal(service.hostname, 'loginst.suning.com')
    assert.equal(decodeURIComponent(service.searchParams.get('targetUrl')), item.url)
  } else {
    assert.equal(final.origin + final.pathname, item.url)
    await remote.getByText(item.title, { exact: true }).first().waitFor({ timeout: 20000 })
  }

  await detail.getByRole('button', { name: '加入我的关注' }).click()
  const tracked = await fetch(base + '/api/feed').then((r) => r.json())
  assert.equal(tracked.tracking.find((row) => row.id === item.id)?.product, item.url)
  const history = await fetch(base + '/api/history/' + item.id).then((r) => r.json())
  assert.ok(history.some((point) => point.price === item.price))
  console.log('Suning official entry and tracking verified', item.id, item.offer, final.hostname)
} finally {
  await browser.close()
}
