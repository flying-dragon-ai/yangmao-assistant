import { useEffect, useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { webhookEvents, type WebhookDelivery, type WebhookStatus } from './notification'
import type { Update } from './Settings'

const statusText: Record<WebhookDelivery['state'], string> = {
  queued: '排队中',
  sending: '发送中',
  sent: '已送达',
  failed: '发送失败',
}

export function WebhookInbox({ update }: { update: Update }) {
  const [status, setStatus] = useState<WebhookStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    let timer: number | undefined
    async function read() {
      try {
        const next = await api<WebhookStatus>('notices/webhook')
        if (!alive) return
        setStatus(next)
        setError('')
        if (next.state === 'ready') timer = window.setTimeout(read, 2500)
      } catch {
        if (!alive) return
        setError('暂时无法读取 Webhook 送达记录')
        timer = window.setTimeout(read, 10000)
      }
    }
    void read()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [])
  async function send(path: string, message: string) {
    setBusy(true)
    try {
      await update(async () => {
        await api('notices/webhook/' + path, 'POST')
        setStatus(await api<WebhookStatus>('notices/webhook'))
      }, message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="mb-4">
      <summary className="cursor-pointer font-medium">Webhook 送达记录</summary>
      {error && <p role="alert">{error}</p>}
      {status?.state === 'disabled' && <p>尚未配置本机 Webhook 接收地址。</p>}
      {status?.state === 'invalid' && <p>本机 Webhook 地址无效，需要 HTTPS。</p>}
      {status?.state === 'ready' && (
        <>
          <p>只发送提醒类型、通用标题和时间。详细内容保留在站内。</p>
          <Button
            size="small"
            variant="outline"
            disabled={busy}
            onClick={() => void send('test', 'Webhook 测试已排队')}
          >
            发送 Webhook 测试
          </Button>
          {status.deliveries.map((row) => (
            <div className="message" key={row.id}>
              <div>
                <h3>{webhookEvents[row.event]}</h3>
                <p>
                  {statusText[row.state]} · {row.attempts} 次尝试{row.detail && ' · ' + row.detail}
                </p>
                <small>{stamp(row.updated)}</small>
              </div>
              {row.state === 'failed' && (
                <Button
                  size="small"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void send(row.id + '/retry', 'Webhook 重试已排队')}
                >
                  重试
                </Button>
              )}
            </div>
          ))}
        </>
      )}
    </details>
  )
}
