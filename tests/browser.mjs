import { chromium } from 'playwright'
import { mkdir, mkdtemp } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
const external = process.env.BASE_URL
const base = external || 'http://127.0.0.1:4978'
const output = '.local/qa'
await mkdir(output, { recursive: true })
const state = external ? null : await mkdtemp(output + '/browser-')
const serve = () =>
  spawn(process.execPath, ['dist/server.cjs'], {
    env: { ...process.env, PORT: '4978', DATA_DIR: state },
    stdio: 'inherit',
  })
let child = !external ? serve() : null
async function ready() {
  for (let i = 0; i < 120; i++) {
    const data = await fetch(base + '/api/feed')
      .then((r) => r.json())
      .catch(() => null)
    if (data?.items?.length) return
    if (data?.runs?.length && !data.busy) throw Error(JSON.stringify(data.runs))
    await wait(500)
  }
  throw Error('没有拿到真实优惠数据')
}
const browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
try {
  await ready()
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base)
  const byRole = (name) => page.getByRole('button', { name, exact: true })
  const cards = page.locator('article.card')
  await cards.first().waitFor()
  await page
    .waitForFunction(
      () =>
        Array.from(document.querySelectorAll('article img'))
          .slice(0, 5)
          .every((i) => i.complete),
      null,
      { timeout: 15000 },
    )
    .catch(() => {})
  await page.screenshot({ path: output + '/desktop.png' })
  const count = await cards.count()
  const images = await page
    .locator('article img')
    .evaluateAll((list) => list.filter((i) => i.naturalWidth).length)
  console.log('cards', count, 'loaded images', images)
  assert.ok(images > 0)
  await page.getByLabel('平台', { exact: true }).selectOption('京东')
  await page.waitForTimeout(200)
  assert.ok((await cards.count()) > 0)
  assert.ok((await page.locator('.mall').allTextContents()).every((t) => t === '京东'))
  await cards.first().locator('.detailButton').click()
  await page.getByRole('dialog').waitFor()
  assert.match(await page.getByText('查看原文', { exact: true }).getAttribute('href'), /^https:/)
  if (!external) {
    await page.getByPlaceholder('输入金额，单位为元').fill('83.20')
    await page.getByPlaceholder('粘贴同平台的 HTTPS 商品链接').fill('https://item.jd.com/100000123.html')
    await byRole('加入我的关注').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    const old = child
    await new Promise((resolve) => {
      old.once('exit', resolve)
      old.kill()
    })
    child = serve()
    await ready()
    await page.reload()
    await page.locator('nav button').nth(1).click()
    await page.getByText(/目标 ¥83.2/).waitFor()
    assert.equal(await cards.count(), 1)
    const nav = (i) => page.locator('nav button').nth(i).click()
    await cards.first().locator('.detailButton').click()
    const due = new Date(Date.now() + 600000)
    await page
      .locator('input[type=datetime-local]')
      .fill(new Date(due.getTime() - due.getTimezoneOffset() * 60000).toISOString().slice(0, 16))
    await byRole('设置或更新提醒').click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await nav(4)
    await page.getByText(/等待提醒/).waitFor()
    await byRole('取消').click()
    await page.getByText('尚未设置开抢提醒').waitFor()
    await nav(2)
    await page.getByRole('heading', { name: /含券优惠 ·/ }).waitFor()
    await nav(1)
    await byRole('查看省钱报表').click()
    await page.getByLabel('记录名称').fill('回归测试')
    await page.getByLabel('申请金额（元）').fill('30')
    await page.getByLabel('实际到账（元）').fill('18')
    await byRole('保存记录').click()
    await page.getByText(/已到账 ¥18/).waitFor()
    await nav(6)
    await page.getByLabel('账号别名').fill('本地回归')
    await byRole('添加账号').click()
    await byRole('暂停').click()
    await byRole('恢复').waitFor()
    assert.ok(await byRole('打开平台').isDisabled())
    await byRole('恢复').click()
    await byRole('暂停').waitFor()
    await nav(3)
    await page.getByText('京东逐单价保', { exact: true }).click()
    await page.getByLabel('京东账号', { exact: true }).selectOption({ label: '本地回归' })
    await page.getByLabel('本机订单别名').fill('价保复测训练鞋')
    await page.getByLabel('原订单应付金额（元）').fill('199')
    const deadline = new Date(Date.now() + 2 * 86400000)
    await page
      .getByLabel('平台价保截止时间')
      .fill(new Date(deadline.getTime() - deadline.getTimezoneOffset() * 60000).toISOString().slice(0, 16))
    await byRole('登记价保订单').click()
    await page.getByLabel(/按原订单金额计算的总差额/).fill('30')
    await page.getByLabel('已在京东提交这次差价申请，等待核对平台结果').check()
    await byRole('登记本次申请').click()
    await page.getByText('上一笔结果待核对。核对完成后才能登记下一笔。', { exact: true }).waitFor()
    await page.getByLabel('实际收到（元）').fill('18')
    await page.getByLabel('已核对平台处理结果，此次到账尚未另记台账').check()
    await byRole('保存处理结果').click()
    await page.getByText(/价保已到账 ¥36/).waitFor()
    await nav(1)
    await cards.first().locator('.detailButton').click()
    await page.getByRole('dialog').locator('summary').click()
    await page.locator('.statement select').selectOption({ label: '本地回归' })
    const statement = page.locator('.statement')
    for (const [label, value] of Object.entries({
      店铺: '测试店铺',
      商品规格: '测试规格',
      配送区县: '上海',
      '商品小计（元）': '199',
      '已抵扣优惠（元）': '0',
      '运费（元）': '8',
      '其他费用（元）': '0',
      '平台显示应付（元）': '169',
    }))
      await statement.getByLabel(label).fill(value)
    assert.ok(await byRole('保存手工核算').isDisabled())
    await statement.getByLabel('平台显示应付（元）').fill('207')
    await byRole('保存手工核算').click()
    await page.getByText('已保存手工核算结果').waitFor()
    await statement.getByLabel('商品小计（元）').fill('199')
    await statement.getByLabel('已抵扣优惠（元）').fill('130')
    await statement.getByLabel('运费（元）').fill('8')
    await statement.getByLabel('其他费用（元）').fill('0')
    await statement.getByLabel('平台显示应付（元）').fill('77')
    await statement.getByLabel('我已在平台结算页核对这笔应付金额').check()
    const before = new Date(Date.now() - 6000)
    await statement
      .getByLabel('结算核对时间')
      .fill(new Date(before.getTime() - before.getTimezoneOffset() * 60000).toISOString().slice(0, 19))
    await statement.getByLabel('使用此购买条件判断是否达到 ¥83.2').check()
    await byRole('保存结算复核').click()
    await page.getByText('到手价提醒条件', { exact: true }).waitFor()
    await statement.getByText(/用户核对结算页/).waitFor()
    for (const [label, value] of Object.entries({
      '商品小计（元）': '199',
      '已抵扣优惠（元）': '131',
      '运费（元）': '8',
      '其他费用（元）': '0',
      '平台显示应付（元）': '76',
    }))
      await statement.getByLabel(label).fill(value)
    await statement.getByLabel('我已在平台结算页核对这笔应付金额').check()
    await byRole('保存结算复核').click()
    await statement.getByRole('heading', { name: '同一购买条件的结算记录' }).waitFor()
    await statement.locator('canvas').first().waitFor()
    await byRole('关闭').click()
    await nav(7)
    await page.getByText('平台覆盖与验收 · 31 个计划平台').click()
    const jd = page.getByRole('row', { name: /^京东 / })
    await jd.getByText('已定位 SKU，商品页访问受限', { exact: true }).click()
    await jd.getByText('京东网页 · 2026-12-15', { exact: true }).waitFor()
    await page.getByText('第 2 批 · 8 个平台', { exact: true }).click()
    await page.getByRole('rowheader', { name: '孔夫子旧书网' }).waitFor()
    await page.getByRole('rowheader', { name: '新华书店网上商城' }).waitFor()
    const dewu = page.getByRole('row', { name: /^得物 / })
    await dewu.getByText('不适用', { exact: true }).click()
    assert.equal(
      await dewu.getByRole('link', { name: '查看依据' }).getAttribute('href'),
      'https://dewu.com/usage',
    )
    await page.getByLabel('关键词订阅').fill('牛奶，茶叶')
    await byRole('保存设置').click()
    await page.getByText('设置已更新').waitFor()
    await page.locator('nav button').nth(5).click()
    await page.getByText('结算复核已达目标价', { exact: true }).waitFor()
    await page.getByText('结算复核出现新低', { exact: true }).waitFor()
    await byRole('发送站内测试').click()
    await page.getByText('通知测试', { exact: true }).waitFor()
    await byRole('全部已读').click()
    await page.getByText('已全部标为已读').click()
    const purchase = await fetch(base + '/api/feed').then((r) => r.json())
    const watch = purchase.tracking[0]
    const account = purchase.accounts.find((a) => a.name === '本地回归')
    const post = async (path, body) =>
      fetch(base + '/api/' + path, {
        method: 'POST',
        headers: {
          'X-Yangmao': 'local',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    assert.ok((await post('alarms', { deal: watch.id, due: Date.now() + 700 })).ok)
    await wait(1300)
    const checkout = await post('checks', {
      deal: watch.id,
      account: account.id,
      product: watch.product,
      shop: '测试店铺',
      variant: '测试规格',
      region: '上海',
      quantity: 1,
      subtotal: 19900,
      discount: 13000,
      freight: 800,
      extra: 0,
      due: 7700,
      checkoutObserved: Date.now(),
    })
    assert.ok(checkout.ok)
    await page.reload()
    await nav(4)
    await byRole('核对本次购买').click()
    await page.getByText('含运费应付', { exact: true }).waitFor()
    assert.ok(await byRole('准备确认').isDisabled())
    await page.getByLabel('已用此账号确认该规格有库存').check()
    await byRole('准备确认').click()
    await byRole('确认并打开原商品').waitFor()
    await byRole('取消本次复核').click()
    await page.getByText('此次复核已取消', { exact: true }).waitFor()
    await page.locator('nav button').nth(0).click()
    const offers = await fetch(base + '/api/feed').then((r) => r.json())
    const first = offers.items
      .filter(
        (i) =>
          (i.source === '逛丢' || i.source === '什么值得买') && !offers.tracking.some((t) => t.id === i.id),
      )
      .sort((a, b) => b.checked - a.checked)[0]
    await page.getByLabel('搜索优惠').fill(first.url)
    await byRole('读取优惠原文').click()
    await page.getByRole('dialog').getByText('查看原文', { exact: true }).waitFor()
    await byRole('关闭').click()
    await page.getByLabel('搜索优惠').fill(first.url)
    const another = cards.first()
    await another.getByRole('button', { name: '关注商品' }).click()
    await nav(1)
    await page.getByText('同款比价', { exact: true }).click()
    await page.getByRole('group', { name: '选取同款候选' }).getByRole('button').first().click()
    await page.getByRole('group', { name: '选取同款候选' }).getByRole('button').nth(1).click()
    await page.getByLabel('已核对候选为同款、同规格、同成色').check()
    await page.getByText(/用于比价的复核须/).waitFor()
    await nav(0)
    if (offers.runs.some((r) => r.source === '小米商城' && !r.error)) {
      await page.getByLabel('平台', { exact: true }).selectOption('小米商城')
      await cards.first().locator('.detailButton').click()
      const link = page.getByRole('link', { name: '官方商品页' })
      await link.waitFor()
      assert.match(
        await link.getAttribute('href'),
        /^https:\/\/www\.mi\.com\/shop\/buy(?:\/detail)?\?product_id=\d+$/,
      )
      await byRole('关闭').click()
      await nav(0)
    }
  } else await byRole('关闭').click()
  await page
    .getByLabel('搜索优惠')
    .fill(
      '抖音商品 https://haohuo.jinritemai.com/views/product/item2?id=3844860747389731062&pick_source=fixture',
    )
  await byRole('查看抖音商品').click()
  const douyin = page.getByRole('region', { name: '抖音商城商品' })
  await douyin.getByText('商品编号 3844860747389731062', { exact: true }).waitFor()
  const mall = douyin.getByRole('link', { name: '抖音官方商品入口' })
  assert.equal(
    await mall.getAttribute('href'),
    'https://haohuo.jinritemai.com/views/product/item2?id=3844860747389731062',
  )
  await page.getByLabel('搜索优惠').clear()
  await page.setViewportSize({ width: 390, height: 844 })
  await cards.first().waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: output + '/mobile.png' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await byRole('列表视图').click()
  await page.locator('.compact').waitFor()
  await page.getByLabel('搜索优惠').fill('this-is-no-match-xx')
  await page.getByText('没有匹配的优惠').waitFor()
  assert.equal(errors.length, 0, errors.join('\n'))
  console.log('Browser checks passed')
} finally {
  await browser.close()
  child?.kill()
}
