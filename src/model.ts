import type { CheckoutCondition } from './check'

export const catalogSources = [
  '什么值得买',
  '逛丢',
  '小米商城',
  '华为商城',
  '当当',
  '苏宁易购',
  '猫眼',
  '大麦',
] as const
export const sources = [...catalogSources, '小红书'] as const
export type CatalogSource = (typeof catalogSources)[number]
export type Source = (typeof sources)[number]
export const sourcePrefixes: Record<Source, string> = {
  什么值得买: 'z',
  逛丢: 'g',
  小米商城: 'm',
  华为商城: 'h',
  当当: 'd',
  苏宁易购: 's',
  猫眼: 'y',
  大麦: 'a',
  小红书: 'r',
}
export const offerIdPattern =
  /^(?:[gzmd]\d{1,26}|h\d{4,22}-\d{4,22}|s\d{10}-[1-9]\d{3,17}|y[1-9]\d{3,11}|a[1-9]\d{3,14}|r[0-9a-f]{24})$/
export function isOfficialStore(source: Source) {
  return source !== '什么值得买' && source !== '逛丢'
}
export function isTicketSource(source: Source) {
  return source === '猫眼' || source === '大麦'
}
export const categories = [
  '数码家电',
  '日用家居',
  '食品生鲜',
  '美妆个护',
  '服饰运动',
  '母婴玩具',
  '图书',
  '演出娱乐',
  '其他',
] as const
export type Item = {
  id: string
  source: Source
  title: string
  platform: string
  category: string
  price: number
  offer: string
  url: string
  buy: string | null
  image: string | null
  checked: number
  firstSeen: number
}
export function offerPriceLabel(item: Pick<Item, 'source' | 'offer'>) {
  if (item.source === '当当') return '图书频道报价'
  if (item.source === '苏宁易购') return '上海公开报价'
  if (isTicketSource(item.source))
    return item.offer.startsWith('演出公开起价') ? '演出公开起价' : '演出公开价'
  if (!isOfficialStore(item.source)) return '来源报价'
  if (item.offer.startsWith('商城预估到手价')) return '商城预估到手价'
  if (item.offer.startsWith('商城起价')) return '商城起价'
  return '商城标价'
}
export type Tracking = {
  id: string
  target: number | null
  created: number
  product: string | null
  identityVerified?: boolean
  lastSeen: number | null
  lastReview?: number | null
  checkoutCondition?: CheckoutCondition | null
  note: string
}
export type Notice = {
  id: number
  title: string
  body: string
  deal: string | null
  time: number
  seen: boolean
}
export type Run = { source: string; time: number; found: number; added: number; error: string | null }
export type Config = {
  interval: number
  desktop: boolean
  auto: boolean
  cloud?: boolean
  keywords?: string[]
  priceHints?: boolean
  windows?: boolean
}
export const platforms = [
  '京东',
  '淘宝',
  '天猫',
  '拼多多',
  '小米商城',
  '华为商城',
  '当当',
  '苏宁易购',
  '唯品会',
  '得物',
  '抖音商城',
  '小红书',
] as const
export type Account = {
  id: string
  platform: (typeof platforms)[number]
  name: string
  group: string
  paused: boolean
  identity?: AccountIdentity | null
  identityAvailable?: boolean
}
export type AccountIdentity = { state: 'verified' | 'mismatch' | 'unavailable'; checked: number }
export type Entry = {
  id: number
  platform: string
  label: string
  kind: (typeof entryKinds)[number]
  requested: number
  settled: number | null
  time: number
  account: string | null
  category: string | null
  settledAt: number | null
  voidedAt: number | null
  expires?: number | null
}
export const entryKinds = ['价保', '优惠券', '红包', '返券', '现金返利', '积分'] as const
export type Feed = {
  channels?: { jdUnion: boolean; pdd?: boolean; vip?: boolean; wechatShop?: boolean }
  entries: Entry[]
  alarms: Alarm[]
  accounts: Account[]
  items: Item[]
  tracking: Tracking[]
  notices: Notice[]
  runs: Run[]
  config: Config
  busy: boolean
  next: number | null
  sync: { cursor: number; updated: number }
}
export type JdPromotion = { sku: string; title: string; price: number | null }
export type Alarm = { deal: string; due: number; state: 'pending' | 'missed' | 'sent' }
export type Point = { time: number; price: number }
export function yuan(cents: number) {
  return (cents / 100)
    .toFixed(2)
    .replace(/\.00$/, '')
    .replace(/(\.\d)0$/, '$1')
}
export function cents(text: string) {
  const m = text.trim().match(/^(\d{1,7})(?:\.(\d{1,2}))?$/)
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : null
}
