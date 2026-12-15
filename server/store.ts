import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import type { Account, Alarm, Entry } from '../src/model.ts'
import {
  checkoutCondition,
  comparable,
  type CheckoutCondition,
  type CheckoutEvidence,
  type Receipt,
  type Statement,
} from '../src/check.ts'
import { sql, type SQL } from 'drizzle-orm'
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'
import {
  yuan,
  type Item,
  type Source,
  type Tracking,
  type Config,
  type Notice,
  type Run,
  type Point,
} from '../src/model.ts'
import type { Offer } from './sources.ts'

const dialect = new SQLiteSyncDialect()
export function openStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT, platform TEXT, category TEXT, price INTEGER NOT NULL CHECK (price > 0), offer TEXT, url TEXT, buy TEXT, image TEXT, checked INTEGER, firstSeen INTEGER);
 CREATE TABLE IF NOT EXISTS tracking (id TEXT PRIMARY KEY REFERENCES items, target INTEGER, created INTEGER, product TEXT, lastSeen INTEGER, note TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY REFERENCES tracking(id) ON DELETE CASCADE, time INTEGER);
 CREATE TABLE IF NOT EXISTS checks(id INTEGER PRIMARY KEY,deal TEXT REFERENCES items,time INTEGER,detail TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS checks_deal ON checks(deal,time DESC);
 CREATE UNIQUE INDEX IF NOT EXISTS checks_evidence ON checks(deal,json_extract(detail,'$.evidenceKey')) WHERE json_extract(detail,'$.evidenceKey') IS NOT NULL;
 CREATE TABLE IF NOT EXISTS checkout_watches(deal TEXT PRIMARY KEY REFERENCES tracking(id) ON DELETE CASCADE, scope TEXT NOT NULL, target INTEGER NOT NULL, lastObserved INTEGER NOT NULL, low INTEGER);
 CREATE TABLE IF NOT EXISTS prices(id TEXT REFERENCES items, time INTEGER, price INTEGER, PRIMARY KEY (id,time));
 CREATE TABLE IF NOT EXISTS activity(source TEXT,time INTEGER,found INTEGER,added INTEGER,error TEXT);
 CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY, title TEXT,body TEXT,deal TEXT,time INTEGER,seen INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT);
 CREATE TABLE IF NOT EXISTS sync(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER,updated INTEGER);
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, platform TEXT, name TEXT, bucket TEXT, paused INTEGER, UNIQUE(platform,name));
 CREATE TABLE IF NOT EXISTS alarms(deal TEXT PRIMARY KEY REFERENCES items,due INTEGER NOT NULL,state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT,label TEXT,kind TEXT,requested INTEGER,settled INTEGER,time INTEGER,UNIQUE(platform,kind,label));
 CREATE INDEX IF NOT EXISTS checked ON items(checked DESC);
 CREATE INDEX IF NOT EXISTS activity_time ON activity(time DESC);
 PRAGMA user_version=1;`)
  tx(() => {
    const entryVersion = db
      .prepare("SELECT COUNT(*) AS found FROM pragma_table_info('entries') WHERE name = 'voidedAt'")
      .get()
    if (entryVersion?.found) return
    db.exec(`
      ALTER TABLE entries RENAME TO entries_before_metadata;
      CREATE TABLE entries(id INTEGER PRIMARY KEY AUTOINCREMENT, platform TEXT NOT NULL, label TEXT NOT NULL,
        kind TEXT NOT NULL, requested INTEGER NOT NULL, settled INTEGER, time INTEGER NOT NULL,
        account TEXT, category TEXT, settledAt INTEGER, voidedAt INTEGER);
      INSERT INTO entries(id,platform,label,kind,requested,settled,time)
        SELECT id,platform,label,kind,requested,settled,time FROM entries_before_metadata;
      DROP TABLE entries_before_metadata;
      CREATE UNIQUE INDEX entries_identity ON entries(platform, kind, label, coalesce(account, ''));`)
  })
  function prepare(q: SQL) {
    const { sql: text, params } = dialect.sqlToQuery(q)
    return { stmt: db.prepare(text), args: params as SQLInputValue[] }
  }
  function rows<T>(q: SQL): T[] {
    const { stmt, args } = prepare(q)
    return stmt.all(...args) as T[]
  }
  function execute(q: SQL) {
    const { stmt, args } = prepare(q)
    return stmt.run(...args)
  }
  function tx<T>(fn: () => T) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const val = fn()
      db.exec('COMMIT')
      return val
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  const get = (id: string) => rows<Item>(sql`select * from items where id=${id}`)[0]
  type CheckoutWatch = { scope: string; target: number; lastObserved: number; low: number | null }
  const checkoutWatch = (id: string) =>
    rows<CheckoutWatch>(sql`SELECT * FROM checkout_watches WHERE deal=${id}`)[0]
  function notify(title: string, body: string, deal: string | null = null) {
    const time = Date.now()
    const result = execute(
      sql`insert into notices(title,body,deal,time) values (${title},${body},${deal},${time})`,
    )
    return { id: Number(result.lastInsertRowid), title, body, deal, time, seen: false }
  }
  function record(
    source: Source,
    items: Offer[],
    time: number,
    error: string | null = null,
    seq?: number,
    single = false,
  ) {
    return tx(() => {
      let added = 0
      const config = readConfig()
      for (const x of items) {
        const previous = get(x.id)
        if (previous && previous.checked >= time) {
          execute(sql`INSERT OR IGNORE INTO prices VALUES(${x.id},${time},${x.price})`)
          continue
        }
        if (!previous) added++
        if (seq === undefined) {
          const keyword = config.keywords?.find((word) =>
            [x.title, x.platform, x.category, x.offer].join(' ').toLowerCase().includes(word.toLowerCase()),
          )
          if (!previous && keyword)
            notify(
              '订阅更新 · ' + keyword,
              x.platform + ' · ' + x.title + ' · 来源报价 ¥' + yuan(x.price),
              x.id,
            )
          if (
            previous &&
            previous.price > x.price &&
            config.priceHints &&
            rows(sql`SELECT id FROM tracking WHERE id=${x.id}`).length
          ) {
            notify(
              '来源报价下降 · 待核价',
              x.title + ' · ¥' + yuan(previous.price) + ' → ¥' + yuan(x.price) + '，以商城实际结算为准。',
              x.id,
            )
          }
        }
        execute(sql`INSERT INTO items VALUES (${x.id},${source},${x.title},${x.platform},${x.category},${x.price},${x.offer},${x.url},${x.buy},${x.image},${time},${time})
 ON CONFLICT(id) DO UPDATE SET title=excluded.title,price=excluded.price,platform=excluded.platform,category=excluded.category,offer=excluded.offer,buy=excluded.buy,image=excluded.image,checked=excluded.checked`)
        execute(sql`INSERT OR IGNORE INTO prices VALUES(${x.id},${time},${x.price})`)
        execute(sql`UPDATE tracking SET lastSeen=${time},note='本次已收录' WHERE id=${x.id}`)
      }
      if (single) return { source, time, found: items.length, added, error }
      if (seq !== undefined) {
        execute(sql`INSERT OR REPLACE INTO sync values(1,${seq},${Date.now()})`)
        return { source, time, found: items.length, added, error }
      }
      const note = error ? '本次采集失败' : '本次列表未收录，保留上次报价'
      execute(
        sql`UPDATE tracking SET note=${note} WHERE id IN (SELECT id FROM items WHERE source=${source} AND checked<${time})`,
      )
      execute(sql`INSERT INTO activity VALUES(${source},${time},${items.length},${added},${error})`)
      execute(sql`DELETE FROM activity WHERE time<${time - 90 * 86400000}`)
      return { source, time, found: items.length, added, error }
    })
  }
  function readConfig(): Config {
    const row = rows<{ value: string }>(sql`SELECT value FROM config WHERE id=1`)[0]
    return row ? JSON.parse(row.value) : { interval: 30, desktop: false, auto: true }
  }
  const sync = () =>
    rows<{ cursor: number; updated: number }>(sql`SELECT cursor,updated FROM sync WHERE id=1`)[0] || {
      cursor: 0,
      updated: 0,
    }
  function state() {
    return {
      entries: rows<Entry>(
        sql`SELECT e.*, c.expires FROM entries e LEFT JOIN coupon_expiry c ON c.entry=e.id ORDER BY e.time DESC`,
      ),
      alarms: rows<Alarm>(sql`SELECT * FROM alarms ORDER BY due`),
      accounts: rows<Account>(
        sql`SELECT id,platform,name,bucket as "group",paused FROM accounts ORDER BY bucket,platform,name`,
      ).map((a) => ({ ...a, paused: !!a.paused })),
      items: rows<Item>(
        sql`SELECT * FROM items WHERE id IN (SELECT id FROM items ORDER BY checked DESC LIMIT 300) OR id IN (SELECT id FROM tracking) OR id IN (SELECT deal FROM notices WHERE deal IS NOT NULL ORDER BY id DESC LIMIT 100) OR id IN (SELECT deal FROM alarms) ORDER BY checked DESC, rowid`,
      ),
      tracking: rows<Tracking & { checkoutScope: string | null }>(
        sql`SELECT t.*, r.time AS lastReview, w.scope AS checkoutScope
          FROM tracking t LEFT JOIN reviews r ON r.id=t.id LEFT JOIN checkout_watches w ON w.deal=t.id
          ORDER BY created DESC`,
      ).map(({ checkoutScope, ...tracking }) => ({
        ...tracking,
        checkoutCondition: checkoutScope ? (JSON.parse(checkoutScope) as CheckoutCondition) : null,
      })),
      notices: rows<Notice>(sql`SELECT * FROM notices ORDER BY id DESC LIMIT 100`).map((n) => ({
        ...n,
        seen: !!n.seen,
      })),
      runs: rows<Run>(sql`SELECT * FROM activity ORDER BY time DESC LIMIT 50`),
      config: readConfig(),
      sync: sync(),
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS coupon_expiry(
    entry INTEGER PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL, notified INTEGER NOT NULL DEFAULT 0
  );`)
  return {
    addEntry: (x: Omit<Entry, 'time' | 'id' | 'voidedAt'>) =>
      tx(() => {
        const result = execute(
          sql`INSERT OR IGNORE INTO entries(platform,label,kind,requested,settled,time,account,category,settledAt)
          VALUES(${x.platform},${x.label},${x.kind},${x.requested},${x.settled},${Date.now()},${x.account},${x.category},${x.settledAt})`,
        )
        if (result.changes && x.expires)
          execute(
            sql`INSERT INTO coupon_expiry(entry,expires) VALUES(${Number(result.lastInsertRowid)},${x.expires})`,
          )
        return result.changes
      }),
    settle: (id: number, n: number, at: number) =>
      execute(
        sql`UPDATE entries SET settled=${n},settledAt=${at} WHERE id=${id} AND voidedAt IS NULL AND settled IS NULL AND requested>=${n}`,
      ).changes,
    voidEntry: (id: number) =>
      execute(sql`UPDATE entries SET voidedAt=${Date.now()} WHERE id=${id} AND voidedAt IS NULL`).changes,
    removeEntry: (id: number) => execute(sql`DELETE FROM entries WHERE id=${id}`),
    setAlarm: (id: string, due: number) =>
      execute(sql`INSERT OR REPLACE INTO alarms VALUES(${id},${due},'pending')`),
    cancelAlarm: (id: string) => execute(sql`DELETE FROM alarms WHERE deal=${id}`),
    nextAlarm: () =>
      rows<{ due: number }>(sql`SELECT due FROM (
        SELECT due FROM alarms WHERE state='pending'
        UNION ALL
        SELECT c.expires - 86400000 AS due FROM coupon_expiry c JOIN entries e ON e.id=c.entry
          WHERE c.notified=0 AND e.voidedAt IS NULL AND e.settled IS NULL)
        ORDER BY due LIMIT 1`)[0]?.due,
    fire: (now: number) =>
      tx(() => {
        let sent = 0
        for (const a of rows<Alarm>(sql`SELECT * FROM alarms WHERE state='pending' AND due<=${now}`)) {
          const missed = now - a.due > 60000
          if (!missed) {
            notify('开抢时间到了', get(a.deal).title + ' · 请在商城确认价格与库存。', a.deal)
            sent++
          }
          execute(sql`UPDATE alarms SET state=${missed ? 'missed' : 'sent'} WHERE deal=${a.deal}`)
        }
        for (const entry of rows<{
          id: number
          platform: string
          label: string
          expires: number
        }>(sql`SELECT e.id,e.platform,e.label,c.expires
          FROM coupon_expiry c JOIN entries e ON e.id=c.entry
          WHERE c.notified=0 AND e.voidedAt IS NULL AND e.settled IS NULL AND c.expires<=${now + 86400000}`)) {
          execute(sql`UPDATE coupon_expiry SET notified=1 WHERE entry=${entry.id}`)
          if (entry.expires <= now) continue
          const deadline = new Date(entry.expires).toLocaleString('zh-CN', {
            timeZone: 'Asia/Shanghai',
            hour12: false,
          })
          notify('优惠券将到期', entry.platform + ' · ' + entry.label + ' · ' + deadline + ' 到期')
          sent++
        }
        return sent
      }),
    addAccount: (input: Pick<Account, 'platform' | 'group' | 'name'>) =>
      execute(
        sql`INSERT OR IGNORE INTO accounts VALUES(${randomUUID()},${input.platform},${input.name},${input.group},0)`,
      ).changes,
    pauseAccount: (id: string, paused: boolean) =>
      execute(sql`UPDATE accounts SET paused=${Number(paused)} WHERE id=${id}`).changes,
    removeAccount: (id: string) => execute(sql`DELETE FROM accounts WHERE id=${id}`).changes,
    checks: (deal: string): Receipt[] =>
      rows<{ id: number; time: number; detail: string }>(
        sql`SELECT id,time,detail FROM checks WHERE deal=${deal} ORDER BY time DESC,id DESC LIMIT 100`,
      ).map((r) => ({ ...JSON.parse(r.detail), id: r.id, time: r.time })),
    checkStatement: (statement: Statement, evidence?: CheckoutEvidence, pin?: boolean) =>
      tx(() => {
        const now = Date.now()
        const { deal, due, subtotal, discount, freight, extra } = statement
        const condition = checkoutCondition(statement)
        const evidenceKey = evidence
          ? createHash('sha256')
              .update(JSON.stringify([condition, evidence.observed, due, subtotal, discount, freight, extra]))
              .digest('hex')
          : undefined
        const created = execute(
          sql`INSERT OR IGNORE INTO checks(deal,time,detail) VALUES(${deal},${now},${JSON.stringify({ ...statement, evidence, evidenceKey })})`,
        ).changes
        if (!created || !evidence) return null
        const { observed } = evidence
        const target = rows<{ target: number | null }>(sql`SELECT target FROM tracking WHERE id=${deal}`)[0]
          ?.target
        if (!target || now - observed > readConfig().interval * 60000) return null
        const watch = checkoutWatch(deal)
        if (watch && observed <= watch.lastObserved) return null
        const same = watch && comparable(JSON.parse(watch.scope), condition)
        if (!same && !pin) return null
        const low = same && watch.target === target ? watch.low : null
        const notifyNow = due <= target && (low === null || due < low)
        execute(
          sql`INSERT OR REPLACE INTO checkout_watches VALUES(${deal},${JSON.stringify(condition)},${target},${observed},${notifyNow ? due : low})`,
        )
        if (!notifyNow) return null
        const title = low === null ? '结算复核已达目标价' : '结算复核出现新低'
        return notify(
          title,
          `¥${yuan(due)} · ${statement.variant} × ${statement.quantity} · ${statement.region} · 用户已对照结算页`,
          deal,
        )
      }),
    clearCheckoutWatch: (id: string) => execute(sql`DELETE FROM checkout_watches WHERE deal=${id}`),
    watching: (id: string) => !!rows(sql`SELECT id FROM tracking WHERE id=${id}`).length,
    missing: (since: number) =>
      rows<{ id: string }>(
        sql`SELECT t.id FROM tracking t JOIN items i ON i.id=t.id LEFT JOIN reviews r ON t.id=r.id WHERE i.checked<${since} ORDER BY r.time,t.created LIMIT 6`,
      ),
    reviewed: (id: string, time: number, note: string) =>
      tx(() => {
        execute(sql`INSERT OR REPLACE INTO reviews VALUES (${id},${time})`)
        execute(sql`UPDATE tracking SET note=${note} WHERE id=${id}`)
      }),
    reviewTime: (id: string) => rows<{ time: number }>(sql`SELECT time FROM reviews WHERE id=${id}`)[0]?.time,
    get,
    notify,
    record,
    readConfig,
    state,
    sync,
    history: (id: string) => rows<Point>(sql`SELECT time,price FROM prices WHERE id=${id} ORDER BY time`),
    save: (id: string, target: number | null, product: string | null) => {
      const item = get(id)
      if (!item) throw new Error('商品不存在')
      tx(() => {
        execute(sql`DELETE FROM checkout_watches
          WHERE deal=${id} AND (${target} IS NULL OR ${product} IS NOT (SELECT product FROM tracking WHERE id=${id}))`)
        execute(sql`INSERT INTO tracking VALUES(${id},${target},${Date.now()},${product},${item.checked},'已保存来源报价')
          ON CONFLICT(id) DO UPDATE SET target=excluded.target,product=excluded.product`)
      })
    },
    remove: (id: string) => execute(sql`DELETE FROM tracking WHERE id=${id}`),
    seen: () => execute(sql`UPDATE notices SET seen=1`),
    configure: (config: Config) =>
      execute(sql`INSERT OR REPLACE INTO config VALUES(1,${JSON.stringify(config)})`),
    close: () => db.close(),
  }
}
export type Store = ReturnType<typeof openStore>
