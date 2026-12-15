import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import {
  publicWatchHeader,
  publicWatchIdPattern,
  publicWatchLimit,
  publicWatchPath,
} from '../src/cloud-watch.ts'
import { pullSuningPrices } from './suning.ts'

const priceInterval = 30 * 60_000
const liveDays = 30 * 86400000
const pageSize = 100
type Watch = { id: string; generation: string; checked: number | null; error: string | null }

export function publicWatches(db: DatabaseSync, read = pullSuningPrices, clock = Date.now) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS public_watch(id TEXT PRIMARY KEY,generation TEXT NOT NULL,checked INTEGER,error TEXT);
    CREATE TABLE IF NOT EXISTS public_watch_prices(
      id TEXT NOT NULL, time INTEGER NOT NULL, price INTEGER NOT NULL, PRIMARY KEY(id,time)
    );
    CREATE INDEX IF NOT EXISTS public_watch_age ON public_watch_prices(time);
  `)
  const lookup = (id: string) =>
    db.prepare('SELECT * FROM public_watch WHERE id=?').get(id) as Watch | undefined
  let flight: Promise<void> | undefined
  async function collect() {
    const now = clock()
    db.prepare('DELETE FROM public_watch_prices WHERE time<?').run(now - liveDays)
    const due = db
      .prepare('SELECT * FROM public_watch WHERE checked IS NULL OR checked<=?')
      .all(now - priceInterval) as Watch[]
    if (!due.length) return
    let prices: Awaited<ReturnType<typeof read>> | undefined
    try {
      prices = await read(
        due.map((row) => {
          const [vendor, id] = row.id.slice(1).split('-')
          return { vendor, id }
        }),
      )
    } catch {
      /* Keep previous history when the public source fails. */
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const row of due) {
        const current = prices?.get(row.id)
        const error = current ? null : prices ? '苏宁当前未返回上海公开报价' : '苏宁公开报价暂时不可用'
        const changed = db
          .prepare('UPDATE public_watch SET checked=?,error=? WHERE id=? AND generation=?')
          .run(now, error, row.id, row.generation).changes
        if (changed && current)
          db.prepare('INSERT OR IGNORE INTO public_watch_prices VALUES(?,?,?)').run(
            row.id,
            now,
            current.price,
          )
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  function refresh() {
    return (flight ??= collect().finally(() => {
      flight = undefined
    }))
  }
  function routes(req: IncomingMessage, res: ServerResponse, path: string, search?: string) {
    if (!path.startsWith(publicWatchPath)) return false
    const id = path.slice(publicWatchPath.length)
    const reply = (status: number, data: unknown = {}) => {
      res.statusCode = status
      res.end(JSON.stringify(data))
      return true
    }
    if (
      !req.headers.host?.match(/^127\.0\.0\.1(?::\d+)?$/) ||
      req.headers.origin ||
      req.headers[publicWatchHeader.toLowerCase()] !== '1'
    )
      return reply(403)
    if (
      !publicWatchIdPattern.test(id) ||
      req.headers['transfer-encoding'] ||
      (req.headers['content-length'] && req.headers['content-length'] !== '0')
    )
      return reply(400)
    const row = lookup(id)
    if (req.method === 'GET') {
      const params = new URLSearchParams(search)
      const after = Number(params.get('after') ?? '0')
      if (!Number.isSafeInteger(after) || after < 0 || params.size > Number(params.has('after')))
        return reply(400)
      if (!row) return reply(404)
      const cutoff = Math.max(after, clock() - liveDays)
      const points = db
        .prepare('SELECT time,price FROM public_watch_prices WHERE id=? AND time>? ORDER BY time LIMIT ?')
        .all(id, cutoff, pageSize + 1)
      return reply(200, {
        checked: row.checked,
        error: row.error,
        points: points.slice(0, pageSize),
        more: points.length > pageSize,
      })
    }
    if (search !== undefined) return reply(400)
    if (req.method === 'PUT') {
      if (!row) {
        const count = db.prepare('SELECT count(*) AS n FROM public_watch').get()!
        if (Number(count.n) >= publicWatchLimit) return reply(409)
        db.prepare('INSERT INTO public_watch(id,generation) VALUES(?,?)').run(id, randomUUID())
      }
      return reply(200, { ok: true })
    }
    if (req.method === 'DELETE') {
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('DELETE FROM public_watch_prices WHERE id=?').run(id)
        db.prepare('DELETE FROM public_watch WHERE id=?').run(id)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return reply(200, { ok: true })
    }
    return reply(405)
  }
  return { routes, refresh }
}
