import { it, expect, describe } from 'vitest'
import { extract, productLink } from '../server/sources.ts'
import { createApp } from '../server/api.ts'
import { visibleItems } from '../src/filter.ts'
import { cents } from '../src/model.ts'
import { openStore } from '../server/store.ts'
import { dateStart, reportRange, savingsTotals } from '../src/savings.ts'
const g =
  '<div class="gooditem"><a class="goodname" href="detail.php?id=7291">测试纸巾<span class="emphricepart">1.02元</span></a><a class="rightmallname">京东</a></div>'
const z =
  '<article class="feed-horizontal-deal-card"><h3><a href="/p/7291/">华为 手机</a></h3><div class="feed-deal-price__main">¥<span>123.</span>09</div><a class="feed-horizontal-deal-card__buy" href="javascript:alert(1)"></a></article>'
const mi =
  '<a href="https://www.mi.com/shop/buy?product_id=12345&utm_campaign=sample"><img data-src="https://cdn.cnbj1.fds.api.mi-img.com/mi-mall/a.png"><div class="title">小米手机</div><p class="price">5499元起 <del>5999元</del></p></a>'
const dang =
  '<li><p class="img"><a href="//product.dangdang.com/30129856.html"><img src="//img3m6.ddimg.cn/book.jpg"></a></p><p class="name"><a href="//product.dangdang.com/30129856.html">示例书</a></p><p class="price"><span class="rob">¥<span>46</span>.80</span><span class="price_r">¥56.80</span></p></li>'
