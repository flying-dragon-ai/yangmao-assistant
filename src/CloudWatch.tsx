import { useEffect, useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import type { PublicWatchStatus } from './cloud-watch'

const states = {
  off: '未开启',
  pending: '等待云端确认',
  active: '已开启',
  removing: '等待云端停止',
}

export function CloudWatch({ id, historyChanged }: { id: string; historyChanged: () => void }) {
  const path = 'tracking/' + id + '/cloud'
  const [status, setStatus] = useState<PublicWatchStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, refresh] = useState(0)
  useEffect(() => {
    let live = true
    const read = () => {
      void api<PublicWatchStatus>(path)
        .then((result) => {
          if (live) {
            setStatus(result)
            setError('')
          }
        })
        .catch(() => {
          if (live) setError('无法读取云端追踪状态')
        })
    }
    read()
    const timer = window.setInterval(read, 12_000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [path, revision])
  useEffect(() => {
    if (status?.checked) historyChanged()
  }, [status?.checked, historyChanged])
  return (
    <div className="terms">
      <b>关机时追踪上海公开报价</b>
      <p>开启后通过私有隧道发送这条公开店铺及商品编号。价格历史保留 30 天，可在本机补拉。</p>
      <p>
        {status && states[status.state]}
        {status?.checked && ' · 云端最近回查 ' + stamp(status.checked)}
      </p>
      {(error || status?.error) && <p role="status">{error || status?.error}</p>}
      {status && (
        <Button
          size="small"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            const enable = status.state === 'off'
            setBusy(true)
            try {
              setStatus(await api<PublicWatchStatus>(path, enable ? 'PUT' : 'DELETE'))
            } catch (error) {
              setError((error as Error).message)
            } finally {
              setBusy(false)
              refresh((value) => value + 1)
            }
          }}
        >
          {status.state === 'off'
            ? '开启云端追踪'
            : status.state === 'removing'
              ? '重试停止'
              : '停止云端追踪'}
        </Button>
      )}
    </div>
  )
}
