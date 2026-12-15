import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createApp } from '../server/api.ts'

const product = 'https://item.jd.com/100255873567.html'
const base = {
  platform: '京东',
  category: '食品生鲜',
  title: '测试用牛奶 200g×6瓶',
  offer: '已知报价条件',
  image: null,
}
const first = {
  ...base,
  id: 'g1',
  source: '逛丢',
  price: 3990,
  url: 'https://guangdiu.com/detail.php?id=1',
  buy: product,
}
const second = {
  ...base,
  id: 'z1',
  source: '什么值得买',
  price: 3280,
  url: 'https://www.smzdm.com/p/1/',
  buy: 'https://go.smzdm.com/example',
}
const nearby = { ...first, id: 'g2', price: 3860, buy: product.replace('567', '568') }
const { app, store } = createApp(':memory:', { fetcher: async () => [] })
store.record(first.source, [first, nearby], Date.now())
store.record(second.source, [second], Date.now())
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  const address = await app.listen({ host: '127.0.0.1', port: 0 })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(address)
  const cards = page.locator('article.card')
  await cards.first().waitFor()
  assert.equal(await cards.count(), 3)
  await cards.filter({ hasText: '什么值得买' }).locator('.detailButton').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('绑定原商品链接（可选）').fill(product)
  await dialog.getByLabel('已核对这条优惠与链接的商品、店铺、规格和成色一致').check()
  await dialog.getByRole('button', { name: '加入我的关注' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.getByText('2 条同商品报价', { exact: true }).click()
  assert.equal(await cards.count(), 2)
  const group = page.locator('.offer-group')
  assert.equal(await group.locator('li').count(), 2)
  await group.getByRole('button', { name: /逛丢.*39.9/ }).click()
  assert.equal(await dialog.getByRole('link', { name: '查看原文' }).getAttribute('href'), first.url)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await group.getByRole('button', { name: /什么值得买.*32.8/ }).click()
  assert.equal(await dialog.getByRole('link', { name: '查看原文' }).getAttribute('href'), second.url)
  await dialog.getByRole('button', { name: '关闭' }).click()
  await page.getByLabel('来源', { exact: true }).selectOption('什么值得买')
  assert.equal(await cards.count(), 1)
  assert.equal(await page.locator('.offer-group').count(), 0)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(store.history('g1')[0].price, 3990)
  assert.equal(store.history('z1')[0].price, 3280)
  console.log('Exact listing grouping, source drill-down and mobile filtering verified')
} finally {
  await browser.close()
  await app.close()
}
