import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const base = process.env.BASE_URL
assert.ok(base, '请设置 BASE_URL，指向使用独立测试数据库的生产构建')
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  await page.goto(base)
  const menu = page.getByRole('button', { name: '打开菜单' })
  if (await menu.isVisible()) await menu.click()
  await page.getByRole('button', { name: '含券优惠', exact: true }).click()
  const section = page.getByRole('region', { name: '美团外卖活动' })
  const rules = section.getByRole('article').filter({ hasText: '大牌咖啡' })
  await rules
    .getByText(/搜索.*每日大咖/)
    .last()
    .waitFor()
  assert.equal(await section.getByText(/半价周末外卖/).count(), 0)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  const [official] = await Promise.all([
    page.context().waitForEvent('page'),
    rules.getByRole('link', { name: '查看官方活动规则' }).click(),
  ])
  await official.waitForURL('https://source.meituan.com/food-delivery/daily-bigcoffee-5zhe')
  await official.getByRole('heading', { level: 1, name: /美团外卖大牌咖啡/ }).waitFor()
  const data = await fetch(base + '/api/campaigns/meituan').then((response) => response.json())
  assert.equal(data.status, 'ready')
  assert.ok(data.campaigns.some((item) => item.end === '2026-12-31'))
  assert.ok(data.campaigns.every((item) => !('price' in item)))
  console.log(
    'Meituan live mobile campaign, date filtering and official rules verified',
    data.campaigns.length,
  )
} finally {
  await browser.close()
}
