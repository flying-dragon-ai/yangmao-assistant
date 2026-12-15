import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const port = 4986
const base = 'http://127.0.0.1:' + port
await mkdir('.local/qa', { recursive: true })
const root = resolve(await mkdtemp('.local/qa/retention-browser-'))
const child = spawn(process.execPath, ['dist/server.cjs'], {
  env: { ...process.env, PORT: String(port), DATA_DIR: root, PORTABLE: '0' },
  stdio: 'inherit',
  windowsHide: true,
})
const health = () =>
  fetch(base + '/api/health')
    .then((r) => r.ok)
    .catch(() => false)
for (let attempt = 0; attempt < 40 && !(await health()); attempt++) await wait(250)
let browser
try {
  assert.equal(await health(), true)
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(base)
  await page.getByRole('button', { name: '打开菜单' }).click()
  await page.getByRole('button', { name: '账号管理', exact: true }).click()
  await page.getByLabel('账号别名').fill('验收账号')
  await page.getByRole('button', { name: '添加账号', exact: true }).click()
  await page.getByText('账号截图', { exact: true }).click()
  const mockImage = await browser.newPage({ viewport: { width: 400, height: 180 } })
  await mockImage.setContent('<h1>本机截图演示数据</h1><p>单元和端到端测试</p>')
  const buffer = await mockImage.screenshot()
  await mockImage.close()
  const file = page.getByLabel('选取截图')
  await file.setInputFiles({ name: 'test-evidence.png', mimeType: 'image/png', buffer })
  await page.getByAltText('待保存的截图').waitFor()
  await page.getByRole('button', { name: '取消选取', exact: true }).click()
  assert.equal(await page.getByRole('link', { name: /查看 .*截图/ }).count(), 0)
  await file.setInputFiles({ name: 'test-evidence.png', mimeType: 'image/png', buffer })
  await page.getByRole('button', { name: '保存截图', exact: true }).click()
  await page.getByText('截图已保存', { exact: true }).waitFor()
  const url = await page.getByRole('link', { name: /查看 .*截图/ }).getAttribute('href')
  assert.equal((await fetch(base + url)).headers.get('content-type'), 'image/png')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.getByRole('button', { name: '打开菜单' }).click()
  await page.getByRole('button', { name: '系统设置', exact: true }).click()
  page.once('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: '清除全部账号截图' }).click()
  await page.getByText('已清除本机账号截图', { exact: true }).waitFor()
  assert.equal((await fetch(base + url)).status, 404)
  console.log('Account screenshot preview, opt-in save and immediate local clear verified')
} finally {
  if (browser) await browser.close()
  child.kill()
}
