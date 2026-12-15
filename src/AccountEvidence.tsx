import { useEffect, useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { screenshotLimit, type AccountScreenshot } from './evidence'

async function encodeScreenshot(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error('请选择 PNG、JPEG 或 WebP 图片')
  if (file.size > 20 * 1024 * 1024) throw Error('原图超过 20 MiB，请先裁剪再选取')
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1920 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw Error('浏览器无法预览截图')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((blob) => {
        if (blob && blob.size <= screenshotLimit) resolve(blob)
        else reject(Error('截图过大，请先裁剪再保存'))
      }, 'image/png'),
    )
  } finally {
    image.close()
  }
}

export function AccountEvidence({ account }: { account: string }) {
  const endpoint = 'accounts/' + account + '/screenshots'
  const [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState<Blob | null>(null)
  const [preview, setPreview] = useState('')
  const [rows, setRows] = useState<AccountScreenshot[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    if (!pending) return
    const url = URL.createObjectURL(pending)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [pending])
  useEffect(() => {
    if (!expanded) return
    let active = true
    const load = () => {
      void api<AccountScreenshot[]>(endpoint)
        .then((list) => {
          if (active) setRows(list)
        })
        .catch(() => {
          if (active) setMessage('无法读取截图记录')
        })
    }
    load()
    const timer = window.setInterval(load, 60_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [expanded, endpoint])
  async function action(run: () => Promise<unknown>, success: string) {
    setBusy(true)
    setMessage('')
    try {
      await run()
      setRows(await api<AccountScreenshot[]>(endpoint))
      setMessage(success)
    } catch (error) {
      setMessage((error as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="mt-3" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer">账号截图</summary>
      <p>主动选取截图后预览并保存。截图保留 7 天，仅在这台电脑查看。</p>
      <label>
        选取截图
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          onChange={async (event) => {
            const input = event.currentTarget
            const file = input.files?.[0]
            input.value = ''
            if (!file) return
            setBusy(true)
            setPending(null)
            setPreview('')
            setMessage('')
            try {
              setPending(await encodeScreenshot(file))
            } catch (error) {
              setMessage((error as Error).message)
            } finally {
              setBusy(false)
            }
          }}
        />
      </label>
      {pending && preview && (
        <>
          <img
            className="my-3 max-h-40 max-w-full rounded border border-stone-200"
            src={preview}
            alt="待保存的截图"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="small"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  const response = await fetch('/api/' + endpoint, {
                    method: 'POST',
                    headers: { 'X-Yangmao': 'local', 'Content-Type': 'image/png' },
                    body: pending,
                  })
                  if (!response.ok) throw Error((await response.json()).error ?? '无法保存截图')
                  setPending(null)
                }, '截图已保存')
              }
            >
              保存截图
            </Button>
            <Button variant="outline" size="small" disabled={busy} onClick={() => setPending(null)}>
              取消选取
            </Button>
          </div>
        </>
      )}
      {rows.length > 0 && (
        <>
          <ul className="my-3 grid gap-2 text-sm">
            {rows.map((row) => (
              <li key={row.id}>
                <a
                  className="underline"
                  href={'/api/' + endpoint + '/' + row.id}
                  target="_blank"
                  rel="noreferrer"
                >
                  查看 {stamp(row.created)} 截图
                </a>
                <span> · {stamp(row.expires)} 到期</span>
              </li>
            ))}
          </ul>
          <Button
            size="small"
            variant="outline"
            disabled={busy}
            onClick={() => {
              if (confirm('清除这个账号保存在羊毛助手中的截图？'))
                void action(() => api(endpoint, 'DELETE'), '已清除该账号截图')
            }}
          >
            清除该账号截图
          </Button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </details>
  )
}
