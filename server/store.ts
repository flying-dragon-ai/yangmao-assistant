import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { createHash, randomUUID } from 'node:crypto'
import type { Account, AccountIdentity, Alarm, Entry } from '../src/model.ts'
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
  offerPriceLabel,
  type Item,
  type Source,
  type Tracking,
  type Config,
  type Notice,
  type Run,
  type Point,
} from '../src/model.ts'
import type { Offer } from './sources.ts'
import { notificationChannels, type NotificationChannel, type WebhookEvent } from '../src/notification.ts'
import { webhookOutboxes } from './webhook.ts'
import type { PurchaseReview } from '../src/purchase.ts'
import type { ProtectionCase, ProtectionOutcome, ProtectionRequest } from '../src/protection.ts'
import type { SavedCampaigns } from './meituan-campaigns.ts'

const dialect = new SQLiteSyncDialect()
export function openStore(
  path: string,
  notificationTargets?: string | Partial<Record<NotificationChannel, string>>,
) {
  const db = new DatabaseSync(path)
  db.exec(`PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT, platform TEXT, category TEXT, price INTEGER NOT NULL CHECK (price > 0), offer TEXT, url TEXT, buy TEXT, image TEXT, checked INTEGER, firstSeen INTEGER);
 CREATE TABLE IF NOT EXISTS tracking (id TEXT PRIMARY KEY REFERENCES items, target INTEGER, created INTEGER, product TEXT, lastSeen INTEGER, note TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS verified_tracking (deal TEXT PRIMARY KEY REFERENCES tracking(id) ON DELETE CASCADE,
   product TEXT NOT NULL, title TEXT NOT NULL, buy TEXT);
 CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY REFERENCES tracking(id) ON DELETE CASCADE, time INTEGER);
 CREATE TABLE IF NOT EXISTS checks(id INTEGER PRIMARY KEY,deal TEXT REFERENCES items,time INTEGER,detail TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS checks_deal ON checks(deal,time DESC);
 CREATE UNIQUE INDEX IF NOT EXISTS checks_evidence ON checks(deal,json_extract(detail,'$.evidenceKey')) WHERE json_extract(detail,'$.evidenceKey') IS NOT NULL;
 CREATE TABLE IF NOT EXISTS checkout_watches(deal TEXT PRIMARY KEY REFERENCES tracking(id) ON DELETE CASCADE, scope TEXT NOT NULL, target INTEGER NOT NULL, lastObserved INTEGER NOT NULL, low INTEGER);
 CREATE TABLE IF NOT EXISTS prices(id TEXT REFERENCES items, time INTEGER, price INTEGER, PRIMARY KEY (id,time));
 CREATE TABLE IF NOT EXISTS activity(source TEXT,time INTEGER,found INTEGER,added INTEGER,error TEXT);
 CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY, title TEXT,body TEXT,deal TEXT,time INTEGER,seen INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT);
 CREATE TABLE IF NOT EXISTS public_campaigns(id INTEGER PRIMARY KEY CHECK(id=1), checked INTEGER NOT NULL, detail TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS sync(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER,updated INTEGER);
 CREATE TABLE IF NOT EXISTS sync_gap(id INTEGER PRIMARY KEY CHECK(id=1), through INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS cloud_watch(
   id TEXT PRIMARY KEY REFERENCES items(id), version TEXT NOT NULL, desired INTEGER NOT NULL,
   applied INTEGER NOT NULL, cursor INTEGER NOT NULL, checked INTEGER, error TEXT
 );
 CREATE TABLE IF NOT EXISTS cloud_watch_prices(
   id TEXT NOT NULL REFERENCES items(id), time INTEGER NOT NULL, price INTEGER NOT NULL, PRIMARY KEY(id,time)
 );
 CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, platform TEXT, name TEXT, bucket TEXT, paused INTEGER, UNIQUE(platform,name));
 CREATE TABLE IF NOT EXISTS account_identity(
   account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE, state TEXT NOT NULL, checked INTEGER NOT NULL
 );
 CREATE TABLE IF NOT EXISTS alarms(deal TEXT PRIMARY KEY REFERENCES items,due INTEGER NOT NULL,state TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS purchase_reviews(
   deal TEXT PRIMARY KEY REFERENCES alarms(deal) ON DELETE CASCADE, id TEXT NOT NULL UNIQUE,
   dueAt INTEGER NOT NULL, expires INTEGER NOT NULL, offer TEXT NOT NULL, status TEXT NOT NULL
 );
 CREATE TABLE IF NOT EXISTS entries(id INTEGER PRIMARY KEY AUTOINCREMENT,platform TEXT,label TEXT,kind TEXT,requested INTEGER,settled INTEGER,time INTEGER,UNIQUE(platform,kind,label));
 CREATE TABLE IF NOT EXISTS protection_cases (
   id INTEGER PRIMARY KEY, account TEXT NOT NULL, reference TEXT NOT NULL,
   paid INTEGER NOT NULL, expires INTEGER NOT NULL, UNIQUE(account, reference)
 );
 CREATE TABLE IF NOT EXISTS protection_requests (
   id INTEGER PRIMARY KEY, caseId INTEGER NOT NULL REFERENCES protection_cases(id), difference INTEGER NOT NULL,
   requested INTEGER NOT NULL, recorded INTEGER NOT NULL, outcome TEXT, credited INTEGER, decided INTEGER
 );
 CREATE INDEX IF NOT EXISTS protection_case_timeline ON protection_requests(caseId, id DESC);
 CREATE UNIQUE INDEX IF NOT EXISTS protection_one_pending ON protection_requests(caseId) WHERE outcome IS NULL;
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
  const targets =
    typeof notificationTargets === 'string' ? { webhook: notificationTargets } : (notificationTargets ?? {})
  const outboxes = webhookOutboxes(db)
  const outbox = outboxes(targets.webhook)
  const noticeOutbox = (channel: NotificationChannel) => outboxes(targets[channel])
  const activeChannels = notificationChannels.filter((channel) => targets[channel])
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
  type CaseRow = Omit<ProtectionCase, 'attempts'>
  const protectionCase = (id: number) => rows<CaseRow>(sql`SELECT * FROM protection_cases WHERE id=${id}`)[0]
  const caseAttempts = (id: number) =>
    rows<ProtectionRequest>(sql`SELECT * FROM protection_requests WHERE caseId=${id} ORDER BY id DESC`)
  type CheckoutWatch = { scope: string; target: number; lastObserved: number; low: number | null }
  const checkoutWatch = (id: string) =>
    rows<CheckoutWatch>(sql`SELECT * FROM checkout_watches WHERE deal=${id}`)[0]
  function notify(
    title: string,
    body: string,
    deal: string | null = null,
    event?: WebhookEvent,
    only?: NotificationChannel,
  ) {
    const time = Date.now()
    const queued = event ? activeChannels.filter((channel) => !only || channel === only) : []
    function save() {
      const result = execute(
        sql`INSERT INTO notices(title,body,deal,time) VALUES (${title},${body},${deal},${time})`,
      )
      if (event) for (const channel of queued) noticeOutbox(channel).enqueue(event, time)
      return { id: Number(result.lastInsertRowid), title, body, deal, time, seen: false }
    }
    return queued.length && !db.isTransaction ? tx(save) : save()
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
        if (previous && (previous.title !== x.title || previous.buy !== x.buy)) {
          execute(sql`DELETE FROM verified_tracking WHERE deal=${x.id}`)
        }
        if (seq === undefined) {
          const keyword = config.keywords?.find((word) =>
            [x.title, x.platform, x.category, x.offer].join(' ').toLowerCase().includes(word.toLowerCase()),
          )
          if (!previous && keyword)
            notify(
              '订阅更新 · ' + keyword,
              x.platform + ' · ' + x.title + ' · 来源报价 ¥' + yuan(x.price),
              x.id,
              'subscription',
            )
          if (
            previous &&
            previous.price > x.price &&
            config.priceHints &&
            (x.source !== '华为商城' || offerPriceLabel(x) === offerPriceLabel(previous)) &&
            rows(sql`SELECT id FROM tracking WHERE id=${x.id}`).length
          ) {
            notify(
              '来源报价下降 · 待核价',
              x.title + ' · ¥' + yuan(previous.price) + ' → ¥' + yuan(x.price) + '，以商城实际结算为准。',
              x.id,
              'source-drop',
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
      pruneRuns(time)
      return { source, time, found: items.length, added, error }
    })
  }
  function pruneRuns(time: number) {
    execute(sql`DELETE FROM activity WHERE time<${time - 90 * 86400000}`)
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
  const noteSyncGap = (through: number) =>
    tx(() => {
      const old = rows<{ through: number }>(sql`SELECT through FROM sync_gap WHERE id=1`)[0]?.through ?? 0
      if (through <= old) return false
      execute(sql`INSERT OR REPLACE INTO sync_gap VALUES(1,${through})`)
      notify('云端历史有缺口', '云端仅保留最近 30 天，离线期间的部分公开报价已过期。')
      return true
    })
  function state() {
    return {
      entries: rows<Entry>(
        sql`SELECT e.*, c.expires FROM entries e LEFT JOIN coupon_expiry c ON c.entry=e.id ORDER BY e.time DESC`,
      ),
      alarms: rows<Alarm>(sql`SELECT * FROM alarms ORDER BY due`),
      accounts: rows<Account & { checked: number | null; state: AccountIdentity['state'] | null }>(
        sql`SELECT a.id,a.platform,a.name,a.bucket as "group",a.paused,i.checked,i.state
          FROM accounts a LEFT JOIN account_identity i ON i.account=a.id ORDER BY a.bucket,a.platform,a.name`,
      ).map(({ checked, state, ...a }) => ({
        ...a,
        paused: !!a.paused,
        identity: checked !== null && state ? { checked, state } : null,
      })),
      items: rows<Item>(
        sql`WITH ranked AS (
          SELECT id, checked, ROW_NUMBER() OVER (PARTITION BY source ORDER BY checked DESC, rowid) AS sourceRank
          FROM items
        ), discovery AS (
          SELECT id FROM ranked ORDER BY (sourceRank > 12), checked DESC, sourceRank, id LIMIT 300
        )
        SELECT * FROM items WHERE id IN (SELECT id FROM discovery)
          OR id IN (SELECT id FROM tracking)
          OR id IN (SELECT deal FROM notices WHERE deal IS NOT NULL ORDER BY id DESC LIMIT 100)
          OR id IN (SELECT deal FROM alarms)
        ORDER BY checked DESC, rowid`,
      ),
      tracking: rows<Tracking & { checkoutScope: string | null; verified: number }>(
        sql`SELECT t.*, r.time AS lastReview, w.scope AS checkoutScope,
          EXISTS (SELECT 1 FROM verified_tracking v JOIN items i ON i.id=v.deal
            WHERE v.deal=t.id AND v.product=t.product AND v.title=i.title AND v.buy IS i.buy) AS verified
          FROM tracking t LEFT JOIN reviews r ON r.id=t.id LEFT JOIN checkout_watches w ON w.deal=t.id
          ORDER BY created DESC`,
      ).map(({ checkoutScope, verified, ...tracking }) => ({
        ...tracking,
        identityVerified: !!verified,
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
    outbox,
    pruneRuns,
    noticeOutbox,
    readCampaigns() {
      const [row] = rows<{ checked: number; detail: string }>(
        sql`SELECT checked,detail FROM public_campaigns`,
      )
      return row && ({ checked: row.checked, campaigns: JSON.parse(row.detail) } as SavedCampaigns)
    },
    saveCampaigns(snapshot: SavedCampaigns) {
      execute(sql`INSERT INTO public_campaigns VALUES(1,${snapshot.checked},${JSON.stringify(snapshot.campaigns)})
        ON CONFLICT(id) DO UPDATE SET checked=excluded.checked,detail=excluded.detail`)
    },
    protectionCases: () =>
      rows<CaseRow>(sql`SELECT * FROM protection_cases ORDER BY id DESC`).map((row) => ({
        ...row,
        attempts: caseAttempts(row.id),
      })),
    addProtectionCase: (data: Omit<CaseRow, 'id'>) =>
      execute(sql`
      INSERT OR IGNORE INTO protection_cases(account,reference,paid,expires)
      VALUES(${data.account},${data.reference},${data.paid},${data.expires})`).changes,
    recordProtectionRequest: (id: number, difference: number, allowAdditional: boolean) =>
      tx(() => {
        const order = protectionCase(id)
        const now = Date.now()
        if (!order || order.expires <= now) return { error: '价保范围已到期或登记不存在' }
        if (
          !rows(sql`SELECT id FROM accounts WHERE id=${order.account} AND paused=0 AND platform='京东'`)
            .length
        )
          return { error: '此订单的京东账号已暂停或移除' }
        if (difference > order.paid) return { error: '总差额不能超过原订单应付金额' }
        const previous = caseAttempts(id)
        if (previous.some((item) => item.outcome === null))
          return { error: '上一笔申请结果待核对，当前订单已冻结' }
        if (previous.length && !allowAdditional) return { error: '请先核对平台是否允许追加申请' }
        const baseline = Math.max(0, ...previous.map((item) => item.difference))
        const requested = difference - baseline
        if (requested <= 0) return { error: '没有可登记的新增差额' }
        execute(sql`INSERT INTO protection_requests(caseId,difference,requested,recorded)
        VALUES(${id},${difference},${requested},${now})`)
        return { requested }
      }),
    settleProtectionRequest: (id: number, outcome: ProtectionOutcome, received: number) =>
      tx(() => {
        const attempt = rows<ProtectionRequest>(sql`SELECT * FROM protection_requests WHERE id=${id}`)[0]
        if (!attempt || attempt.outcome !== null) return { error: '申请不存在或已核对结果' }
        const order = protectionCase(attempt.caseId)
        if ((outcome === '现金到账' || outcome === '已收到返券') && received > attempt.requested)
          return { error: '到账金额超过本次申请差额' }
        const now = Date.now()
        if (outcome !== '驳回') {
          const kind = outcome === '现金到账' ? '价保' : outcome === '已收到返券' ? '返券' : '积分'
          const requested = kind === '积分' ? received : attempt.requested
          execute(sql`INSERT INTO entries(platform,label,kind,requested,settled,time,account,settledAt)
          VALUES('京东',${order.reference + ' · 价保回执 ' + id},${kind},${requested},${received},${now},${order.account},${now})`)
        }
        execute(
          sql`UPDATE protection_requests SET outcome=${outcome},credited=${received},decided=${now} WHERE id=${id}`,
        )
        return { ok: true }
      }),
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
    alarm: (deal: string) => rows<Alarm>(sql`SELECT * FROM alarms WHERE deal=${deal}`)[0],
    trackedPurchase: (deal: string) =>
      rows<Pick<Tracking, 'product' | 'target'>>(
        sql`SELECT product,target FROM tracking WHERE id=${deal}`,
      )[0],
    account: (id: string) =>
      rows<Account>(sql`SELECT id,platform,name,bucket AS "group",paused FROM accounts WHERE id=${id}`).map(
        (row) => ({ ...row, paused: !!row.paused }),
      )[0],
    purchaseReview: (deal: string) => {
      const row = rows<Omit<PurchaseReview, 'offer'> & { offer: string }>(
        sql`SELECT * FROM purchase_reviews WHERE deal=${deal}`,
      )[0]
      return row ? { ...row, offer: JSON.parse(row.offer) as PurchaseReview['offer'] } : null
    },
    savePurchaseReview: (review: PurchaseReview) =>
      execute(sql`INSERT INTO purchase_reviews (deal,id,dueAt,expires,offer,status)
        VALUES(${review.deal},${review.id},${review.dueAt},${review.expires},${JSON.stringify(review.offer)},${review.status})
        ON CONFLICT(deal) DO UPDATE SET id=excluded.id,dueAt=excluded.dueAt,expires=excluded.expires,
          offer=excluded.offer,status=excluded.status WHERE purchase_reviews.status='awaiting'`).changes,
    transitionPurchaseReview: (id: string, from: PurchaseReview['status'], to: PurchaseReview['status']) =>
      execute(sql`UPDATE purchase_reviews SET status=${to} WHERE id=${id} AND status=${from}`).changes,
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
            notify('开抢时间到了', get(a.deal).title + ' · 请在商城确认价格与库存。', a.deal, 'sale-reminder')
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
          notify(
            '优惠券将到期',
            entry.platform + ' · ' + entry.label + ' · ' + deadline + ' 到期',
            null,
            'coupon-expiry',
          )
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
    recordIdentity: (id: string, result: AccountIdentity) =>
      execute(sql`INSERT INTO account_identity(account,state,checked)
      SELECT id,${result.state},${result.checked} FROM accounts WHERE id=${id} AND paused=0
      ON CONFLICT(account) DO UPDATE SET state=excluded.state,checked=excluded.checked`).changes,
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
          low === null ? 'checkout-target' : 'checkout-low',
        )
      }),
    clearCheckoutWatch: (id: string) => execute(sql`DELETE FROM checkout_watches WHERE deal=${id}`),
    watching: (id: string) => !!rows(sql`SELECT id FROM tracking WHERE id=${id}`).length,
    missing: (since: number) =>
      rows<{ id: string }>(
        sql`SELECT t.id FROM tracking t JOIN items i ON i.id=t.id LEFT JOIN reviews r ON t.id=r.id
          WHERE i.checked<${since}
            AND i.source NOT IN ('小米商城','当当')
            AND (i.source!='华为商城' OR i.offer LIKE '商城标价%')
          ORDER BY r.time,t.created LIMIT 6`,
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
    noteSyncGap,
    history: (id: string) =>
      rows<Point>(sql`
      SELECT time,price FROM prices WHERE id=${id}
      UNION ALL SELECT c.time,c.price FROM cloud_watch_prices c WHERE c.id=${id}
        AND NOT EXISTS (SELECT 1 FROM prices p WHERE p.id=c.id AND p.time=c.time)
      ORDER BY time
    `),
    cloudWatchRows: () =>
      rows<{
        id: string
        version: string
        desired: number
        applied: number
        cursor: number
        checked: number | null
        error: string | null
      }>(sql`SELECT * FROM cloud_watch ORDER BY desired,id`),
    setCloudWatch(id: string, desired: boolean) {
      if (desired)
        execute(sql`INSERT INTO cloud_watch VALUES(${id},${randomUUID()},1,0,0,NULL,NULL)
          ON CONFLICT(id) DO UPDATE SET version=excluded.version,desired=1,applied=0,error=NULL
          WHERE cloud_watch.desired=0`)
      else
        execute(
          sql`UPDATE cloud_watch SET version=${randomUUID()},desired=0,error=NULL WHERE id=${id} AND desired=1`,
        )
    },
    markCloudWatch(id: string, version: string, applied: boolean, error: string | null) {
      execute(sql`UPDATE cloud_watch SET applied=${Number(applied)},error=${error}
        WHERE id=${id} AND version=${version}`)
    },
    removeCloudWatch(id: string, version: string) {
      execute(sql`DELETE FROM cloud_watch WHERE id=${id} AND version=${version} AND desired=0`)
    },
    recordCloudWatch(
      id: string,
      version: string,
      checked: number | null,
      error: string | null,
      points: Point[],
    ) {
      return tx(() => {
        if (
          !execute(sql`UPDATE cloud_watch SET applied=1,checked=${checked},error=${error},
          cursor=max(cursor,${points.at(-1)?.time ?? 0}) WHERE id=${id} AND version=${version} AND desired=1`)
            .changes
        )
          return 0
        let count = 0
        for (const point of points)
          count += Number(
            execute(sql`
          INSERT OR IGNORE INTO cloud_watch_prices VALUES(${id},${point.time},${point.price})
        `).changes,
          )
        return count
      })
    },
    save: (id: string, target: number | null, product: string | null, verify?: boolean) => {
      const item = get(id)
      if (!item) throw new Error('商品不存在')
      tx(() => {
        execute(sql`DELETE FROM checkout_watches
          WHERE deal=${id} AND (${target} IS NULL OR ${product} IS NOT (SELECT product FROM tracking WHERE id=${id}))`)
        execute(sql`INSERT INTO tracking VALUES(${id},${target},${Date.now()},${product},${item.checked},'已保存来源报价')
          ON CONFLICT(id) DO UPDATE SET target=excluded.target,product=excluded.product`)
        execute(
          sql`DELETE FROM verified_tracking WHERE deal=${id} AND (${verify === false ? 1 : 0}=1 OR product IS NOT ${product})`,
        )
        if (verify && product) {
          execute(
            sql`INSERT OR REPLACE INTO verified_tracking VALUES(${id},${product},${item.title},${item.buy})`,
          )
        }
      })
    },
    remove: (id: string) =>
      tx(() => {
        execute(
          sql`UPDATE cloud_watch SET version=${randomUUID()},desired=0,error=NULL WHERE id=${id} AND desired=1`,
        )
        return execute(sql`DELETE FROM tracking WHERE id=${id}`)
      }),
    seen: () => execute(sql`UPDATE notices SET seen=1`),
    configure: (config: Config) =>
      execute(sql`INSERT OR REPLACE INTO config VALUES(1,${JSON.stringify(config)})`),
    close: () => db.close(),
  }
}
export type Store = ReturnType<typeof openStore>
