import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { screenshotLimit, screenshotRetention, type AccountScreenshot } from '../src/evidence.ts'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const fileName = new RegExp(`^(${uuid})_(${uuid})\\.png$`)
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82])
const pngEnd = Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130])

function isPng(bytes: unknown): bytes is Buffer {
  if (!Buffer.isBuffer(bytes) || bytes.length < 57 || bytes.length > screenshotLimit) return false
  if (!bytes.subarray(0, 16).equals(pngHeader) || !bytes.subarray(-12).equals(pngEnd)) return false
  const width = bytes.readUInt32BE(16)
  const height = bytes.readUInt32BE(20)
  return width > 0 && width <= 2048 && height > 0 && height <= 2048
}

export function localScreenshots(folder: string, clock = Date.now) {
  function entries(account?: string) {
    try {
      const root = lstatSync(folder)
      if (!root.isDirectory() || root.isSymbolicLink()) throw Error('本机截图目录不可用')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw error
    }
    return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
      const match = fileName.exec(entry.name)
      if (!entry.isFile() || !match || (account && match[1] !== account)) return []
      const file = join(folder, entry.name)
      try {
        const stat = lstatSync(file)
        if (!stat.isFile() || stat.size > screenshotLimit) return []
        const created = Math.floor(stat.mtimeMs)
        return [{ id: match[2], file, created, expires: created + screenshotRetention }]
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw error
      }
    })
  }
  function remove(file: string) {
    try {
      unlinkSync(file)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
  }
  return {
    list(account: string): AccountScreenshot[] {
      const now = clock()
      return entries(account)
        .filter((row) => row.expires > now)
        .sort((a, b) => b.created - a.created)
        .map(({ id, created, expires }) => ({ id, created, expires }))
    },
    read(account: string, shot: string) {
      const row = entries(account).find(({ id, expires }) => id === shot && expires > clock())
      return row ? readFileSync(row.file) : null
    },
    save(account: string, bytes: unknown) {
      if (!isPng(bytes)) return null
      const valid = z.uuid().parse(account)
      mkdirSync(folder, { recursive: true })
      const root = lstatSync(folder)
      if (!root.isDirectory() || root.isSymbolicLink()) throw Error('本机截图目录不可用')
      const id = randomUUID()
      writeFileSync(join(folder, valid + '_' + id + '.png'), bytes, { flag: 'wx', mode: 0o600 })
      return id
    },
    clear(account?: string) {
      const rows = entries(account)
      for (const row of rows) remove(row.file)
      return rows.length
    },
    prune() {
      const now = clock()
      for (const row of entries()) if (row.expires <= now) remove(row.file)
    },
  }
}
