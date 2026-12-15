// Standalone public catalogue. No local account, notification or transaction routes.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { sources, sourcePrefixes } from '../src/model.ts'
import { pull } from './sources.ts'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
const dir = process.env.DATA_DIR || '.local/cloud'
mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(join(dir, 'catalog.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,created INTEGER NOT NULL,source TEXT NOT NULL,items TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS created_ix ON events(created);
 CREATE TABLE IF NOT EXISTS logs(source TEXT PRIMARY KEY, checked INTEGER NOT NULL, found INTEGER NOT NULL, status TEXT NOT NULL);`)
const stats = () => db.prepare('select * from logs order by source').all()
const summary = () => db.prepare('select min(seq) first, max(seq) last,count(*) batches from events').get()
let busy = false
const period = 30 * 60 * 1000
async function refresh() {
  if (busy) return
  busy = true
  try {
    for (const s of sources) {
      const now = Date.now()
      const prior = stats().find((row) => row.source === s)
      if (prior && now - Number(prior.checked) < period) continue
      let found = 0
      let status = 'ok'
      try {
        const items = await pull(s)
        if (!items.length) throw Error('Empty')
        db.prepare('insert into events(created,source,items) values(?,?,?)').run(
          now,
          s,
          JSON.stringify(items),
        )
        found = items.length
      } catch (e) {
        status = e instanceof Error ? e.message.slice(0, 100) : '请求失败'
      }
      db.prepare('insert or replace into logs values(?,?,?,?)').run(s, now, found, status)
      console.log(JSON.stringify({ source: s, checked: now, found, status }))
    }
    db.prepare('delete from events where created<?').run(Date.now() - 30 * 86400000)
  } finally {
    busy = false
  }
}
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  const [path, search] = String(req.url).split('?')
  if (req.method === 'GET' && path === '/health') {
    res.end(JSON.stringify({ app: 'yangmao-catalog', busy, stats: stats(), ...summary() }))
    return
  }
  if (req.method === 'GET' && path === '/catalog') {
    const params = new URLSearchParams(search)
    const after = Number(params.get('after') || 0)
    const prefixes = new Set(params.get('sources') ?? 'gz')
    const available = sources.filter((source) => prefixes.has(sourcePrefixes[source]))
    if (Number.isSafeInteger(after) && after >= 0 && available.length && available.length === prefixes.size) {
      const placeholders = available.map(() => '?').join(',')
      const rows = db
        .prepare(
          'select * from events where seq>? and source in (' + placeholders + ') order by seq limit 10',
        )
        .all(after, ...available)
      res.end(
        JSON.stringify({
          ...summary(),
          events: rows.map((r) => ({ ...r, items: JSON.parse(String(r.items)) })),
        }),
      )
      return
    }
  }
  res.statusCode = 404
  res.end('{}')
})
server.listen(
  Number(process.env.PORT || 17391),
  process.env.COLLECTOR_CONTAINER === '1' ? '0.0.0.0' : '127.0.0.1',
)
const collect = () => refresh().catch((e) => console.error('采集失败', e.message))
const timer = setInterval(collect, 60000)
void collect()
process.once('SIGTERM', () => {
  clearInterval(timer)
  server.close()
  process.exitCode = 0
})
