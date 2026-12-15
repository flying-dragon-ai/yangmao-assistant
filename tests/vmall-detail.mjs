import assert from 'node:assert/strict'
import { URL } from 'node:url'
import { chromium } from 'playwright'
import { setTimeout as wait } from 'node:timers/promises'

const base = process.env.BASE_URL
assert.ok(base, '请在独立测试库启动生产构建后设置 BASE_URL')
const product = '10086876262582'
const sku = '3102010033902'
const id = 'h' + product + '-' + sku
const url = 'https://www.vmall.com/product/comdetail/index.html?prdId=' + product + '&sbomCode=' + sku
const state = () => fetch(base + '/api/feed').then((response) => response.json())
for (let attempt = 0; attempt < 80; attempt++) {
  const current = await state()
  if (!current.busy && current.runs.some((run) => run.source === '华为商城' && run.found > 0)) break
  if (attempt === 79) throw Error('本机未取得华为首页目录')
  await wait(400)
}
assert.equal(
  (await state()).items.some((item) => item.id === id),
  false,
  '验收规格应来自详情导入',
)
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByLabel('搜索优惠').fill(url)
  await page.getByLabel('搜索优惠').press('Enter')
  const detail = page.getByRole('dialog')
  await detail.getByText(/商城标价 ¥249 · 规格 .*晨曦黄/).waitFor({ timeout: 30000 })
  const link = detail.getByRole('link', { name: '官方商品页' })
  const [official] = await Promise.all([page.context().waitForEvent('page'), link.click()])
  await official
    .getByText(/已选：晨曦黄/)
    .first()
    .waitFor({ timeout: 25000 })
  const landed = new URL(official.url())
  assert.equal(landed.searchParams.get('prdId'), product)
  assert.equal(landed.searchParams.get('sbomCode'), sku)
  await official.close()
  await detail.getByRole('button', { name: '加入我的关注' }).click()
  let tracked
  for (let attempt = 0; attempt < 70; attempt++) {
    tracked = (await state()).tracking.find((row) => row.id === id)
    if (tracked?.note === '已回查同规格商城标价') break
    await wait(400)
  }
  assert.equal(tracked?.product, url)
  assert.equal(tracked?.note, '已回查同规格商城标价')
  const history = await fetch(base + '/api/history/' + id).then((res) => res.json())
  assert.ok(history.length >= 2)
  assert.ok(history.every((point) => point.price === 24900))
  console.log('Vmall detail-only SKU import, official jump and live recheck verified', id, history.length)
} finally {
  await browser.close()
}
