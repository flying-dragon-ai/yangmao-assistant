import { useEffect, useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import {
  channelLabels,
  webhookEvents,
  type NotificationChannel,
  type WebhookDelivery,
  type WebhookStatus,
} from './notification'
import type { Update } from './Settings'

const statusText: Record<WebhookDelivery['state'], string> = {
  queued: '排队中',
  sending: '发送中',
  sent: '已送达',
  failed: '发送失败',
}

export function WebhookInbox({ update, channel }: { update: Update; channel: NotificationChannel }) {
  const label = channelLabels[channel]
  const endpoint = 'notices/' + channel
  const [status, setStatus] = useState<WebhookStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let alive = true
    let timer: number | undefined
    async function read() {
      try {
        const next = await api<WebhookStatus>(endpoint)
        if (!alive) return
        setStatus(next)
        setError('')
        if (next.state === 'ready') timer = window.setTimeout(read, 2500)
      } catch {
        if (!alive) return
        setError('暂时无法读取 ' + label + ' 送达记录')
        timer = window.setTimeout(read, 10000)
      }
    }
    void read()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [endpoint, label])
  async function send(path: string, message: string) {
    setBusy(true)
    try {
      await update(async () => {
        await api(endpoint + '/' + path, 'POST')
        setStatus(await api<WebhookStatus>(endpoint))
      }, message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="mb-4">
      <summary className="cursor-pointer font-medium">{label} 送达记录</summary>
      {error && <p role="alert">{error}</p>}
      {status?.state === 'disabled' && <p>尚未配置本机 {label} 通道。</p>}
      {status?.state === 'invalid' && <p>本机 {label} 通道配置不完整或格式无效。</p>}
      {status?.state === 'ready' && (
        <>
          <p>只发送提醒类型、通用标题和时间。详细内容保留在站内。</p>
          <Button
            size="small"
            variant="outline"
            disabled={busy}
            onClick={() => void send('test', label + ' 测试已排队')}
          >
            发送 {label} 测试
          </Button>
          {status.deliveries.map((row) => (
            <div className="message" key={row.id}>
              <div>
                <h3>{row.event === 'test' ? label + ' 测试' : webhookEvents[row.event]}</h3>
                <p>
                  {row.state === 'sent' && channel !== 'webhook' ? '平台已受理' : statusText[row.state]} ·{' '}
                  {row.attempts} 次尝试
                  {row.detail && (row.state !== 'sent' || channel === 'webhook') && ' · ' + row.detail}
                </p>
                <small>{stamp(row.updated)}</small>
              </div>
              {row.state === 'failed' && (
                <Button
                  size="small"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void send(row.id + '/retry', label + ' 重试已排队')}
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
