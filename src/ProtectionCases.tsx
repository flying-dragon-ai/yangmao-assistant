import { useState } from 'react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { cents, yuan, type Account } from './model'
import {
  protectionOutcome,
  type ProtectionCase,
  type ProtectionOutcome,
  type ProtectionRequest,
} from './protection'
import type { Update } from './Settings'

type Props = { accounts: Account[]; update: Update }
const route = 'price-protection'
function RequestResult({
  request,
  change,
}: {
  request: ProtectionRequest
  change: (path: string, body: unknown, success: string) => Promise<boolean>
}) {
  const [outcome, setOutcome] = useState<ProtectionOutcome>('现金到账')
  const [received, setAmount] = useState('')
  const [checked, verify] = useState(false)
  const amount =
    outcome === '驳回'
      ? 0
      : outcome === '已收到积分'
        ? /^\d{1,9}$/.test(received.trim())
          ? Number(received)
          : null
        : cents(received)
  return (
    <div className="mt-3">
      <label>
        平台结果
        <select
          className="ledger-select"
          value={outcome}
          onChange={(e) => {
            setOutcome(protectionOutcome.find((v) => v === e.target.value) ?? '现金到账')
            setAmount('')
            verify(false)
          }}
        >
          {protectionOutcome.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      {outcome !== '驳回' && (
        <label>
          实际收到{outcome === '已收到积分' ? '（分）' : '（元）'}
          <input inputMode="decimal" value={received} onChange={(e) => setAmount(e.target.value)} />
        </label>
      )}
      <label className="switchline">
        已核对平台处理结果，此次到账尚未另记台账
        <input type="checkbox" checked={checked} onChange={(e) => verify(e.target.checked)} />
      </label>
      <Button
        size="small"
        disabled={!checked || amount === null || (amount === 0 && outcome !== '驳回')}
        onClick={() =>
          change(
            route + '/attempts/' + request.id + '/result',
            { outcome, received: amount, checked },
            '已登记价保结果',
          )
        }
      >
        保存处理结果
      </Button>
    </div>
  )
}
function Order({
  order,
  accounts,
  update,
  change,
}: Props & {
  order: ProtectionCase
  change: (path: string, body: unknown, success: string) => Promise<boolean>
}) {
  const [difference, edit] = useState('')
  const [checked, setChecked] = useState(false)
  const [allowAdditional, allow] = useState(false)
  const account = accounts.find((a) => a.id === order.account)
  const pending = order.attempts.find((a) => a.outcome === null)
  const opened = order.expires > Date.now()
  const baseline = Math.max(0, ...order.attempts.map((a) => a.difference))
  const amount = cents(difference)
  return (
    <section className="border-t border-stone-200 py-4">
      <h3 className="font-semibold">{order.reference}</h3>
      <p>
        {account?.name ?? '账号已移除'} · 原订单 ¥{yuan(order.paid)} · {stamp(order.expires)} 截止
      </p>
      {account && (
        <Button
          variant="outline"
          size="small"
          disabled={account.paused}
          onClick={() =>
            update(
              () => api('accounts/' + account.id + '/open', 'POST', { service: 'price-protection' }),
              '已请求打开该账号的京东价保',
            )
          }
        >
          打开此账号的京东价保
        </Button>
      )}
      {order.attempts.map((req) => (
        <p key={req.id}>
          {stamp(req.recorded)} · 登记申请 ¥{yuan(req.requested)} · {req.outcome ?? '结果待核对'}
          {req.credited
            ? ' · ' + (req.outcome === '已收到积分' ? req.credited + ' 分' : '¥' + yuan(req.credited))
            : ''}
        </p>
      ))}
      {pending ? (
        <div>
          <p>上一笔结果待核对。核对完成后才能登记下一笔。</p>
          <RequestResult key={pending.id} request={pending} change={change} />
        </div>
      ) : !opened ? (
        <p>价保期限已结束。</p>
      ) : (
        account &&
        !account.paused && (
          <div>
            <label>
              按原订单金额计算的总差额（元）
              <input
                inputMode="decimal"
                value={difference}
                onChange={(e) => {
                  edit(e.target.value)
                  setChecked(false)
                }}
              />
            </label>
            <p>
              已申请覆盖 ¥{yuan(baseline)} · 本次新增 ¥{yuan(Math.max(0, (amount ?? 0) - baseline))}
            </p>
            {baseline > 0 && (
              <label className="switchline">
                已确认平台允许追加申请
                <input type="checkbox" checked={allowAdditional} onChange={(e) => allow(e.target.checked)} />
              </label>
            )}
            <label className="switchline">
              已在京东提交这次差价申请，等待核对平台结果
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            </label>
            <Button
              size="small"
              disabled={
                !checked ||
                !amount ||
                amount <= baseline ||
                amount > order.paid ||
                (baseline > 0 && !allowAdditional)
              }
              onClick={async () => {
                if (
                  await change(
                    route + '/' + order.id + '/attempts',
                    { difference: amount, allowAdditional, checked },
                    '已登记申请，等待平台结果',
                  )
                ) {
                  edit('')
                  setChecked(false)
                  allow(false)
                }
              }}
            >
              登记本次申请
            </Button>
          </div>
        )
      )}
    </section>
  )
}
export function ProtectionCases({ accounts, update }: Props) {
  const [orders, setOrders] = useState<ProtectionCase[] | null>(null)
  const [account, choose] = useState('')
  const [reference, name] = useState('')
  const [price, setPrice] = useState('')
  const [expiry, setExpiry] = useState('')
  const [failure, setFailure] = useState('')
  const usable = accounts.filter((a) => a.platform === '京东' && !a.paused)
  async function refresh() {
    try {
      setOrders(await api<ProtectionCase[]>(route))
      setFailure('')
    } catch (e) {
      setFailure((e as Error).message)
    }
  }
  async function change(path: string, body: unknown, success: string) {
    const done = await update(() => api(path, 'POST', body), success)
    await refresh()
    return done
  }
  return (
    <details
      className="panel md:col-span-2"
      onToggle={(e) => {
        if (e.currentTarget.open) void refresh()
      }}
    >
      <summary className="cursor-pointer font-semibold">京东逐单价保</summary>
      <p>按实际平台期限登记订单别名和结果。结果待核对时暂停追加。退款到账后自动记入本机报表。</p>
      {usable.length === 0 ? (
        <p>新增订单前，先在账号管理登记或恢复京东账号。</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
          <label>
            京东账号
            <select
              aria-label="京东账号"
              className="ledger-select"
              value={account}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="">请选择账号</option>
              {usable.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            本机订单别名
            <input
              maxLength={40}
              value={reference}
              onChange={(e) => name(e.target.value)}
              placeholder="例如跑鞋那一单"
            />
          </label>
          <label>
            原订单应付金额（元）
            <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" />
          </label>
          <label>
            平台价保截止时间
            <input type="datetime-local" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
          </label>
          <Button
            className="justify-self-start"
            size="small"
            disabled={!account || !reference.trim() || !cents(price) || !expiry}
            onClick={async () => {
              if (
                await change(
                  route,
                  { account, reference, paid: cents(price), expires: new Date(expiry).getTime() },
                  '已登记京东价保订单',
                )
              ) {
                name('')
                setPrice('')
                setExpiry('')
              }
            }}
          >
            登记价保订单
          </Button>
        </div>
      )}
      {failure && (
        <p role="alert" className="sub">
          {failure}
        </p>
      )}
      {orders?.length === 0 && <p>尚无逐单追踪记录。</p>}
      {orders?.map((order) => (
        <Order key={order.id} order={order} accounts={accounts} update={update} change={change} />
      ))}
    </details>
  )
}
