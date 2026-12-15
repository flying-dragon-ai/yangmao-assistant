import { useCallback, useEffect, useState } from 'react'
import type { PurchaseOffer, PurchaseState } from './purchase'
import { api, stamp } from './api'
import { yuan } from './model'
import { Button } from './components/ui/button'

function Offer({ value }: { value: PurchaseOffer }) {
  const { receipt } = value
  return (
    <dl className="my-3 grid gap-1">
      <div>
        <dt className="inline text-stone-600">商品</dt>
        {' · '}
        <dd className="inline break-words">{value.title}</dd>
      </div>
      <div>
        <dt className="inline text-stone-600">平台与账号</dt>
        {' · '}
        <dd className="inline">
          {value.platform} · {value.accountName}
        </dd>
      </div>
      <div>
        <dt className="inline text-stone-600">店铺</dt>
        {' · '}
        <dd className="inline">{receipt.shop}</dd>
      </div>
      <div>
        <dt className="inline text-stone-600">规格与数量</dt>
        {' · '}
        <dd className="inline">
          {receipt.variant} × {receipt.quantity}
        </dd>
      </div>
      <div>
        <dt className="inline text-stone-600">配送区县</dt>
        {' · '}
        <dd className="inline">{receipt.region}</dd>
      </div>
      <div>
        <dt className="inline text-stone-600">含运费应付</dt>
        {' · '}
        <dd className="inline font-semibold">¥{yuan(receipt.due)}</dd>
      </div>
      <div>
        <dt className="inline text-stone-600">核对时间</dt>
        {' · '}
        <dd className="inline">{stamp(receipt.evidence!.observed)}</dd>
      </div>
    </dl>
  )
}

export function PurchaseReview({ deal, open }: { deal: string; open: () => void }) {
  const [data, setData] = useState<PurchaseState>()
  const [error, setError] = useState('')
  const [stock, setStock] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const path = 'purchases/' + deal
  const refresh = useCallback(async () => {
    try {
      setData(await api<PurchaseState>(path))
    } catch (e) {
      setError((e as Error).message)
    }
  }, [path])
  useEffect(() => {
    void refresh()
  }, [refresh])

  if (!data && !error) return <p role="status">正在读取结算复核…</p>
  const review = data?.review
  const candidate = data?.candidate
  const offerCurrent =
    candidate &&
    review &&
    candidate.receipt.id === review.offer.receipt.id &&
    candidate.title === review.offer.title &&
    candidate.accountName === review.offer.accountName &&
    candidate.target === review.offer.target &&
    Date.now() < review.expires
  const terminal = review && review.status !== 'awaiting'

  async function submit(operation: string, payload: unknown) {
    setBusy(true)
    setError('')
    try {
      await api(path + '/' + operation, 'POST', payload)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setStock(null)
      await refresh()
      setBusy(false)
    }
  }

  return (
    <div className="terms mt-3">
      <h4 className="font-semibold">开抢复核</h4>
      <p>用商城下单前的结算明细核对。本机确认后打开原商品，订单和付款在商城完成。</p>
      {terminal ? (
        <div>
          <p role="status">
            {
              {
                opened: '已请求打开商城商品页',
                cancelled: '此次复核已取消',
                failed: '商城窗口启动失败',
                opening: '商城窗口启动结果待确认',
              }[review.status as Exclude<typeof review.status, 'awaiting'>]
            }
          </p>
          <Offer value={review.offer} />
        </div>
      ) : (
        <>
          <p>{data?.message}</p>
          {review && offerCurrent ? (
            <div>
              <Offer value={review.offer} />
              <p>你已标记有库存。确认有效至 {stamp(review.expires)}。</p>
              <div className="tools">
                <Button size="small" disabled={busy} onClick={() => submit('confirm', { id: review.id })}>
                  确认并打开原商品
                </Button>
              </div>
            </div>
          ) : candidate ? (
            <div>
              <Offer value={candidate} />
              <label className="switchline">
                已用此账号确认该规格有库存
                <input
                  type="checkbox"
                  checked={stock === candidate.receipt.id}
                  onChange={(e) => setStock(e.target.checked ? candidate.receipt.id : null)}
                />
              </label>
              <Button
                size="small"
                disabled={busy || stock !== candidate.receipt.id}
                onClick={() => submit('prepare', { receipt: candidate.receipt.id, stockConfirmed: true })}
              >
                准备确认
              </Button>
            </div>
          ) : null}
          <div className="tools mt-2">
            {review && (
              <Button
                size="small"
                variant="ghost"
                disabled={busy}
                onClick={() => submit('cancel', { id: review.id })}
              >
                取消本次复核
              </Button>
            )}
            <Button variant="ghost" size="small" onClick={open}>
              记录最新结算
            </Button>
            <Button
              variant="ghost"
              size="small"
              disabled={busy}
              onClick={async () => {
                setStock(null)
                setError('')
                await refresh()
              }}
            >
              刷新复核
            </Button>
          </div>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
