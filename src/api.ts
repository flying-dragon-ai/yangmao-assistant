export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const res = await fetch('/api/' + path, {
    method,
    headers: { 'X-Yangmao': 'local', ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
  if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || '操作失败')
  return res.json()
}
export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
export const stamp = (ms: number) =>
  new Date(ms).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }) + ' ' + clock(ms)
export function ago(ms: number) {
  const min = Math.max(0, Math.floor((Date.now() - ms) / 60000))
  return min === 0
    ? '刚刚'
    : min < 60
      ? min + ' 分钟前'
      : min < 1440
        ? Math.floor(min / 60) + ' 小时前'
        : stamp(ms)
}
