import { createHash, createHmac, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { webhookEvents, type WebhookDelivery, type WebhookEvent } from '../src/notification.ts'

const maxAttempts = 4
const delays = [15_000, 60_000, 300_000]
const lease = 30_000
type NoticeMessage = { id: string; title: string; time: string; text: string }
export type DeliveryReceipt = { success: boolean; retryable: boolean; detail: string; retryMs?: number }
type HttpTarget = {
  url: string
  id: string
  secret?: string
  spacing?: number
  encode?: (message: NoticeMessage) => Record<string, unknown>
  receipt?: (body: Record<string, unknown> | null) => DeliveryReceipt
}
type CustomTarget = {
  id: string
  spacing?: number
  transmit: (message: NoticeMessage, request: typeof fetch) => Promise<DeliveryReceipt>
}
export type DeliveryTarget = HttpTarget | CustomTarget
export const deliveryAccepted: DeliveryReceipt = { success: true, retryable: false, detail: '平台接口已受理' }
export const receiptUnclear: DeliveryReceipt = { success: false, retryable: false, detail: '应答无法确认' }

export function webhookTarget(value?: string, secret?: string): HttpTarget | null {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) return null
    return { url: url.href, id: createHash('sha256').update(url.href).digest('hex'), secret }
  } catch {
    return null
  }
}

export function webhookOutboxes(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS webhook_deliveries (
    id TEXT PRIMARY KEY, target TEXT NOT NULL, event TEXT NOT NULL, time INTEGER NOT NULL,
    state TEXT NOT NULL, attempts INTEGER NOT NULL, next INTEGER NOT NULL,
    updated INTEGER NOT NULL, detail TEXT
  );
  CREATE INDEX IF NOT EXISTS webhook_due ON webhook_deliveries(target,state,next);
  CREATE INDEX IF NOT EXISTS webhook_recent ON webhook_deliveries(target,time DESC);
  CREATE TABLE IF NOT EXISTS webhook_cooldowns (target TEXT PRIMARY KEY, until INTEGER NOT NULL);`)
  const fields = 'id,event,time,state,attempts,updated,detail'
  return (target: string | undefined) => ({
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
        WHERE id=(SELECT id FROM webhook_deliveries WHERE target=? AND state IN ('queued','sending')
          AND next<=? AND attempts<? AND NOT EXISTS (
            SELECT 1 FROM webhook_cooldowns WHERE webhook_cooldowns.target=webhook_deliveries.target AND until>?
          ) ORDER BY next,time LIMIT 1)
        RETURNING ${fields}`,
        )
        .get(now + lease, now, target, now, maxAttempts, now) as WebhookDelivery | undefined
    },
    finish(
      event: WebhookDelivery,
      now: number,
      detail: string,
      ok: boolean,
      retryable: boolean,
      retryMs = 0,
    ) {
      if (!target) return
      if (retryMs > 0)
        db.prepare(
          `INSERT INTO webhook_cooldowns VALUES(?,?) ON CONFLICT(target)
          DO UPDATE SET until=max(webhook_cooldowns.until,excluded.until)`,
        ).run(target, now + retryMs)
      const queued = !ok && retryable && event.attempts < maxAttempts
      db.prepare(
        "UPDATE webhook_deliveries SET state=?,next=?,updated=?,detail=? WHERE target=? AND id=? AND state='sending' AND attempts=?",
      ).run(
        queued ? 'queued' : ok ? 'sent' : 'failed',
        queued ? now + Math.max(delays[event.attempts - 1], retryMs) : now,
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
  })
}

export async function readNoticeReceipt(response: Response) {
  const reader = response.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.length
      if (size > 16_384) return null
      chunks.push(part.value)
    }
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => {})
  }
}

export function postNotice(
  request: typeof fetch,
  url: string,
  body: string,
  headers: Record<string, string> = {},
) {
  return request(url, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', ...headers },
    credentials: 'omit',
    redirect: 'manual',
    signal: AbortSignal.timeout(8000),
  })
}

export function httpNoticeReceipt(response: Response): DeliveryReceipt {
  const status = response.status
  const retry = response.headers.get('Retry-After')
  const retryMs =
    status === 429 && retry && /^\d{1,8}$/.test(retry) ? Math.min(Number(retry), 86400) * 1000 : undefined
  return {
    detail: 'HTTP ' + status,
    success: response.ok,
    retryable: status === 408 || status === 429 || status >= 500,
    retryMs,
  }
}

async function sendHttp(
  target: HttpTarget,
  message: NoticeMessage,
  fallback: Omit<NoticeMessage, 'text'>,
  request: typeof fetch,
) {
  const body = JSON.stringify(target.encode ? target.encode(message) : fallback)
  const headers: Record<string, string> = { 'Idempotency-Key': message.id }
  if (target.secret)
    headers['X-Yangmao-Signature'] =
      'sha256=' + createHmac('sha256', target.secret).update(body).digest('hex')
  const response = await postNotice(request, target.url, body, headers)
  const result = httpNoticeReceipt(response)
  if (!target.receipt || (!response.ok && response.status !== 429)) {
    await response.body?.cancel().catch(() => {})
    return result
  }
  const ack = target.receipt(await readNoticeReceipt(response))
  if (response.ok) return ack
  if (ack.retryable) result.retryMs = Math.max(result.retryMs ?? 0, ack.retryMs ?? 0)
  return result
}

export function webhookSender(
  target: DeliveryTarget | null,
  outbox: ReturnType<ReturnType<typeof webhookOutboxes>>,
  request = fetch,
) {
  let flight: Promise<void> | undefined
  let stopped = false
  let nextSend = 0
  async function send() {
    const now = Date.now()
    if (!target || now < nextSend) return
    const delivery = outbox.claim(now)
    if (!delivery) return
    nextSend = now + (target.spacing ?? 0)
    const message = {
      id: delivery.id,
      event: delivery.event,
      title: webhookEvents[delivery.event],
      time: new Date(delivery.time).toISOString(),
    }
    const title = delivery.event === 'test' ? '羊毛助手通知测试' : message.title
    const formatted = {
      ...message,
      title,
      text: '羊毛助手 · ' + title + '\n' + message.time + '\n' + message.id,
    }
    let result: DeliveryReceipt = { detail: '连接失败', success: false, retryable: true }
    try {
      result =
        'transmit' in target
          ? await target.transmit(formatted, request)
          : await sendHttp(target, formatted, message, request)
    } catch {
      // Request errors may include the private receiver URL. Keep only a fixed diagnostic.
    }
    outbox.finish(delivery, Date.now(), result.detail, result.success, result.retryable, result.retryMs)
  }
  function flush() {
    if (stopped) return Promise.resolve()
    return (flight ??= send().finally(() => {
      flight = undefined
    }))
  }
  const timer =
    target && setInterval(() => void flush().catch(() => console.error('本机通知队列暂时不可用')), 2500)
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
