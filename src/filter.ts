import type { Item } from './model.ts'
// Title exclusions and article-ID deduplication adapted from smzdmForGo,
// smzdm/smzdm.go @ cab642c230e801d245d75c5502f9baea973b7219. See THIRD_PARTY.md.
export function visibleItems(items: Item[], exclusions: string[]) {
  const seen = new Set<string>()
  const words = exclusions.map((x) => x.trim().toLowerCase()).filter(Boolean)
  return items.filter((item) => {
    if (seen.has(item.id) || words.some((word) => item.title.toLowerCase().includes(word))) return false
    seen.add(item.id)
    return true
  })
}
