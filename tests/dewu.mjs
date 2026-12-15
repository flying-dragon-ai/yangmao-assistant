import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'

const base = process.env.BASE_URL || 'http://127.0.0.1:3787'
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(base)
  const input = page.getByLabel('搜索优惠')
  await input.fill('〖得物〗一件好物 https://dw4.co/t/A/HmkJzPmhZ，点开查看')
  const [preview] = await Promise.all([
    page.waitForResponse((r) => r.url() === base + '/api/dewu/preview'),
    page.getByRole('button', { name: '查看得物商品' }).click(),
  ])
  assert.ok(preview.ok(), await preview.text())
  const card = page.getByRole('region', { name: '得物商品资料' })
  await card.getByText(/Bottega Veneta.*Andiamo/).waitFor()
  await card.getByText(/分享规格 628797897.*741511VCPP32190/).waitFor()
  await card.getByText(/发售价 ¥24500/).waitFor()
  await card.getByText(/尺码售价和费用请在得物 App 核对/).waitFor()
  const official = new URL(await card.getByRole('link', { name: '得物官方商品入口' }).getAttribute('href'))
  assert.equal(official.searchParams.get('spuId'), '5683483')
  assert.equal(official.searchParams.get('skuId'), '628797897')
  assert.equal(official.searchParams.has('fromUserId'), false)
  assert.equal(official.searchParams.has('__sid__'), false)
  assert.equal(await page.getByText('没有匹配的优惠').count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('button', { name: '打开菜单' }).click()
  await page.getByRole('button', { name: '系统设置' }).click()
  await page.getByText('平台覆盖与验收 · 31 个计划平台').click()
  await page.getByText('第 2 批 · 8 个平台', { exact: true }).click()
  const table = page.getByRole('region', { name: '第 2 批验收明细' })
  assert.ok(await table.evaluate((element) => element.scrollWidth > element.clientWidth))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log('Dewu genuine share preview verified', official.pathname, official.searchParams.get('spuId'))
} finally {
  await browser.close()
}
