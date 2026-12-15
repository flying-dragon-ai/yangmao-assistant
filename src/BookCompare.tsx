import { useState, type FormEvent } from 'react'
import { api, stamp } from './api'
import { bookStores, compareBookQuotes, type BookResult } from './book-compare'
import { Button } from './components/ui/button'
import { yuan } from './model'

export function BookCompare() {
  const [links, setLinks] = useState(['', ''])
  const [pending, setPending] = useState(false)
  const [results, setResults] = useState<[BookResult, BookResult]>()
  const [error, setError] = useState('')
  const [left, right] = results ?? []
  const first = left && 'quote' in left ? left.quote : undefined
  const second = right && 'quote' in right ? right.quote : undefined
  const match = first && second ? compareBookQuotes(first, second) : undefined
  const lowest = match?.match && first?.price && second?.price ? Math.min(first.price, second.price) : null

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    setResults(undefined)
    try {
      setResults(await api<[BookResult, BookResult]>('compare/books', 'POST', { links }))
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取失败，请重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <details className="panel my-4">
      <summary className="cursor-pointer font-medium">图书按 ISBN 比价</summary>
      <p>粘贴两个平台的公开图书详情链接。支持当当、孔夫子旧书网和新华书店网上商城。</p>
      <form onSubmit={submit}>
        <div className="grid gap-3 md:grid-cols-2">
          {links.map((link, index) => (
            <label key={index} className="block min-w-0">
              商品链接 {index + 1}
              <input
                className="mt-1 w-full"
                type="url"
                placeholder="https://…"
                maxLength={1000}
                value={link}
                required
                disabled={pending}
                onChange={(event) => {
                  setLinks(links.map((value, i) => (i === index ? event.target.value : value)))
                  setResults(undefined)
                  setError('')
                }}
              />
            </label>
          ))}
        </div>
        <Button type="submit" size="small" className="mt-3" disabled={pending}>
          {pending ? '正在读取报价…' : '核对版本和报价'}
        </Button>
      </form>
      {pending && <p role="status">正在读取两个商品页。</p>}
      {error && <p role="alert">{error}</p>}
      {results && (
        <>
          <p role="status">{match?.summary ?? '比价未完成 · 其中一个商品页资料不足'}</p>
          <p>公开标价随时可能调整。库存、运费、券和实际应付金额以平台结算页为准。</p>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            {results.map((result) => (
              <section key={result.url} className="min-w-0 rounded-lg border border-stone-200 p-3">
                <div className="text-sm">{bookStores[result.store]}</div>
                {'quote' in result ? (
                  <>
                    <h3 className="break-words">{result.quote.title}</h3>
                    <p>
                      {result.quote.price === null
                        ? '暂未取得商品标价'
                        : '公开标价 ¥' + yuan(result.quote.price)}
                      {lowest !== null && result.quote.price === lowest ? ' · 两家中标价最低' : ''}
                    </p>
                    <p className="text-sm">
                      ISBN {result.quote.isbn ?? '待核对'} · {result.quote.binding || '装帧待核对'} ·{' '}
                      {result.quote.condition || '成色待核对'}
                      <br />
                      {result.quote.publisher || '出版社待核对'} · {stamp(result.quote.checked)}
                    </p>
                  </>
                ) : (
                  <p>{result.error}</p>
                )}
                <a href={result.url} target="_blank" rel="noreferrer">
                  打开原商品
                </a>
              </section>
            ))}
          </div>
        </>
      )}
    </details>
  )
}
