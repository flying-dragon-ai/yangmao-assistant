import { vipIds } from './vip-link.ts'
import { dewuProduct } from './dewu-link.ts'
import { douyinLink } from './douyin-link.ts'
import { suningProduct } from './suning-link.ts'
import { xhsListing } from './xiaohongshu-link.ts'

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
  'show.maoyan.com': '猫眼',
  'detail.damai.cn': '大麦',
  'm.damai.cn': '大麦',
  'www.xiaohongshu.com': '小红书',
}

export function productLink(value: string) {
  try {
    const u = new URL(value.trim())
    const host = u.hostname
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !Object.hasOwn(productHosts, host))
      return null
    const platform = productHosts[host]
    const queryId = (name: string) =>
      u.searchParams.getAll(name).length === 1 ? u.searchParams.get(name) : null
    let id: string | null | undefined
    let sku: string | null = null
    let vendor: string | null = null
    if (host === 'www.mi.com') {
      id = /^\/shop\/buy(?:\/detail)?$/.test(u.pathname) ? queryId('product_id') : null
    } else if (platform === '京东') {
      id = u.pathname.match(/^\/(?:product\/)?(\d+)\.html$/)?.[1]
    } else if (platform === '当当') {
      id = u.pathname.match(/^\/(\d{4,22})\.html$/)?.[1]
    } else if (platform === '苏宁易购') {
      const product = suningProduct(u)
      if (!product) return null
      id = product.id
      vendor = product.vendor
    } else if (platform === '唯品会') {
      const product = vipIds(u)
      if (!product) return null
      id = product.goods
      vendor = product.brand
    } else if (platform === '得物') {
      const product = dewuProduct(u)
      if (!product) return null
      id = product.id
      sku = product.sku
    } else if (platform === '抖音商城') {
      id = douyinLink(u.href)?.id
    } else if (platform === '猫眼') {
      const value = u.pathname === '/qqw/detail' ? queryId('id') : null
      if (!value || !/^[1-9]\d{3,11}$/.test(value)) return null
      id = value
    } else if (platform === '小红书') {
      const result = xhsListing(u.href)
      if (!result) return null
      return { platform, url: result.url, id: result.sku, sku: result.sku, vendor: null }
    } else if (platform === '大麦') {
      const path = u.pathname
      const value =
        host === 'detail.damai.cn' && path === '/item.htm'
          ? queryId('id')
          : host === 'm.damai.cn' && ['/shows/item.html', '/damai/detail/item.html'].includes(path)
            ? queryId('itemId')
            : null
      if (!value || !/^[1-9]\d{3,14}$/.test(value)) return null
      id = value
    } else if (platform === '拼多多') {
      id = u.pathname === '/goods.html' ? queryId('goods_id') : null
    } else if (platform === '华为商城') {
      if (u.pathname !== '/product/comdetail/index.html') return null
      id = queryId('prdId')
      if (u.searchParams.has('sbomCode')) {
        sku = queryId('sbomCode')
        if (!sku || !/^\d{4,22}$/.test(sku)) return null
      }
    } else if (u.pathname === '/item.htm') {
      id = queryId('id')
      const rawSku = queryId('skuId')
      if (rawSku && /^[1-9]\d{3,21}$/.test(rawSku)) sku = rawSku
    }
    if (!id || !/^\d{4,22}$/.test(id)) return null
    return { platform, url: u.href, id, sku, vendor }
  } catch {
    return null
  }
}
