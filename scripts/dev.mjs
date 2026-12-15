import { spawn } from 'node:child_process'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'vite'
const health = 'http://127.0.0.1:3788/api/health'
const probe = () => fetch(health, { signal: AbortSignal.timeout(1200) }).catch(() => null)
if (await probe()) throw Error('开发端口 3788 正在使用，请先停止旧开发服务')
const api = spawn(process.execPath, ['--watch', 'server/start.ts'], {
  env: { ...process.env, PORT: '3788', DEV: '1', DATA_DIR: '.local/dev' },
  stdio: 'inherit',
})
try {
  const deadline = Date.now() + 60000
  while (true) {
    if (api.exitCode !== null || Date.now() > deadline) throw Error('本机开发 API 未能就绪，请查看启动日志')
    const res = await probe()
    if (res?.ok && (await res.json()).app === 'yangmao') break
    await wait(350)
  }
  const vite = await createServer()
  await vite.listen()
  vite.printUrls()
  api.once('exit', () => vite.close())
  process.once('exit', () => api.kill())
  process.once('SIGINT', () => api.kill())
} catch (err) {
  api.kill()
  throw err
}