describe('抓取与金额', () => {
  it('按来源计算独立商品标识并过滤不可用跳转', () => {
    const [a] = extract('逛丢', g + g),
      [b] = extract('什么值得买', z)
    expect(a).toMatchObject({ price: 102, platform: '京东', title: '测试纸巾' })
    expect(b).toMatchObject({ price: 12309, buy: null })
    expect(a.id).not.toBe(b.id)
    expect(extract('逛丢', g + g)).toHaveLength(1)
    const items = [a, a, b].map((d) => ({ ...d, checked: 0, firstSeen: 0 }))
    expect(visibleItems(items, [])).toHaveLength(2)
    expect(visibleItems(items, ['纸巾'])).toHaveLength(1)
  })
  it.each(['9折', '领10元券', '1.239元', '买1送1', '-10元', '0元', '满100减30元'])(
    '不把 %s 识别为有效报价',
    (value) => {
      expect(extract('逛丢', g.replace('1.02元', value))).toHaveLength(0)
    },
  )
  it('用整数分运算', () => {
    expect(cents('19.9')).toBe(1990)
    expect(cents('0.29')).toBe(29)
    expect(cents('4.199')).toBeNull()
  })
  it.each([
    'https://item.jd.com.evil.test/100001.html',
    'http://127.0.0.1',
    'https://example.org@item.jd.com/100001.html',
    'javascript:alert(1)',
    'https://item.jd.com/',
  ])('拒绝无效原商品 %s', (url) => expect(productLink(url)).toBeNull())
  it('保留合法商品链接', () =>
    expect(productLink('https://item.jd.com/100012043978.html')?.platform).toBe('京东'))
  it('小米商城保留起价、过滤非本平台链接并按公开商品编号去重', () => {
    const result = extract('小米商城', mi + mi + mi.replace('www.mi.com', 'www.mi.com.example.org'))
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: 'm12345',
      title: '小米手机',
      price: 549900,
      url: 'https://www.mi.com/shop/buy?product_id=12345',
      buy: null,
    })
    expect(result[0].offer).toContain('商城起价 5499元起')
    expect(productLink('https://www.mi.com/shop/buy?product_id=12345&product_id=45678')).toBeNull()
    expect(productLink('https://www.mi.com/item.htm?id=12345')).toBeNull()
  })
  it('当当当前报价与参考价分离，同商品重复冲突或只剩参考价时不入库', () => {
    const rows = extract('当当', dang + dang)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: 'd30129856',
      title: '示例书',
      price: 4680,
      category: '图书',
      buy: null,
    })
    expect(rows[0].offer).toBe('图书频道报价 ¥46.80 · 同页参考价 ¥56.80')
    expect(
      extract(
        '当当',
        dang + dang.replace('.80</span><span class="price_r">', '</span><span class="price_r">'),
      ),
    ).toEqual([])
    expect(extract('当当', dang.replace('¥<span>46</span>.80', ''))).toEqual([])
  })
})
it('并发刷新只运行一次，来源独立，历史、目标和提醒互相隔离', async () => {
  let calls = 0
  const { app, jobs, store } = createApp(':memory:', {
    fetcher: async (s) => {
      calls++
      if (s === '什么值得买') throw Error('离线')
      if (s === '当当') return extract(s, dang)
      if (s === '大麦')
        return [
          {
            source: s,
            platform: s,
            id: 'a1106125774331',
            title: '音乐剧《边城》',
            price: 18000,
            offer: '演出公开起价 ¥180',
            category: '演出娱乐',
            url: 'https://m.damai.cn/shows/item.html?itemId=1106125774331',
            buy: null,
            image: null,
          },
        ]
      if (s === '猫眼')
        return [
          {
            source: s,
            platform: s,
            id: 'y509495',
            title: '上海脱口秀',
            price: 990,
            offer: '演出公开起价 ￥9.9起',
            category: '演出娱乐',
            url: 'https://show.maoyan.com/qqw/detail?id=509495',
            buy: null,
            image: null,
          },
        ]
      if (s === '苏宁易购')
        return [
          {
            ...extract('小米商城', mi)[0],
            source: s,
            platform: s,
            id: 's0000000000-12443556432',
            url: 'https://product.suning.com/0000000000/12443556432.html',
          },
        ]
      if (s === '华为商城')
        return [
          {
            ...extract('小米商城', mi)[0],
            source: s,
            platform: s,
            id: 'h12345-45678',
            url: 'https://www.vmall.com/product/comdetail/index.html?prdId=12345&sbomCode=45678',
          },
        ]
      return extract(s, s === '小米商城' ? mi : g)
    },
  })
  try {
    const [r] = await Promise.all([jobs.refresh(), jobs.refresh()])
    expect(calls).toBe(8)
    expect(r.filter((x) => x.error)).toHaveLength(1)
    const item = store.state().items.find((value) => value.source === '逛丢')!
    store.save(item.id, 900, null)
    store.record('逛丢', [{ ...item, price: 50 }], Date.now() + 1000)
    expect(store.history(item.id)).toHaveLength(2)
    expect(store.state().notices.filter((n) => n.deal)).toHaveLength(0)
    expect(store.state().tracking[0].target).toBe(900)
    store.record('逛丢', [], Date.now() + 2000, '异常')
    expect(store.get(item.id).price).toBe(50)
    expect(store.state().tracking[0].note).toContain('采集失败')
    store.remove(item.id)
    expect(store.state().tracking).toHaveLength(0)
  } finally {
    await app.close()
  }
})
it('拒绝跨站、无请求标记和无效输入', async () => {
  const { app } = createApp(':memory:', { dev: true })
  try {
    const url = '/api/config'
    expect((await app.inject({ method: 'PUT', url })).statusCode).toBe(403)
    const headers = { 'x-yangmao': 'local' }
    expect(
      (await app.inject({ method: 'PUT', url, headers: { ...headers, origin: 'https://example.org' } }))
        .statusCode,
    ).toBe(403)
    expect(
      (await app.inject({ method: 'PUT', url, headers, payload: { auto: true, interval: 0, desktop: true } }))
        .statusCode,
    ).toBe(400)
    expect(
      (
        await app.inject({
          method: 'PUT',
          url,
          headers,
          payload: { auto: true, interval: 30, desktop: false },
        })
      ).statusCode,
    ).toBe(200)
  } finally {
    await app.close()
  }
})
it('按同一优惠去重，补拉旧报价不误报，来源下降和目标达标分离', () => {
  const store = openStore(':memory:')
  const [item] = extract('逛丢', g)
  try {
    store.configure({ auto: true, desktop: false, interval: 30, keywords: ['纸巾'], priceHints: true })
    store.record('逛丢', [item], 1000)
    store.save(item.id, 120, null)
    for (const time of [2000, 3000]) store.record('逛丢', [{ ...item, price: 88 }], time)
    store.record('逛丢', [{ ...item, price: 50 }], 1200, null, 1)
    expect(store.state().notices.map((x) => x.title)).toEqual(['来源报价下降 · 待核价', '订阅更新 · 纸巾'])
    expect(store.get(item.id).price).toBe(88)
    expect(store.history(item.id).map((p) => p.price)).toEqual([102, 50, 88, 88])
  } finally {
    store.close()
  }
})
it('开抢提醒只发一次，迟到超过一分钟跳过，取消后不再发送', () => {
  const store = openStore(':memory:')
  const [item] = extract('逛丢', g)
  try {
    store.record('逛丢', [item], 100)
    store.setAlarm(item.id, 2000)
    expect(store.fire(1999)).toBe(0)
    expect(store.fire(2001)).toBe(1)
    expect(store.fire(2002)).toBe(0)
    store.setAlarm(item.id, 3000)
    expect(store.fire(63001)).toBe(0)
    expect(store.state().alarms[0].state).toBe('missed')
    store.setAlarm(item.id, 70000)
    store.cancelAlarm(item.id)
    expect(store.nextAlarm()).toBeUndefined()
    expect(store.fire(70000)).toBe(0)
    expect(store.state().notices).toHaveLength(1)
  } finally {
    store.close()
  }
})
it('同平台别名不可重复，暂停后拒绝打开独立浏览器', async () => {
  const { app, store } = createApp(':memory:', { dev: true })
  const headers = { 'x-yangmao': 'local' }
  const input = {
    method: 'POST' as const,
    headers,
    url: '/api/accounts',
    payload: { platform: '京东', name: '测试', group: '本地' },
  }
  try {
    expect((await app.inject(input)).statusCode).toBe(200)
    expect((await app.inject(input)).statusCode).toBe(409)
    const url = input.url + '/' + store.state().accounts[0].id
    expect((await app.inject({ method: 'PUT', url, headers, payload: { paused: true } })).statusCode).toBe(
      200,
    )
    expect((await app.inject({ method: 'POST', url: url + '/open', headers })).statusCode).toBe(409)
    expect((await app.inject({ method: 'DELETE', url, headers })).statusCode).toBe(200)
    expect(store.state().accounts).toHaveLength(0)
  } finally {
    await app.close()
  }
})
it('台账拒绝重复登记、超额与二次结算。申请 30 元到账 18 元只计 18 元', async () => {
  const { app, store } = createApp(':memory:', { dev: true })
  const headers = { 'x-yangmao': 'local' }
  const input = {
    method: 'POST' as const,
    headers,
    url: '/api/entries',
    payload: { platform: '京东', kind: '价保', label: '纸巾', requested: 3000, settled: null },
  }
  try {
    expect((await app.inject(input)).statusCode).toBe(200)
    expect((await app.inject(input)).statusCode).toBe(409)
    const entry = store.state().entries[0]
    expect(entry.settled).toBeNull()
    const url = input.url + '/' + entry.id
    const settle = async (settled: number) =>
      (await app.inject({ method: 'PUT', url, headers, payload: { settled } })).statusCode
    expect(await settle(3001)).toBe(400)
    expect(await settle(1800)).toBe(200)
    expect(await settle(1900)).toBe(400)
    expect(store.state().entries[0].settled).toBe(1800)
    expect(savingsTotals(store.state().entries).cash).toBe(1800)
    expect((await app.inject({ method: 'POST', url: url + '/void', headers })).statusCode).toBe(200)
    expect((await app.inject({ method: 'POST', url: url + '/void', headers })).statusCode).toBe(409)
    expect(savingsTotals(store.state().entries).cash).toBe(0)
    expect((await app.inject(input)).statusCode).toBe(409)
    expect((await app.inject({ method: 'DELETE', url, headers })).statusCode).toBe(200)
    expect(store.state().entries).toHaveLength(0)
  } finally {
    await app.close()
  }
}, 20000)

