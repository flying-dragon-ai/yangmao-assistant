import { useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { yuan } from './model'

type Quote = { product: { title: string; price: number | null } | null; checked: number }

export function VipQuote({ id }: { id: string }) {
  const [result, setResult] = useState<Quote>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function lookup() {
    setBusy(true)
    setError('')
    setResult(undefined)
    try {
      setResult(await api<Quote>('vip-union/' + id, 'POST'))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section>
      <Button size="small" variant="outline" disabled={busy} onClick={lookup}>
        {busy ? '正在查询唯品会…' : '查唯品会联盟参考价'}
      </Button>
      {result && (
        <p className="sub" role="status">
          {result.product
            ? result.product.title +
              (result.product.price === null
                ? ' · 暂无参考价'
                : ' · 联盟参考价 ¥' + yuan(result.product.price))
            : '唯品会联盟没有返回匹配的商品'}{' '}
          · {stamp(result.checked)}
        </p>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  )
}
