import { z } from 'zod'
import { publicWatchHeader, publicWatchPath, type PublicWatchStatus } from '../src/cloud-watch.ts'
import type { Store } from './store.ts'

const root = 'http://127.0.0.1:17392'
const time = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const watchPage = z.object({
  checked: time.nullable(),
  error: z.enum(['苏宁当前未返回上海公开报价', '苏宁公开报价暂时不可用']).nullable(),
  points: z.array(z.object({ time, price: z.number().int().min(1).max(999999999) })).max(100),
  more: z.boolean(),
})
const confirmed = z.object({ ok: z.literal(true) })

export function cloudWatchSync(store: Store, request = fetch) {
  let flight: Promise<number> | undefined
  let stopped = false
  async function contact(id: string, method: 'GET' | 'PUT' | 'DELETE', after?: number) {
    return request(root + publicWatchPath + id + (after === undefined ? '' : '?after=' + after), {
      method,
      headers: { [publicWatchHeader]: '1' },
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(4500),
    })
  }
  async function change(id: string, method: 'PUT' | 'DELETE') {
    const response = await contact(id, method)
    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 404) throw Error('云端采集尚未支持定向追踪')
      if (response.status === 409) throw Error('云端追踪已达到数量上限')
      throw Error('云端暂时无法确认')
    }
    confirmed.parse(await response.json())
  }
  const status = (id: string): PublicWatchStatus => {
    const row = store.cloudWatchRows().find((value) => value.id === id)
    return row
      ? {
          state: !row.desired ? 'removing' : row.applied ? 'active' : 'pending',
          checked: row.checked,
          error: row.error,
        }
      : { state: 'off', checked: null, error: null }
  }
  async function reconcile() {
    let count = 0
    for (const row of store.cloudWatchRows()) {
      if (stopped) break
      const { id, version } = row
      let applied = !!row.applied
      try {
        if (!row.desired) {
          await change(id, 'DELETE')
          store.removeCloudWatch(id, version)
          continue
        }
        if (!applied) {
          await change(id, 'PUT')
          applied = true
          store.markCloudWatch(id, version, true, null)
        }
        let cursor = row.cursor
        for (let page = 0; page < 20 && !stopped; page++) {
          const response = await contact(id, 'GET', cursor)
          if (!response.ok) {
            await response.body?.cancel()
            if (response.status === 404) {
              applied = false
              throw Error('云端记录待恢复')
            }
            throw Error('云端暂时无法确认')
          }
          const data = watchPage.parse(await response.json())
          const now = Date.now()
          if (
            (data.checked !== null && data.checked > now + 300000) ||
            (data.more && !data.points.length) ||
            data.points.some(
              (point, i) =>
                point.time <= (data.points[i - 1]?.time ?? cursor) ||
                data.checked === null ||
                point.time > data.checked,
            )
          )
            throw Error('云端报价响应异常')
          count += store.recordCloudWatch(id, version, data.checked, data.error, data.points)
          if (!data.more) break
          cursor = data.points.at(-1)!.time
        }
      } catch (error) {
        const message =
          error instanceof Error && /^云端/.test(error.message) ? error.message : '云端暂时无法确认'
        store.markCloudWatch(id, version, applied, message)
      }
    }
    return count
  }
  const sync = () =>
    stopped
      ? Promise.resolve(0)
      : (flight ??= reconcile().finally(() => {
          flight = undefined
        }))
  const timer = setInterval(() => void sync().catch(() => console.error('云端定向追踪同步失败')), 60_000)
  timer.unref()
  return {
    status,
    sync,
    async stop() {
      stopped = true
      clearInterval(timer)
      await flight?.catch(() => {})
    },
  }
}