it('按中国自然日、周一、月初和年初对台账分段', () => {
  expect(reportRange('day', '2026-12-31')).toEqual([dateStart('2026-12-31'), dateStart('2027-01-01')])
  expect(reportRange('week', '2026-12-31')).toEqual([dateStart('2026-12-28'), dateStart('2027-01-04')])
  expect(reportRange('month', '2026-12-31')).toEqual([dateStart('2026-12-01'), dateStart('2027-01-01')])
  expect(reportRange('year', '2026-12-31')).toEqual([dateStart('2026-01-01'), dateStart('2027-01-01')])
})

it('只提醒即将过期的未使用优惠券，关闭服务跨过到期后跳过', () => {
  const store = openStore(':memory:')
  const now = Date.now()
  try {
    const coupon = {
      platform: '京东',
      kind: '优惠券' as const,
      requested: 300,
      settled: null,
      settledAt: null,
      account: null,
      category: null,
    }
    store.addEntry({ ...coupon, label: '即将到期', expires: now + 60000 })
    store.addEntry({ ...coupon, label: '已过期', expires: now - 1 })
    store.addEntry({ ...coupon, label: '已撤销', expires: now + 60000 })
    const removed = store.state().entries.find((e) => e.label === '已撤销')!
    store.voidEntry(removed.id)
    expect(savingsTotals(store.state().entries, now).pending.优惠券).toBe(300)
    expect(store.fire(now)).toBe(1)
    expect(store.fire(now + 60001)).toBe(0)
    expect(store.state().notices.map((n) => n.title)).toEqual(['优惠券将到期'])
    expect(store.nextAlarm()).toBeUndefined()
  } finally {
    store.close()
  }
})
