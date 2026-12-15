import { pull } from './sources.ts'
import { reviews } from './article.ts'
import { notifyWindows } from './windows.ts'
import { catalogSources, type Run } from '../src/model.ts'
import type { Store } from './store.ts'

export function scheduler(store: Store, fetcher = pull, sync?: () => Promise<unknown>) {
  let timer: NodeJS.Timeout | undefined, flight: Promise<Run[]> | undefined
  let next: number | null = null
  let stopped = false
  const articles = reviews(store)
  function schedule() {
    clearTimeout(timer)
    const { auto, interval } = store.readConfig()
    if (!auto || stopped || flight) {
      next = null
      return
    }
    const delay = interval * 60000
    next = Date.now() + delay
    timer = setTimeout(() => void refresh().catch(console.error), delay)
    timer.unref()
  }
  async function collect() {
    const before = store.state().notices[0]?.id ?? 0
    const settled = await Promise.allSettled(catalogSources.map((s) => fetcher(s)))
    const time = Date.now()
    const runs = settled.map((result, i) => {
      if (result.status === 'fulfilled' && result.value.length)
        return store.record(catalogSources[i], result.value, time)
      const error =
        result.status === 'rejected' ? String(result.reason.message || '网络错误') : '未发现有效商品'
      return store.record(catalogSources[i], [], time, error.slice(0, 120))
    })
    if (runs.some((r) => r.error)) {
      const failed = runs
        .filter((r) => r.error)
        .map((r) => r.source)
        .join('、')
      const prev = store.state().notices[0]
      if (!prev || prev.title !== failed + ' 暂时无法更新' || time - prev.time > 86400000)
        store.notify(failed + ' 暂时无法更新', '已保留历史报价。可在系统设置中查看采集记录。')
    }
    if (fetcher === pull) await articles.missing(time)
    // Local observations trigger notifications. Historical imports remain silent.
    if (sync && store.readConfig().cloud) {
      try {
        await sync()
      } catch {
        const last = store.state().notices.find((n) => n.title === '云端暂时不可用')
        if (!last || Date.now() - last.time > 86400000)
          store.notify('云端暂时不可用', '请检查私有隧道。本机采集继续运行。')
      }
    }
    const count = (store.state().notices[0]?.id ?? 0) - before
    if (count > 0 && store.readConfig().windows) {
      try {
        await notifyWindows(count)
      } catch {
        store.notify('桌面通知未发送', '站内消息已保留，请检查 Windows 通知权限。')
      }
    }
    return runs
  }
  function refresh() {
    if (stopped) return Promise.resolve([])
    if (!flight) {
      clearTimeout(timer)
      next = null
      flight = collect().finally(() => {
        flight = undefined
        schedule()
      })
    }
    return flight
  }
  return {
    refresh,
    review: articles.check,
    schedule,
    summary: () => ({ next, busy: !!flight }),
    stop: async () => {
      stopped = true
      clearTimeout(timer)
      await articles.stop()
      await flight
    },
  }
}
