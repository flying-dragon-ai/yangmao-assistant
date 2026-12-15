import { resolve, join, dirname } from 'node:path'
import { mkdirSync, existsSync, writeFileSync, rmSync } from 'node:fs'
import { createApp } from './api.ts'
import { dailyLogger, pruneLocalLogs } from './local-logs.ts'
async function start() {
  const dir = resolve(process.env.DATA_DIR || 'data')
  mkdirSync(dir, { recursive: true })
  const portable = process.env.PORTABLE === '1'
  let logTimer: NodeJS.Timeout | undefined
  if (portable) {
    const logs = join(dirname(dir), 'logs')
    globalThis.console = dailyLogger(logs)
    const pruneLogs = () => {
      try {
        pruneLocalLogs(logs, Date.now())
      } catch {
        console.error('本机日志清理失败')
      }
    }
    pruneLogs()
    logTimer = setInterval(pruneLogs, 60 * 60_000)
    logTimer.unref()
  }
  const { app, jobs, store } = createApp(join(dir, 'yangmao.sqlite'), { dev: process.env.DEV === '1' })
  app.addHook('onClose', async () => clearInterval(logTimer))
  const address = await app.listen({ host: '127.0.0.1', port: Number(process.env.PORT || 3787) })
  console.log('羊毛助手  ' + address)
  if (portable) {
    const active = join(dir, 'active'),
      stop = join(dir, 'stop')
    rmSync(stop, { force: true })
    writeFileSync(active, String(process.pid))
    const timer = setInterval(() => {
      if (!existsSync(stop)) return
      clearInterval(timer)
      rmSync(stop, { force: true })
      void app.close()
    }, 350)
    timer.unref()
    process.once('exit', () => rmSync(active, { force: true }))
  }
  const config = store.readConfig()
  if (config.auto && Date.now() - (store.state().runs[0]?.time || 0) > config.interval * 60000)
    void jobs.refresh().catch(console.error)
  else jobs.schedule()
  process.once('SIGINT', () => void app.close())
  process.once('SIGTERM', () => void app.close())
}
start().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
