export const bookStores = {
  dangdang: '当当',
  kongfz: '孔夫子旧书网',
  xhsd: '新华书店网上商城',
} as const

export type BookStore = keyof typeof bookStores
export type BookListing = { store: BookStore; url: string }
export type BookQuote = {
  title: string
  isbn: string | null
  publisher: string
  binding: string
  condition: string
  price: number | null
  special: boolean
  checked: number
}
export type BookResult = BookListing & ({ quote: BookQuote } | { error: string })

export function isbn13(value: string) {
  const isbn = value.replace(/[\s-]/g, '')
  if (!/^(978|979)\d{10}$/.test(isbn)) return null
  const sum = [...isbn].reduce((total, digit, index) => total + Number(digit) * (index % 2 ? 3 : 1), 0)
  return sum % 10 === 0 ? isbn : null
}

export function compareBookQuotes(left: BookQuote, right: BookQuote) {
  if (!left.isbn || !right.isbn) return { match: false, summary: '待核对 · 缺少可验证的 ISBN' }
  if (left.isbn !== right.isbn) return { match: false, summary: '版本不同 · ISBN 不同' }
  if (left.special || right.special) return { match: false, summary: '待核对 · 涉及签名、套装或特殊版本' }
  if (!left.publisher || !right.publisher || left.publisher !== right.publisher)
    return { match: false, summary: '待核对 · 出版社资料缺失或不一致' }
  if (!left.binding || !right.binding) return { match: false, summary: '待核对 · 装帧资料不足' }
  if (left.binding !== right.binding) return { match: false, summary: '版本不同 · 装帧不同' }
  if (!left.condition || !right.condition) return { match: false, summary: '待核对 · 成色资料不足' }
  if (left.condition !== right.condition) return { match: false, summary: '同 ISBN · 成色不同，报价分别展示' }
  if (left.condition !== '全新') return { match: false, summary: '待核对 · 二手书实际成色需查看原商品' }
  return { match: true, summary: '同一版本 · 装帧和新书成色一致' }
}
