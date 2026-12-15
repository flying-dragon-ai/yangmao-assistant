import { useEffect, useState } from 'react'
import { api, stamp } from './api'
import { comparable, sameProduct, type Receipt } from './check'
import { Button } from './components/ui/button'
import { yuan, type Feed } from './model'

export function Compare({ feed, open }: { feed: Feed; open: (id: string) => void }) {
  const [selected, select] = useState<string[]>([])
  const [records, setRecords] = useState<Record<string, Receipt[]>>({})
  const [errors, setErrors] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [sameModel, confirmModel] = useState(false)
  const choices = feed.tracking
    .map((watch) => ({
      watch,
      item: feed.items.find((i) => i.id === watch.id),
    }))
    .filter((row) => row.item)
  const selectionKey = selected.join(',')
  useEffect(() => {
    const ids = selectionKey ? selectionKey.split(',') : []
    let active = true
    if (!ids.length) return
    Promise.allSettled(ids.map((id) => api<Receipt[]>('checks/' + id))).then((results) => {
      if (!active) return
      setRecords(
        Object.fromEntries(
          results.flatMap((result, i) => (result.status === 'fulfilled' ? [[ids[i], result.value]] : [])),
        ),
      )
      setErrors(results.flatMap((result, i) => (result.status === 'rejected' ? [ids[i]] : [])))
      setLoading(false)
    })
    return () => {
      active = false
    }
  }, [selectionKey])
  const visible = selected.flatMap((id) => {
    const choice = choices.find((row) => row.watch.id === id)
    if (!choice?.item) return []
    const condition = choice.watch.checkoutCondition
    const product = choice.watch.product
    const receipt = records[id]
      ?.filter(
        (row) =>
          row.evidence &&
          (condition ? comparable(condition, row) : product && sameProduct(product, row.product)),
      )
      .sort((a, b) => b.evidence!.observed - a.evidence!.observed)[0]
    const account = feed.accounts.find((a) => a.id === receipt?.account && !a.paused)
    return [{ ...choice, item: choice.item, receipt, account }]
  })
  const receipts = visible.map((row) => row.receipt)
  const first = receipts[0]
  const mayCompare =
    !loading &&
    visible.length >= 2 &&
    sameModel &&
    first &&
    visible.every((row) => {
      const r = row.receipt
      return (
        r &&
        row.account &&
        r.region === first.region &&
        r.quantity === first.quantity &&
        r.variant === first.variant &&
        Date.now() - r.evidence!.observed <= feed.config.interval * 60000
      )
    })
  const lowest = mayCompare ? Math.min(...visible.map((row) => row.receipt!.due)) : null
  return (
    <details className="panel my-4">
      <summary className="cursor-pointer font-medium">同款比价</summary>
      <p>选 2 至 4 条关注并核对型号、规格和成色。参考报价与各账号的结算复核会并排展示。</p>
      <fieldset className="tools flex-wrap">
        <legend className="sr-only">选取同款候选</legend>
        {choices.map(({ watch, item }) => (
          <Button
            key={watch.id}
            size="small"
            variant={selected.includes(watch.id) ? 'primary' : 'outline'}
            aria-pressed={selected.includes(watch.id)}
            disabled={selected.length >= 4 && !selected.includes(watch.id)}
            className="max-w-full min-w-0"
            onClick={() => {
              confirmModel(false)
              const next = selected.includes(watch.id)
                ? selected.filter((id) => id !== watch.id)
                : [...selected, watch.id]
              setLoading(next.length > 0)
              select(next)
            }}
          >
            <span className="truncate">{item!.platform + ' · ' + item!.title}</span>
          </Button>
        ))}
        {!choices.length && <p>关注商品后可加入比较。</p>}
      </fieldset>
      {visible.length >= 2 && (
        <>
          <label className="switchline">
            已核对候选为同款、同规格、同成色
            <input
              type="checkbox"
              checked={sameModel}
              onChange={(event) => confirmModel(event.target.checked)}
            />
          </label>
          {loading && <p role="status">读取结算复核…</p>}
          {errors.length > 0 && <p role="alert">部分结算记录读取失败。重新选择可再试。</p>}
          {sameModel && !mayCompare && (
            <p>用于比价的复核须在当前采集间隔内，采用相同配送区县、数量和规格，且关联的账号处于启用状态。</p>
          )}
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            {visible.map(({ item, watch, receipt, account }) => (
              <section key={item.id} className="rounded-lg border border-stone-200 p-3 min-w-0">
                <h3>
                  {item.platform} · {item.title}
                </h3>
                <p>
                  来源报价 ¥{yuan(item.price)} · {stamp(item.checked)}
                </p>
                {receipt && account ? (
                  <p>
                    结算复核 ¥{yuan(receipt.due)}
                    {lowest !== null && receipt.due === lowest ? ' · 当前最低' : ''}
                    <br />
                    {account.name} · {receipt.shop} · {receipt.variant} × {receipt.quantity} ·{' '}
                    {receipt.region}
                    <br />
                    {stamp(receipt.evidence!.observed)}
                  </p>
                ) : (
                  <p>待补充当前购买条件的结算复核</p>
                )}
                <div className="links">
                  <Button variant="outline" size="small" onClick={() => open(item.id)}>
                    优惠详情
                  </Button>
                  {watch.product && (
                    <a href={watch.product} target="_blank" rel="noreferrer">
                      原商品
                    </a>
                  )}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </details>
  )
}
