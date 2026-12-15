import { load } from 'cheerio'
import { platformName } from '../src/platform-catalog.ts'
import { cents, sourcePrefixes, type Item, type Source } from '../src/model.ts'
import { pullVmall } from './vmall.ts'
import { pullSuning, suningHome, suningId, suningProduct } from './suning.ts'
import { vipIds } from '../src/vip-link.ts'
import { dewuProduct } from '../src/dewu-link.ts'
import { douyinLink } from '../src/douyin-link.ts'

export const urls: Record<Source, string> = {
  什么值得买: 'https://www.smzdm.com/jingxuan/',
  逛丢: 'https://guangdiu.com/',
  小米商城: 'https://www.mi.com/shop',
  华为商城: 'https://www.vmall.com/index.html',
  当当: 'https://book.dangdang.com/',
  苏宁易购: suningHome,
}
export type Offer = Omit<Item, 'firstSeen' | 'checked'>
const productHosts: Record<string, string> = {
  'item.jd.com': '京东',
  'item.m.jd.com': '京东',
  'item.taobao.com': '淘宝',
  'detail.tmall.com': '天猫',
  'mobile.yangkeduo.com': '拼多多',
  'www.mi.com': '小米商城',
  'www.vmall.com': '华为商城',
  'item.vmall.com': '华为商城',
  'product.dangdang.com': '当当',
  'product.suning.com': '苏宁易购',
  'detail.vip.com': '唯品会',
  'm.vip.com': '唯品会',
  'fast.dewu.com': '得物',
  'm.dewu.com': '得物',
  'haohuo.jinritemai.com': '抖音商城',
}
export function productLink(value: string) {
  try {
    const u = new URL(value.trim())
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !Object.hasOwn(productHosts, u.hostname)
    )
      return null
    const host = u.hostname
    const queryId = (name: string) =>
      u.searchParams.getAll(name).length === 1 ? u.searchParams.get(name) : null
    let id: string | null | undefined
    let sku: string | null = null
    let vendor: string | null = null
    if (host === 'www.mi.com') {
      id = /^\/shop\/buy(?:\/detail)?$/.test(u.pathname) ? queryId('product_id') : null
    } else if (host.endsWith('.jd.com')) {
      id = u.pathname.match(/^\/(?:product\/)?(\d+)\.html$/)?.[1]
    } else if (host === 'product.dangdang.com') {
      id = u.pathname.match(/^\/(\d{4,22})\.html$/)?.[1]
    } else if (host === 'product.suning.com') {
      const product = suningProduct(u)
      if (!product) return null
      id = product.id
      vendor = product.vendor
    } else if (productHosts[host] === '唯品会') {
      const product = vipIds(u)
      if (!product) return null
      id = product.goods
      vendor = product.brand
    } else if (productHosts[host] === '得物') {
      const product = dewuProduct(u)
      if (!product) return null
      id = product.id
      sku = product.sku
    } else if (productHosts[host] === '抖音商城') {
      id = douyinLink(u.href)?.id
    } else if (host === 'mobile.yangkeduo.com') {
      id = u.pathname === '/goods.html' ? queryId('goods_id') : null
    } else if (productHosts[host] === '华为商城') {
      if (u.pathname !== '/product/comdetail/index.html') return null
      id = queryId('prdId')
      if (u.searchParams.has('sbomCode')) {
        sku = queryId('sbomCode')
        if (!sku || !/^\d{4,22}$/.test(sku)) return null
      }
    } else if (u.pathname === '/item.htm') {
      id = queryId('id')
    }
    if (!id || !/^\d{4,22}$/.test(id)) return null
    return { platform: productHosts[host], url: u.href, id, sku, vendor }
  } catch {
    return null
  }
}
export function officialOfferId(link: ReturnType<typeof productLink>) {
  if (link?.platform === '小米商城') return 'm' + link.id
  if (link?.platform === '华为商城' && link.sku) return 'h' + link.id + '-' + link.sku
  if (link?.platform === '当当') return 'd' + link.id
  if (link?.platform === '苏宁易购' && link.vendor) return suningId({ id: link.id, vendor: link.vendor })
  return null
}
function link(value: string | undefined, base: string, hosts: RegExp) {
  if (!value) return null
  try {
    const u = new URL(value, base)
    if (!/^https?:$/.test(u.protocol) || u.port || u.username || u.password || !hosts.test(u.hostname))
      return null
    u.protocol = 'https:'
    return u.href
  } catch {
    return null
  }
}
const targets =
  /(^|\.)(jd\.com|taobao\.com|tmall\.com|smzdm\.com|guangdiu\.com|vip\.com|yangkeduo\.com|pinduoduo\.com|suning\.com|jd\.hk|tb\.cn|mi\.com|vmall\.com|dangdang\.com)$/
