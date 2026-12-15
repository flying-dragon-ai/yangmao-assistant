// Standalone public catalogue. No local account, notification or transaction routes.
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { catalogSources, sourcePrefixes } from '../src/model.ts'
import { pull } from './sources.ts'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { publicWatches } from './public-watch.ts'
const dir = process.env.DATA_DIR || '.local/cloud'
mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(join(dir, 'catalog.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,created INTEGER NOT NULL,source TEXT NOT NULL,items TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS created_ix ON events(created);
 CREATE TABLE IF NOT EXISTS logs(source TEXT PRIMARY KEY, checked INTEGER NOT NULL, found INTEGER NOT NULL, status TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS retention(id INTEGER PRIMARY KEY CHECK(id=1), expiredThrough INTEGER NOT NULL);
 INSERT OR IGNORE INTO retention VALUES(1,0);
 UPDATE retention SET expiredThrough=max(expiredThrough,coalesce(
   (SELECT min(seq)-1 FROM events), (SELECT seq FROM sqlite_sequence WHERE name='events'), 0)) WHERE id=1;`)
const publicWatch = publicWatches(db)
const stats = () => db.prepare('select * from logs order by source').all()
const summary = () =>
  db
    .prepare(
      `SELECT min(seq) first, nullif(max(coalesce(max(seq),0),expiredThrough),0) last,
      count(seq) batches, expiredThrough FROM retention LEFT JOIN events ON 1=1 WHERE retention.id=1`,
    )
    .get()
function expire() {
  const cutoff = Date.now() - 30 * 86400000
  const stale = db.prepare('SELECT max(seq) AS seq FROM events WHERE created < ?').get(cutoff)?.seq
  if (typeof stale !== 'number') return
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('UPDATE retention SET expiredThrough=max(expiredThrough,?) WHERE id=1').run(stale)
    db.prepare('DELETE FROM events WHERE created < ?').run(cutoff)
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
let busy = false
const period = 30 * 60 * 1000
async function refresh() {
  if (busy) return
  busy = true
  try {
    expire()
    for (const s of catalogSources) {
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
  } finally {
    busy = false
  }
}
const server = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  const [path, search] = String(req.url).split('?')
  try {
    if (publicWatch.routes(req, res, path, search)) return
  } catch {
    res.statusCode = 503
    res.end('{}')
    return
  }
  if (req.method === 'GET' && path === '/health') {
    res.end(JSON.stringify({ app: 'yangmao-catalog', busy, stats: stats(), ...summary() }))
    return
  }
  if (req.method === 'GET' && path === '/catalog') {
    const params = new URLSearchParams(search)
    const after = Number(params.get('after') || 0)
    const prefixes = new Set(params.get('sources') ?? 'gz')
    const available = catalogSources.filter((source) => prefixes.has(sourcePrefixes[source]))
    const limit = Number(params.get('limit') ?? '10')
    if (
      Number.isSafeInteger(after) &&
      after >= 0 &&
      available.length &&
      available.length === prefixes.size &&
      Number.isSafeInteger(limit) &&
      limit >= 1 &&
      limit <= 30
    ) {
      try {
        expire()
      } catch (err) {
        console.error('公开目录清理失败', err)
        res.statusCode = 503
        res.end('{}')
        return
      }
      const placeholders = available.map(() => '?').join(',')
      const rows = db
        .prepare('select * from events where seq>? and source in (' + placeholders + ') order by seq limit ?')
        .all(after, ...available, limit)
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
const collect = () => {
  void publicWatch.refresh().catch(() => console.error('公开商品定向采集失败'))
  void refresh().catch((e) => console.error('采集失败', e.message))
}
const timer = setInterval(collect, 60000)
void collect()
process.once('SIGTERM', () => {
  clearInterval(timer)
  server.close()
  process.exitCode = 0
})
