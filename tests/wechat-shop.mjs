import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = '4986'
const base = 'http://127.0.0.1:' + port
const available = 'https://store.weixin.qq.com/shop/a/DXaqdB1iBmYfGcH'
const removed = 'https://store.weixin.qq.com/shop/a/JONOeFj8eMrHwPj'
const invalid = 'https://store.weixin.qq.com/shop/a/aZcJxBmsAw3BI6C'
await mkdir('.local/qa', { recursive: true })
const data = await mkdtemp('.local/qa/wechat-shop-')
const service = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, PORT: port, DATA_DIR: data, YANGMAO_WECHAT_SHOP_ACCESS_TOKEN: '' },
  stdio: 'inherit',
})
let browser
try {
  for (let i = 0; i < 40; i++) {
    if ((await fetch(base + '/api/health').catch(() => null))?.ok) break
    if (i === 39) throw Error('微信小店测试服务启动超时')
    await wait(250)
  }
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'zh-CN' })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: {
        async writeText(text) {
          document.documentElement.dataset.copied = text
        },
      },
    })
  })
  await page.goto(base)
  const preview = page.getByRole('region', { name: '微信小店商品' })
  const input = page.getByLabel('搜索优惠')
  await input.fill('商品分享 ' + available + '。')
  await input.press('Enter')
  await preview.getByRole('heading', { name: /星际猎人.*官方设定集/ }).waitFor({ timeout: 20000 })
  await preview.getByText('店铺 · 天闻角川').waitFor()
  await preview.getByRole('button', { name: '复制微信商品口令' }).click()
  await preview.getByRole('status').getByText('已复制商品口令').waitFor()
  assert.match(await page.locator('html').getAttribute('data-copied'), /^#微信小店:\/\/天闻角川\/[\w]+$/)
  const jump = preview.getByRole('link', { name: '打开微信小店官方页' })
  assert.equal(await jump.getAttribute('href'), available)
  const [official] = await Promise.all([page.waitForEvent('popup'), jump.click()])
  await official.waitForURL(available, { waitUntil: 'domcontentloaded', timeout: 20000 })
  await official.getByText('复制商品链接', { exact: true }).first().waitFor({ timeout: 20000 })
  await official.close()
  await wait(1100)
  await input.fill(removed)
  await page.getByRole('button', { name: '查看微信小店商品', exact: true }).click()
  await preview.getByText('微信小店标记为商品已下架。').waitFor({ timeout: 20000 })
  assert.equal(await preview.getByRole('button', { name: /复制/ }).count(), 0)
  await wait(1100)
  await input.fill(invalid)
  await input.press('Enter')
  await preview.getByText('微信小店标记为商品链接无效。').waitFor({ timeout: 20000 })
  assert.equal(await preview.getByRole('link', { name: '打开微信小店官方页' }).getAttribute('href'), invalid)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  assert.deepEqual(errors, [])
  console.log(
    'WeChat Shop real public share, copy action, official handoff, removed and invalid states passed',
  )
} finally {
  await browser?.close()
  service.kill()
}
