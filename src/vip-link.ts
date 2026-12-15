export function vipIds(url: URL) {
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const prefix =
    url.hostname === 'detail.vip.com' ? 'detail' : url.hostname === 'm.vip.com' ? 'product' : null
  if (!prefix || !url.pathname.startsWith('/' + prefix + '-')) return null
  const found = url.pathname.match(/^\/(?:detail|product)-([1-9]\d{3,18})-([1-9]\d{3,18})\.html$/)
  return found ? { brand: found[1], goods: found[2] } : null
}
