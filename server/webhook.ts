import { createHash, createHmac, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { webhookEvents, type WebhookDelivery, type WebhookEvent } from '../src/notification.ts'

const maxAttempts = 4
const delays = [15_000, 60_000, 300_000]
const lease = 30_000
type Target = { url: string; id: string; secret?: string }

export function webhookTarget(value?: string, secret?: string): Target | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) return null
    return { url: url.href, id: createHash('sha256').update(url.href).digest('hex'), secret }
  } catch {
    return null
  }
}

export function webhookOutbox(db: DatabaseSync, target: string | undefined) {
  db.exec(`CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY, target TEXT NOT NULL, event TEXT NOT NULL, time INTEGER NOT NULL,
    state TEXT NOT NULL, attempts INTEGER NOT NULL, next INTEGER NOT NULL,
    updated INTEGER NOT NULL, detail TEXT
  );
  CREATE INDEX IF NOT EXISTS webhook_due ON webhook_deliveries(target,state,next);
  CREATE INDEX IF NOT EXISTS webhook_recent ON webhook_deliveries(target,time DESC);`)
  const fields = 'id,event,time,state,attempts,updated,detail'
  return {
    enqueue(event: WebhookEvent, time: number) {
      if (!target) return
      const id = randomUUID()
      db.prepare("INSERT INTO webhook_deliveries VALUES(?,?,?,?,'queued',0,?,?,NULL)").run(
        id,
        target,
        event,
        time,
        time,
        time,
      )
      return id
    },
    claim(now: number) {
      if (!target) return
      db.prepare(
        "UPDATE webhook_deliveries SET state='failed',updated=?,detail='发送中断' WHERE target=? AND state='sending' AND next<=? AND attempts>=?",
      ).run(now, target, now, maxAttempts)
      return db
        .prepare(
          `UPDATE webhook_deliveries SET state='sending', attempts=attempts+1, next=?, updated=?
        WHERE id=(SELECT id FROM webhook_deliveries WHERE target=? AND state IN ('queued','sending') AND next<=? AND attempts<? ORDER BY next,time LIMIT 1)
        RETURNING ${fields}`,
        )
        .get(now + lease, now, target, now, maxAttempts) as WebhookDelivery | undefined
    },
    finish(event: WebhookDelivery, now: number, detail: string, ok: boolean, retryable: boolean) {
      if (!target) return
      const queued = !ok && retryable && event.attempts < maxAttempts
      db.prepare(
        "UPDATE webhook_deliveries SET state=?,next=?,updated=?,detail=? WHERE target=? AND id=? AND state='sending' AND attempts=?",
      ).run(
        queued ? 'queued' : ok ? 'sent' : 'failed',
        queued ? now + delays[event.attempts - 1] : now,
        now,
        detail,
        target,
        event.id,
        event.attempts,
      )
    },
    retry(id: string, now: number) {
      if (!target) return false
      return (
        db
          .prepare(
            "UPDATE webhook_deliveries SET state='queued',attempts=0,next=?,updated=?,detail=NULL WHERE target=? AND id=? AND state='failed'",
          )
          .run(now, now, target, id).changes === 1
      )
    },
    recent() {
      if (!target) return []
      return db
        .prepare(
          `SELECT ${fields} FROM webhook_deliveries WHERE target=? ORDER BY time DESC,rowid DESC LIMIT 15`,
        )
        .all(target) as WebhookDelivery[]
    },
  }
}

export function webhookSender(
  target: Target | null,
  outbox: ReturnType<typeof webhookOutbox>,
  request = fetch,
) {
  let flight: Promise<void> | undefined
  let stopped = false
  async function send() {
    if (!target) return
    const delivery = outbox.claim(Date.now())
    if (!delivery) return
    const body = JSON.stringify({
      id: delivery.id,
      event: delivery.event,
      title: webhookEvents[delivery.event],
      time: new Date(delivery.time).toISOString(),
    })
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Idempotency-Key': delivery.id,
    }
    if (target.secret)
      headers['X-Yangmao-Signature'] =
        'sha256=' + createHmac('sha256', target.secret).update(body).digest('hex')
    let detail = '连接失败',
      success = false,
      retryable = true
    try {
      const response = await request(target.url, {
        method: 'POST',
        body,
        headers,
        credentials: 'omit',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      })
      success = response.ok
      retryable = response.status === 408 || response.status === 429 || response.status >= 500
      detail = 'HTTP ' + response.status
      await response.body?.cancel().catch(() => {})
    } catch {
      // Request errors may include the private receiver URL. Keep only a fixed diagnostic.
    }
    outbox.finish(delivery, Date.now(), detail, success, retryable)
  }
  function flush() {
    if (stopped) return Promise.resolve()
    return (flight ??= send().finally(() => {
      flight = undefined
    }))
  }
  const timer =
    target && setInterval(() => void flush().catch(() => console.error('Webhook 本机队列暂时不可用')), 2500)
  timer?.unref()
  return {
    flush,
    async stop() {
      stopped = true
      if (timer) clearInterval(timer)
      await flight?.catch(() => {})
    },
  }
}
