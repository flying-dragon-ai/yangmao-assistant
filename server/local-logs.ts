import { Console } from 'node:console'
import { Writable } from 'node:stream'
import { appendFileSync, lstatSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { dateInChina } from '../src/savings.ts'

const dayMs = 86400000
const retention = 14
export function pruneLocalLogs(root: string, now: number) {
  const oldest = dateInChina(now - (retention - 1) * dayMs)
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const day = /^(?:app|launcher)-(\d{4}-\d{2}-\d{2})\.log$/.exec(entry.name)?.[1]
    const path = join(root, entry.name)
    if (
      (day && day < oldest) ||
      (entry.name === 'app.log' && lstatSync(path).mtimeMs <= now - retention * dayMs)
    )
      unlinkSync(path)
  }
}

export function dailyLogger(root: string, original = console) {
  mkdirSync(root, { recursive: true })
  const output = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      const now = Date.now()
      try {
        const path = join(root, 'app-' + dateInChina(now) + '.log')
        appendFileSync(path, new Date(now).toISOString() + ' ' + chunk.toString('utf8'), { mode: 0o600 })
      } catch {
        original.error('本机日志无法写入')
      }
      callback()
    },
  })
  return new Console({ stdout: output, stderr: output, colorMode: false })
}
