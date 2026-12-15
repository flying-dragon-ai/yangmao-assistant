import { describe, it, expect } from 'vitest'
import { openStore } from '../server/store.ts'
import { parseArticle, reviews, articleUrl, articleId, parseOfferPage } from '../server/article.ts'
import { locate, destination } from '../server/resolve.ts'
import type { Item } from '../src/model.ts'
const item: Item = {
  id: 'g12345',
  title: '苹果 2斤',
  price: 1200,
  offer: '两份',
  platform: '京东',
  category: '食品生鲜',
  source: '逛丢',
  firstSeen: 0,
  checked: 0,
  buy: 'https://union-click.jd.com/jdc?e=1',
  url: articleUrl('g12345'),
  image: null,
}
const text =
  '<div class="detaildisplay"><div class="dtitle"><a class="dtitlelink">苹果 2斤 <span class="emphricepart">11.5元（需买2件）</span></a></div></div><a class="goodname">推荐商品<span class="emphricepart">1元</span></a>'
describe('跟踪原文', () => {
  it('从指定来源导入，清理原文查询参数并拒绝同名外站、重复 ID 和脚本链接', () => {
    expect(articleId('https://guangdiu.com/detail.php?id=12345&ref=test')).toBe('g12345')
    expect(articleId('https://www.smzdm.com/p/123456/?from=test')).toBe('z123456')
    for (const u of [
      'https://www.smzdm.com.test/p/123/',
      'https://guangdiu.com/detail.php?id=12&id=34',
      'https://user@guangdiu.com/detail.php?id=123',
      'https://guangdiu.com:8888/detail.php?id=123',
    ]) {
      expect(articleId(u)).toBeNull()
    }
    const html = text.replace(
      '</div></div>',
      '</div><div class="dabstract"><a>京东</a> 需购两件。</div><a class="dtitlegotobuy" href="javascript:doBuy()">购买</a></div>',
    )
    expect(parseOfferPage('g12345', html)).toMatchObject({
      title: '苹果 2斤',
      price: 1150,
      platform: '京东',
      buy: null,
      offer: '【原文报价】11.5元（需买2件） · 京东 需购两件。',
    })
  })
  it('只读主商品，严格匹配原文标题并排除失效优惠', () => {
    expect(parseArticle(item, text)).toMatchObject({
      price: 1150,
      offer: '【原文报价】11.5元（需买2件） · 两份',
    })
    expect(() => parseArticle(item, text.replace('2斤', '5斤'))).toThrow('标题')
    expect(() => parseArticle(item, text.replace('11.5元', '已过期'))).toThrow('结束')
    expect(() => articleUrl('g11&url=evil')).toThrow()
  })
  it('只用现价，不拼入原价和推荐商品', () => {
    const z = parseArticle(
      { ...item, id: 'z123', source: '什么值得买' },
      '<h1 class="detail-product-header__title">苹果 2斤</h1><div class="detail-product-header__price-left"><span class="detail-product-header__price-main">11.1元</span><s>20元</s></div>',
    )
    expect(z.price).toBe(1110)
    expect(z.offer).not.toContain('20元')
  })
  it('列表离开后回查，保留历史，不影响同来源其他关注，节流并去重', async () => {
    const store = openStore(':memory:')
    const b = { ...item, id: 'g12346' }
    let calls = 0
    const tasks = reviews(store, async (i) => {
      calls++
      return parseArticle(i, text)
    })
    try {
      store.record('逛丢', [item, b], 100)
      store.save(item.id, null, null)
      store.save(b.id, null, null)
      await Promise.all([tasks.check(item.id), tasks.check(item.id)])
      expect(store.state().tracking.find((i) => i.id === b.id)?.note).toBe('已保存来源报价')
      await tasks.missing(200)
      expect(await tasks.check(item.id)).toBe(false)
      expect(calls).toBe(2)
      expect(store.history(item.id).map((x) => x.price)).toEqual([1200, 1150])
      store.remove(item.id)
      expect(store.reviewTime(item.id)).toBeUndefined()
    } finally {
      await tasks.stop()
      store.close()
    }
  })
})
describe('跳转边界', () => {
  it('只访问公开中转，取到原商品链接后停止并剔除推广参数', async () => {
    const calls: string[] = []
    expect(
      await locate(item, async (u) => {
        calls.push(String(u))
        if (calls.length === 1) return new Response("var hrl='https://union-click.jd.com/jda?p=2';")
        return Response.redirect('https://item.jd.com/10211378780594.html?utm_source=test')
      }),
    ).toBe('https://item.jd.com/10211378780594.html')
    expect(calls).toHaveLength(2)
  })
  it('拒绝外站、非该平台、循环跳转和内部地址', async () => {
    for (const host of [
      'https://item.jd.com.evil.test/100001.html',
      'https://detail.tmall.com/item.htm?id=100001',
      'http://127.0.0.1/',
      'https://union-click.jd.com/jdc?e=1',
    ]) {
      let calls = 0
      expect(
        await locate(item, async () => {
          calls++
          return Response.redirect(host)
        }),
      ).toBeNull()
      expect(calls).toBe(1)
    }
  })
  it('保留 SKU 参数并区分第一批平台', () => {
    expect(
      destination(
        'https://mobile.yangkeduo.com/duo_coupon_landing.html?goods_id=821083389131&pid=test',
        '拼多多',
      ),
    ).toBe('https://mobile.yangkeduo.com/goods.html?goods_id=821083389131')
    for (const [host, mall] of [
      ['item.taobao.com', '淘宝'],
      ['detail.tmall.com', '天猫'],
    ]) {
      const link = 'https://' + host + '/item.htm?id=1000001&skuId=1234'
      expect(destination(link + '&tag=xx', mall)).toBe(link)
    }
  })
})
