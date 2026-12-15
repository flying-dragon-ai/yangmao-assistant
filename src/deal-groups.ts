import { type Item, type Tracking } from './model.ts'
import { productLink } from './product-link.ts'

const uncertainCondition = /二手|闲置|翻新|官换|展示机|样机|微瑕|拆封|验货机|成色|拆件/

function variantKey(link: ReturnType<typeof productLink>) {
  if (!link) return null
  const { platform, id, sku, vendor } = link
  switch (platform) {
    case '京东':
      return platform + ':' + id
    case '淘宝':
    case '天猫':
    case '华为商城':
      return sku && `${platform}:${id}:${sku}`
    case '苏宁易购':
      return vendor && vendor !== '0000000000' ? `${platform}:${vendor}:${id}` : null
    default:
      return null
  }
}

export function canVerifyProduct(item: Item, value: string) {
  const link = productLink(value)
  const key = variantKey(link)
  const original = productLink(item.buy || item.url)
  return !!key && link?.platform === item.platform && (!original || variantKey(original) === key)
}

function groupKey(item: Item, watch: Tracking | undefined) {
  if (uncertainCondition.test(item.title + ' ' + item.offer)) return item.id
  const original = productLink(item.buy || item.url)
  const bound = watch?.product
  const link = bound ? productLink(bound) : original
  const key = variantKey(link)
  if (!key || link?.platform !== item.platform) return item.id
  // A manually bound link must agree with a direct source link if one is known.
  if (bound && original && variantKey(original) !== key) return item.id
  if (!original && !watch?.identityVerified) return item.id
  return key
}

export function groupOffers(items: Item[], watching: ReadonlyMap<string, Tracking>) {
  const groups = new Map<string, Item[]>()
  for (const item of items) {
    const key = groupKey(item, watching.get(item.id))
    const current = groups.get(key)
    if (current) current.push(item)
    else groups.set(key, [item])
  }
  return [...groups].map(([key, offers]) => ({ key, offers }))
}
