import { useState, useEffect, lazy, Suspense } from 'react'
import { audit, comparable, type Receipt } from './check'
import { cents, yuan, type Item, type Tracking, type Account } from './model'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import type { Update } from './Settings'

const fields = ['商品小计', '已抵扣优惠', '运费', '其他费用', '平台显示应付']
const Trend = lazy(() => import('./Trend'))
function localTime() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

export function Check({
  item,
  watch,
  accounts,
  update,
}: {
  item: Item
  watch?: Tracking
  accounts: Account[]
  update: Update
}) {
  const [amounts, set] = useState(['', '', '', '', ''])
  const [qty, num] = useState('1')
  const [shop, merchant] = useState('')
  const [variant, spec] = useState('')
  const [region, area] = useState('')
  const [account, pick] = useState('')
  const [rows, list] = useState<Receipt[]>([])
  const [error, message] = useState('')
  const [busy, wait] = useState(false)
  const [observed, observe] = useState('')
  const [pin, setPin] = useState(false)
  const [subtotal, discount, freight, extra, due] = amounts.map((s) => cents(s) ?? NaN)
  const data = {
    deal: item.id,
    shop: shop.trim(),
    variant: variant.trim(),
    region: region.trim(),
    account,
    quantity: Number(qty),
    subtotal,
    discount,
    freight,
    extra,
    due,
    product: watch?.product || '',
  }
  const calculation = audit(data)
  const available = accounts.filter((a) => a.platform === item.platform && !a.paused)
  const previous = rows.filter((r) => comparable(r, data))
  const condition = watch?.checkoutCondition
  const verifiedTrend = condition
    ? rows
        .flatMap((r) =>
          r.evidence && comparable(r, condition) ? [{ time: r.evidence.observed, price: r.due }] : [],
        )
        .sort((a, b) => a.time - b.time)
    : []
  const valid =
    calculation?.match &&
    data.shop &&
    data.variant &&
    data.region &&
    available.some((a) => a.id === account) &&
    (!observed || Number.isFinite(new Date(observed).getTime()))
  useEffect(() => {
    if (!watch?.product) return
    api<Receipt[]>('checks/' + item.id)
      .then(list)
      .catch(() => message('未能读取手工核算记录'))
  }, [watch?.product, item.id])
  async function save() {
    if (!valid || busy) return
    wait(true)
    try {
      if (observed) {
        const saved = await update(async () => {
          list(
            await api<Receipt[]>('checks', 'POST', {
              ...data,
              checkoutObserved: new Date(observed).getTime(),
              pinCheckout: pin,
            }),
          )
        }, '已保存结算复核记录')
        if (!saved) return
        message('已保存结算复核记录')
      } else {
        list(await api<Receipt[]>('checks', 'POST', data))
        message('已保存手工核算结果')
      }
      observe('')
      setPin(false)
      set(['', '', '', '', ''])
    } catch (e) {
      message((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <details className="statement">
      <summary>按结算页核算到手价{rows.length ? ' · ' + rows.length + ' 条记录' : ''}</summary>
      <p className="sub">使用平台订单确认页上的整单金额。无费用时填 0，未知时留空。收货地区只填区县。</p>
      {!watch?.product ? (
        <p className="sub">请先绑定原商品并保存关注，再打开此处。</p>
      ) : !available.length ? (
        <p className="sub">请先在账号管理中添加或恢复此平台的本机账号。</p>
      ) : (
        <>
          <label>
            本机账号
            <select
              className="block w-full border rounded-lg p-2 mt-2 border-stone-200"
              value={account}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">请选择对应的账号别名</option>
              {available.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="outline"
            size="small"
            disabled={!available.some((a) => a.id === account)}
            onClick={() =>
              update(
                () => api('accounts/' + account + '/open', 'POST', { deal: item.id }),
                '已请求打开这个账号的商品页',
              )
            }
          >
            用此账号打开原商品
          </Button>
          <div className="grid grid-cols-2 gap-x-3">
            <label>
              店铺
              <input maxLength={60} value={shop} onChange={(e) => merchant(e.target.value)} />
            </label>
            <label>
              商品规格
              <input maxLength={60} value={variant} onChange={(e) => spec(e.target.value)} />
            </label>
            <label>
              配送区县
              <input maxLength={30} value={region} onChange={(e) => area(e.target.value)} />
            </label>
            <label>
              购买数量
              <input type="number" min={1} max={9999} value={qty} onChange={(e) => num(e.target.value)} />
            </label>
            {fields.map((f, i) => (
              <label key={f}>
                {f}（元）
                <input
                  inputMode="decimal"
                  value={amounts[i]}
                  onChange={(e) => set(amounts.map((v, k) => (i === k ? e.target.value : v)))}
                />
              </label>
            ))}
          </div>
          <p className="sub">
            {!calculation
              ? '请补齐费用明细后核算。'
              : '含运费合计 ¥' +
                yuan(calculation.amount) +
                (calculation.match ? '，与填写的应付金额一致。' : '，与填写的应付金额不符，请复核。')}
          </p>
          {previous.length > 0 && (
            <p className="sub">
              同一购买条件上次合计 ¥{yuan(previous[0].due)} · {stamp(previous[0].time)}
            </p>
          )}
          <label className="switchline">
            我已在平台结算页核对这笔应付金额
            <input
              type="checkbox"
              checked={!!observed}
              onChange={(e) => {
                observe(e.target.checked ? localTime() : '')
                setPin(false)
              }}
            />
          </label>
          {observed && (
            <>
              <label>
                结算核对时间
                <input
                  type="datetime-local"
                  step="1"
                  value={observed}
                  onChange={(e) => observe(e.target.value)}
                />
              </label>
              {watch.target && !(condition && comparable(condition, data)) && (
                <label className="switchline">
                  使用此购买条件判断是否达到 ¥{yuan(watch.target)}
                  <input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />
                </label>
              )}
            </>
          )}
          {condition && (
            <div className="terms">
              <b>到手价提醒条件</b>
              <p>
                {accounts.find((a) => a.id === condition.account)?.name ?? '原账号已移除'} · {condition.shop}{' '}
                · {condition.variant} × {condition.quantity} · {condition.region}
              </p>
              <Button
                size="small"
                variant="ghost"
                onClick={() =>
                  update(() => api('checks/' + item.id + '/watch', 'DELETE'), '已关闭到手价提醒')
                }
              >
                取消到手价提醒
              </Button>
              {verifiedTrend.length >= 2 && (
                <div>
                  <h3 className="my-3">同一购买条件的结算记录</h3>
                  <Suspense fallback={<p>正在读取图表…</p>}>
                    <Trend points={verifiedTrend} />
                  </Suspense>
                </div>
              )}
            </div>
          )}
          <Button variant="outline" disabled={!valid || busy} size="small" onClick={save}>
            {observed ? '保存结算复核' : '保存手工核算'}
          </Button>
        </>
      )}
      {error && (
        <p role="status" className="sub">
          {error}
        </p>
      )}
      {rows.slice(0, 5).map((r) => (
        <p key={r.id} className="sub break-all">
          {r.evidence ? '用户核对结算页' : '手工核算'} · {stamp(r.evidence?.observed ?? r.time)} ·{' '}
          {accounts.find((a) => a.id === r.account)?.name || '原账号已移除'} · {r.shop} · {r.variant} ×{' '}
          {r.quantity} · {r.region}
          <br />
          小计 ¥{yuan(r.subtotal)} + 运费 ¥{yuan(r.freight)} + 其他 ¥{yuan(r.extra)} − 优惠 ¥
          {yuan(r.discount)} = ¥{yuan(r.due)}
        </p>
      ))}
    </details>
  )
}