const pictures =
  /(^|\.)(zdmimg\.com|guangdiu\.com|360buyimg\.com|alicdn\.com|mi-img\.com|mifile\.cn|ddimg\.cn)$/
export const purchaseLink = (value: string | undefined, base: string) => link(value, base, targets)
export const imageLink = (value: string | undefined, base: string) => link(value, base, pictures)
export function sourcePrice(label: string) {
  const amount = label.match(
    /^(?:低至|到手价?|券后|包邮|促销价)?\s*[¥￥]?\s*(\d{1,7}(?:\.\d{1,2})?)(?![\d.])\s*(?:元|$)/,
  )?.[1]
  return amount ? cents(amount) : null
}
export function category(title: string) {
  for (const [name, pattern] of [
    ['母婴玩具', /婴儿|儿童|宝宝|奶粉|玩具|纸尿裤|积木|乐高/],
    ['美妆个护', /护肤|防晒|面膜|洗发|口红|面霜|精华|洁面|牙膏|牙刷|香水|洗面|剃须|沐浴/],
    [
      '数码家电',
      /手机|电脑|显卡|耳机|相机|硬盘|冰箱|洗衣机|电视|电饭|显示器|平板|充电|笔记本|空调|音箱|智能|风扇|打印|吸尘|键盘|电源|内存|路由|iPhone|MacBook|iPad|AirPods|Redmi|华为|小米|荣耀|数码/i,
    ],
    ['服饰运动', /鞋|衣|裤|裙|外套|运动|背包|夹克|短袖|羽绒|冲锋|跑步|户外|袜|眼镜|棉服|T恤/i],
    [
      '食品生鲜',
      /牛奶|鲜|咖啡|饼干|饮料|大米|牛肉|鸡蛋|蛋糕|火腿|酒|酸奶|坚果|食用油|面包|水果|可乐|矿泉水|茶|巧克力|零食|粮|苹果汁|面条|虾|橙子|猪肉/,
    ],
    ['日用家居', /纸|巾|洗衣|锅|被|收纳|杯|床|沙发|保温|水壶|枕|灯|椅|家具|洗洁|浴室|抽屉|餐具/],
  ] as const)
    if (pattern.test(title)) return name
  return '其他'
}
function clean(s: string) {
  return s.replace(/\s+/g, ' ').trim()
}
function extractMi(html: string): Offer[] {
  const $ = load(html)
  const source = '小米商城'
  const origin = urls[source]
  const found = new Map<string, Offer>()
  $('a[href*="product_id"]').each((_, element) => {
    const link = productLink($(element).attr('href') ?? '')
    if (!link || link.platform !== '小米商城') return
    const card = $(element)
    const title = clean(card.find('.title,.item-title').first().text()).slice(0, 160)
    const priceBox = card.find('.price,.item-price').first()
    const original = clean(priceBox.text())
    const label = clean(priceBox.clone().find('del,s,.price-del').remove().end().text())
    const price = sourcePrice(label)
    if (!title || !price) return
    const id = sourcePrefixes[source] + link.id
    if (found.has(id)) return
    const image = card.find('img').first()
    const url = new URL(link.url)
    const official = url.origin + url.pathname + '?product_id=' + link.id
    const quoted = label.includes('起') ? '商城起价 ' + label : '商城标价 ' + label
    found.set(id, {
      id,
      source,
      title,
      price,
      platform: source,
      category: category(title),
      url: official,
      buy: null,
      offer: (quoted + (original !== label ? ' · 页面价格 ' + original : '')).slice(0, 200),
      image: imageLink(image.attr('data-src') ?? image.attr('src'), origin),
    })
  })
  return [...found.values()].slice(0, 200)
}
export function extract(source: Exclude<Source, '华为商城' | '苏宁易购'>, html: string): Offer[] {
  if (source === '小米商城') return extractMi(html)
  if (source === '当当') return extractDangdang(html)
  const $ = load(html),
    base = urls[source]
  const sm = source === '什么值得买'
  const found = new Map<string, Offer>()
  $(sm ? 'article.feed-horizontal-deal-card,article.feed-operate-item' : 'div.gooditem').each((_, el) => {
    const card = $(el)
    const a = card.find(sm ? 'h3 a[href]' : 'a.goodname').first()
    const url = link(a.attr('href'), base, sm ? /^www\.smzdm\.com$/ : /^(?:www\.)?guangdiu\.com$/)
    if (!url) return
    const key = sm ? new URL(url).pathname.match(/^\/p\/(\d+)\/?$/)?.[1] : new URL(url).searchParams.get('id')
    if (!key || !/^\d+$/.test(key)) return
    const title = clean(
      a.clone().find('.emphricepart,.feed-operate-item__price-main').remove().end().text(),
    ).slice(0, 160)
    const label = clean(
      card
        .find(sm ? '.feed-deal-price__main,.feed-operate-item__price-main' : '.emphricepart')
        .first()
        .text(),
    )
    const price = sourcePrice(label)
    if (!title || !price) return
    const image = imageLink(card.find('img').first().attr('src'), base)
    const buy = purchaseLink(
      card
        .find(sm ? 'a.feed-horizontal-deal-card__buy' : 'a.innergototobuybtn')
        .first()
        .attr('href'),
      base,
    )
    const mall = clean(
      card
        .find(sm ? '.feed-horizontal-deal-card__mall' : '.rightmallname')
        .first()
        .text(),
    )
    const platform = platformName(mall)
    const summary = clean(
      card.find('.feed-horizontal-card__summary').attr('title') ||
        card.find('.abstractcontent').first().text(),
    )
    const id = sourcePrefixes[source] + key
    found.set(id, {
      id,
      source,
      title,
      price,
      url,
      image,
      platform,
      category: category(title),
      buy,
      offer: summary.slice(0, 200) || label,
    })
  })
  return [...found.values()]
}
function extractDangdang(html: string): Offer[] {
  const $ = load(html)
  const source = '当当'
  const offers = new Map<string, Offer>()
  const conflicting = new Set<string>()
  $('li').each((_, node) => {
    const card = $(node)
    if (/已售罄|已下架/.test(card.children('.price,.status').text())) return
    const anchor = card.children('.name').find('a[href]').first()
    const href = purchaseLink(anchor.attr('href'), urls[source])
    const link = href && productLink(href)
    if (!link || link.platform !== source) return
    const current = clean(card.children('.price').find('.rob').first().text())
    const reference = clean(card.children('.price').find('.price_r').first().text())
    const price = sourcePrice(current)
    const title = clean(anchor.text()).slice(0, 160)
    if (!title || !price) return
    const id = sourcePrefixes[source] + link.id
    if (conflicting.has(id)) return
    const previous = offers.get(id)
    if (previous) {
      if (previous.price !== price) {
        conflicting.add(id)
        offers.delete(id)
      }
      return
    }
    const image = card.children('.img').find('img').first()
    const priceLabel = '图书频道报价 ' + current + (reference ? ' · 同页参考价 ' + reference : '')
    offers.set(id, {
      id,
      source,
      platform: source,
      category: '图书',
      title,
      price,
      url: 'https://product.dangdang.com/' + link.id + '.html',
      buy: null,
      image: imageLink(image.attr('data-original') ?? image.attr('src'), urls[source]),
      offer: priceLabel,
    })
  })
  return [...offers.values()].slice(0, 150)
}
export async function pull(source: Source) {
  if (source === '华为商城' || source === '苏宁易购') {
    const offers = await (source === '华为商城' ? pullVmall() : pullSuning())
    return offers.map((offer) => ({
      ...offer,
      source,
      platform: source,
      category: category(offer.title),
      buy: null,
    }))
  }
  const response = await fetch(urls[source], {
    signal: AbortSignal.timeout(18000),
    redirect: 'error',
    headers: { Accept: 'text/html', 'Accept-Language': 'zh-CN,zh;q=0.9' },
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('text/html'))
    throw Error('来源响应异常 · HTTP ' + response.status)
  const bytes = await response.arrayBuffer()
  if (bytes.byteLength > 5000000) throw Error('来源页面过大')
  const html = new TextDecoder(
    /charset=gb/i.test(response.headers.get('content-type') || '') ? 'gb18030' : 'utf8',
  ).decode(bytes)
  const list = extract(source, html)
  if (!list.length) throw Error('未解析出有效商品，请检查来源页面')
  return list
}
