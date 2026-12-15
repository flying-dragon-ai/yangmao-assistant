import { useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'

type Rules = { rules: { title: string; content: string }[]; checked: number }

export function DamaiRules({ id }: { id: string }) {
  const [result, setResult] = useState<Rules>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function refresh() {
    setPending(true)
    setError('')
    try {
      setResult(await api<Rules>('damai/' + id + '/rules', 'POST'))
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取失败')
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="min-w-0">
      <h3>大麦公开票档优惠</h3>
      <Button size="small" variant="outline" onClick={refresh} disabled={pending}>
        {pending ? '正在读取优惠…' : '查看场次优惠'}
      </Button>
      {error && (
        <p className="sub" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          {result.rules.length ? (
            <ul className="my-3 list-disc space-y-2 pl-5 text-sm">
              {result.rules.map(({ title, content }, index) => (
                <li key={index} className="break-words">
                  {title} · {content}
                </li>
              ))}
            </ul>
          ) : (
            <p className="sub">本次公开详情未列出场次优惠。</p>
          )}
          <p className="sub">{stamp(result.checked)} 核对 · 票档、资格和应付金额以订单确认页为准</p>
        </>
      )}
    </section>
  )
}
