export function suningProduct(url: URL) {
  if (url.origin !== 'https://product.suning.com' || url.username || url.password) return null
  const match = url.pathname.match(/^\/(\d{10})\/([1-9]\d{3,17})\.html$/)
  return match ? { vendor: match[1], id: match[2] } : null
}
