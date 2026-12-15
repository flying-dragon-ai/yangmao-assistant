import { expect, it } from 'vitest'
import { campaignLinks, meituanCampaigns, readCampaign } from '../server/meituan-campaigns.ts'
import { openStore } from '../server/store.ts'

const origin = 'https://source.meituan.com'
const path = '/food-delivery/daily-coffee'
const url = origin + path
const date = '2026-12-15'
const clock = new Date(date + 'T20:00:00+08:00').getTime()
const card = (href: string, times: string) =>
  `<article><h3><a href="${href}">活动</a></h3><p>简介</p><ul><li>活动时间：${times}</li></ul></article>`
const directory = card(path, '2026-12-01 至 2026-12-15')
const details = (status = 'EventScheduled') =>
  `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Event',
    url,
    eventStatus: 'https://schema.org/' + status,
    name: '每日大咖',
    startDate: '2026-12-01',
    endDate: date,
  })}</script>
  <header><div>美团外卖<span>进行中</span></div><h1>每日大咖</h1><p>门店活动</p></header>
  <dl><dt>开始日期</dt><dd>2026-12-01</dd><dt>结束日期</dt><dd>${date}</dd>
  <dt>参与入口</dt><dd>在 App 搜索每日大咖</dd><dt>覆盖范围</dt><dd>以活动页面展示为准</dd></dl>`

it('只读取尚在有效期且来自官方目录的活动，结束日按北京时间包当天', () => {
  const index =
    directory +
    directory +
    card('/food-delivery/old', '2026-11-01 至 2026-12-14') +
    card('/food-delivery/future', '2026-12-16 至 2026-12-31') +
    card('/food-delivery/invalid', '2026-11-31 至 长期在线') +
    card('https://example.org/food-delivery/other', '2026-12-01 至 长期在线')
  expect(campaignLinks(index, date)).toEqual([url])
  expect(readCampaign(details(), url, date)).toEqual({
    url,
    title: '每日大咖',
    summary: '门店活动',
    start: '2026-12-01',
    end: date,
    coverage: '以活动页面展示为准',
    entry: '在 App 搜索每日大咖',
  })
  expect(readCampaign(details(), url, '2026-12-16')).toBeNull()
  expect(readCampaign(details('EventCancelled'), url, date)).toBeNull()
  expect(() =>
    readCampaign(details().replace('<dd>2026-12-15</dd>', '<dd>2026-12-14</dd>'), url, date),
  ).toThrow()
})

it('并发读取共享一次请求，断网保留缓存，跨北京时间午夜立即移除过期活动', async () => {
  const store = openStore(':memory:')
  let now = clock
  let requests = 0
  let online = true
  const request: typeof fetch = async (address, opts) => {
    requests++
    expect(opts?.credentials).toBe('omit')
    expect(opts?.redirect).toBe('error')
    if (!online) return new Response(null, { status: 503 })
    return new Response(address.toString() === url ? details() : directory, {
      headers: { 'content-type': 'text/html' },
    })
  }
  const restore = () => meituanCampaigns(store.readCampaigns, store.saveCampaigns, request, () => now)
  try {
    const get = restore()
    expect(await Promise.all([get(), get()])).toEqual([
      { checked: clock, status: 'ready', campaigns: [readCampaign(details(), url, date)] },
      { checked: clock, status: 'ready', campaigns: [readCampaign(details(), url, date)] },
    ])
    expect(requests).toBe(2)
    expect(store.state().items).toHaveLength(0)
    const restarted = restore()
    expect((await restarted()).campaigns).toHaveLength(1)
    expect(requests).toBe(2)
    online = false
    now += 31 * 60_000
    expect(await restarted()).toMatchObject({ checked: clock, status: 'stale', campaigns: [{ url }] })
    now += 4 * 3600_000
    expect(await restarted()).toEqual({ checked: clock, status: 'stale', campaigns: [] })
  } finally {
    store.close()
  }
})
