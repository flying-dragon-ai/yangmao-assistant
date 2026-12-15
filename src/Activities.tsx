import { useEffect, useState } from 'react'
import { Timer, TicketPercent, ArrowUpRight } from 'lucide-react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { categories, cents, entryKinds, yuan, type Entry, type Feed } from './model'
import { platformBatches } from './platform-catalog'
import { dateInChina, dateStart, reportRange, savingsTotals, type ReportPeriod } from './savings'
import type { Update } from './Settings'
import { Photo } from './Detail'
import { PurchaseReview } from './PurchaseReview'
import { ProtectionCases } from './ProtectionCases'
import type { CampaignSnapshot } from './campaign'
type Props = { feed: Feed; update: Update; open: (id: string) => void }

function DeliveryCampaigns() {
  const [result, setResult] = useState<CampaignSnapshot>()
  const [error, setError] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => retry((value) => value + 1), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    let current = true
    api<CampaignSnapshot>('campaigns/meituan')
      .then((snapshot) => {
        if (current) {
          setResult(snapshot)
          setError(false)
        }
      })
      .catch(() => {
        if (current) setError(true)
      })
    return () => {
      current = false
    }
  }, [attempt])
  const unavailable = error || result?.status === 'unavailable'
  return (
    <section className="panel mb-4" aria-labelledby="delivery-campaigns">
      <h2 id="delivery-campaigns">美团外卖活动</h2>
      <p>按配送区域、门店和账号在美团 App 核对可用优惠及应付。页面金额按活动原规则解读。</p>
      {!result && !error && <p role="status">正在读取官方活动…</p>}
      {unavailable && <p role="status">暂时无法读取活动。可以打开官方目录查看。</p>}
      {result?.status === 'stale' && <p role="status">更新失败，显示上次核对且仍在有效期内的活动。</p>}
      {result?.status === 'partial' && <p role="status">部分活动详情读取失败，目前显示已核对的活动。</p>}
      {result?.status === 'ready' && !result.campaigns.length && <p>当前目录没有可核对的活动。</p>}
      <div className="links">
        <a href="https://source.meituan.com/food-delivery" target="_blank" rel="noreferrer">
          官方活动目录 <ArrowUpRight size={14} />
        </a>
        {(unavailable || result?.status === 'stale' || result?.status === 'partial') && (
          <Button
            size="small"
            variant="outline"
            onClick={() => {
              setError(false)
              retry((n) => n + 1)
            }}
          >
            重新检查
          </Button>
        )}
      </div>
      {result?.campaigns.map((item) => (
        <article className="border-t border-stone-100 py-4" key={item.url}>
          <h3 className="font-semibold">{item.title}</h3>
          <p>{item.summary}</p>
          <p>
            {item.start} 至 {item.end ?? '长期在线'} · {item.coverage}
          </p>
          <p>{item.entry}</p>
          <div className="links">
            <a href={item.url} target="_blank" rel="noreferrer">
              查看官方活动规则 <ArrowUpRight size={14} />
            </a>
          </div>
        </article>
      ))}
      {result?.checked && <p className="sub">最近核对 {stamp(result.checked)}</p>}
    </section>
  )
}

export function Offers({ feed, open }: { feed: Feed; open: (id: string) => void }) {
  const deals = feed.items.filter((i) =>
    /领券|优惠券|券后|叠券|用券|满[0-9]+减|[0-9]+元券/.test(i.offer + ' ' + i.title),
  )
  return (
    <>
      <DeliveryCampaigns />
      <div className="panel">
        <h2>含券优惠 · {deals.length}</h2>
        <p>根据公开优惠说明筛选，实际领取条件以平台为准。当前仅支持前往来源手动领取，尚未接入账号券包。</p>
        {!deals.length && (
          <div className="empty">
            <TicketPercent />
            暂未发现含券优惠
          </div>
        )}
        {deals.map((item) => (
          <button className="activity" key={item.id} onClick={() => open(item.id)}>
            <div className="thumb">
              <Photo item={item} />
            </div>
            <div className="grow min-w-0">
              <h3>{item.title}</h3>
              <p className="truncate">{item.offer}</p>
              <small>
                {item.platform} · {item.source} · {stamp(item.checked)}
              </small>
            </div>
            <ArrowUpRight size={18} />
          </button>
        ))}
      </div>
    </>
  )
}
export function Alarms({ feed, update, open }: Props) {
  const [reviewing, setReviewing] = useState('')
  return (
    <div className="panel">
      <h2>开抢提醒</h2>
      <p>从商品详情设置提醒。本机服务需保持运行，超过一分钟的过期任务会跳过。目前不自动下单。</p>
      {!feed.alarms.length && (
        <div className="empty">
          <Timer size={28} />
          尚未设置开抢提醒
        </div>
      )}
      {feed.alarms.map((a) => (
        <div className="message" key={a.deal}>
          <div>
            <h3>{feed.items.find((i) => i.id === a.deal)?.title}</h3>
            <p>
              {stamp(a.due)} · {{ sent: '已写入消息中心', pending: '等待提醒', missed: '已错过' }[a.state]}
            </p>
            <Button variant="outline" size="small" onClick={() => open(a.deal)}>
              商品详情
            </Button>
            {a.state === 'sent' && (
              <Button
                variant="outline"
                size="small"
                aria-expanded={reviewing === a.deal}
                onClick={() => setReviewing(reviewing === a.deal ? '' : a.deal)}
              >
                {reviewing === a.deal ? '收起复核' : '核对本次购买'}
              </Button>
            )}
            <Button
              variant="ghost"
              size="small"
              onClick={() => update(() => api('alarms/' + a.deal, 'DELETE'), '提醒已移除')}
            >
              {a.state === 'pending' ? '取消' : '移除'}
            </Button>
            {reviewing === a.deal && a.state === 'sent' && (
              <PurchaseReview key={a.deal} deal={a.deal} open={() => open(a.deal)} />
            )}
          </div>
        </div>
      ))}
    </div>
  )
}
export function Ledger({ feed, update }: Omit<Props, 'open'>) {
  const [label, setLabel] = useState('')
  const [platform, setShop] = useState<string>('京东')
  const [requested, setAmount] = useState('')
  const [settled, setSettled] = useState('')
  const [kind, choose] = useState<Entry['kind']>('价保')
  const [message, set] = useState('')
  const [date, setDate] = useState(dateInChina(Date.now()))
  const [period, setPeriod] = useState<ReportPeriod>('all')
  const [platformFilter, setPlatformFilter] = useState('')
  const [accountFilter, setAccountFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [account, setAccount] = useState('')
  const [category, setCategory] = useState('')
  const [settleDate, setSettleDate] = useState('')
  const [expires, setExpires] = useState('')
  const [settling, setSettling] = useState<number | null>(null)
  const [actual, setActual] = useState('')
  const [actualDate, setActualDate] = useState('')
  const [start, end] = reportRange(period, date)
  const list = feed.entries.filter((e) => {
    const time = e.settledAt ?? e.time
    return (
      time >= start &&
      time < end &&
      (!platformFilter || e.platform === platformFilter) &&
      (!accountFilter || e.account === accountFilter) &&
      (!categoryFilter || e.category === categoryFilter)
    )
  })
  const { realized, pending, cash } = savingsTotals(list)
  const parseAmount = (value: string, entryKind: Entry['kind']) => {
    if (entryKind !== '积分') return cents(value)
    return /^\d{1,9}$/.test(value.trim()) ? Number(value) : null
  }
  const display = (value: number, entryKind: Entry['kind']) =>
    entryKind === '积分' ? value + ' 分' : '¥' + yuan(value)
  const amountLabels =
    kind === '价保'
      ? ['申请金额（元）', '实际到账（元）']
      : kind === '优惠券'
        ? ['券面额（元）', '实际抵扣（元）']
        : kind === '积分'
          ? ['预计积分（分）', '实际积分（分）']
          : ['预计金额（元）', '实际兑现（元）']
  const save = async () => {
    const amount = parseAmount(requested, kind)
    const paid = settled.trim() ? parseAmount(settled, kind) : null
    if (!amount || !label.trim() || (settled.trim() && (!paid || paid > amount))) {
      set('请填写记录名称、正数金额，实收不能超过申请金额或券面额。')
      return
    }
    if (
      await update(
        () =>
          api('entries', 'POST', {
            label,
            kind,
            requested: amount,
            settled: paid,
            platform,
            account: account || undefined,
            category: category || undefined,
            settledAt: paid && settleDate ? dateStart(settleDate) : undefined,
            expires: kind === '优惠券' && !paid && expires ? new Date(expires).getTime() : undefined,
          }),
        '已记入手工台账',
      )
    ) {
      setLabel('')
      setSettled('')
      setAmount('')
      setSettleDate('')
      setExpires('')
      set('')
    }
  }
  return (
    <div className="panels">
      <ProtectionCases accounts={feed.accounts} update={update} />
      <section className="panel">
        <h2>手动登记</h2>
        <p>自动价保申请尚未接入。仅记录你已在平台核对的结果，请勿填写完整订单号和个人信息。</p>
        <p>
          <a
            className="underline"
            href="https://help.jd.com/user/issue/291-4537.html"
            target="_blank"
            rel="noreferrer"
          >
            京东价格保护规则
          </a>
        </p>
        <label>
          权益类型
          <select
            className="ledger-select"
            value={kind}
            onChange={(e) => {
              choose(entryKinds.find((value) => value === e.target.value) ?? '价保')
              setAmount('')
              setSettled('')
            }}
          >
            {entryKinds.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          平台
          <select
            className="ledger-select"
            value={platform}
            onChange={(e) => {
              setShop(e.target.value)
              setAccount('')
            }}
          >
            {[...platformBatches.flat(), '其他'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <label>
          本机账号
          <select className="ledger-select" value={account} onChange={(e) => setAccount(e.target.value)}>
            <option value="">未指定</option>
            {feed.accounts
              .filter((a) => a.platform === platform)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          品类
          <select className="ledger-select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">未指定</option>
            {categories.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          记录名称
          <input
            maxLength={60}
            placeholder="例如 12 月跑鞋"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label>
          {amountLabels[0]}
          <input value={requested} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} />
        </label>
        <label>
          {amountLabels[1]}
          <input
            value={settled}
            inputMode="decimal"
            placeholder="尚未兑现请留空"
            onChange={(e) => setSettled(e.target.value)}
          />
        </label>
        {settled.trim() && (
          <label>
            兑现日期
            <input
              type="date"
              value={settleDate}
              max={dateInChina(Date.now())}
              onChange={(e) => setSettleDate(e.target.value)}
            />
          </label>
        )}
        {kind === '优惠券' && !settled.trim() && (
          <label>
            券包到期时间（选填）
            <input type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} />
            <small>已在平台券包核对后填写，到期前一天提醒。</small>
          </label>
        )}
        {message && <p className="error">{message}</p>}
        <Button onClick={save}>保存记录</Button>
      </section>
      <section className="panel">
        <h2>省钱报表 · 手工台账</h2>
        <div className="grid grid-cols-2 gap-x-3">
          <label>
            统计周期
            <select
              className="ledger-select"
              value={period}
              onChange={(e) => setPeriod(e.target.value as ReportPeriod)}
            >
              <option value="all">全部时间</option>
              <option value="day">按日</option>
              <option value="week">按周</option>
              <option value="month">按月</option>
              <option value="year">按年</option>
            </select>
          </label>
          {period !== 'all' && (
            <label>
              统计日期
              <input
                type="date"
                required
                value={date}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value)
                }}
              />
            </label>
          )}
          <label>
            筛选平台
            <select
              className="ledger-select"
              value={platformFilter}
              onChange={(e) => {
                setPlatformFilter(e.target.value)
                setAccountFilter('')
              }}
            >
              <option value="">全部平台</option>
              {[...new Set(feed.entries.map((e) => e.platform))].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <label>
            筛选账号
            <select
              className="ledger-select"
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
            >
              <option value="">全部账号</option>
              {feed.accounts
                .filter((a) => !platformFilter || a.platform === platformFilter)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.platform} · {a.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            筛选品类
            <select
              className="ledger-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">全部品类</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="price">
          <strong>¥{yuan(cash)}</strong>
          <span>实收现金与实抵优惠券</span>
        </div>
        <p>
          价保已到账 ¥{yuan(realized.价保)} · 券已抵扣 ¥{yuan(realized.优惠券)} · 现金返利 ¥
          {yuan(realized.现金返利)}
        </p>
        <p>
          其他权益 · 红包 ¥{yuan(realized.红包)} · 返券 ¥{yuan(realized.返券)} · 积分 {realized.积分} 分
        </p>
        <p>
          待兑现 ·{' '}
          {entryKinds
            .filter((k) => pending[k] > 0)
            .map((k) => k + ' ' + display(pending[k], k))
            .join(' · ') || '无'}
        </p>
        {list.length === 0 && <p>当前范围内暂无记录。</p>}
        {list.map((e) => (
          <div className="message" key={e.id}>
            <div>
              <h3>{e.label}</h3>
              <p>
                {e.platform} · {e.kind} ·{' '}
                {feed.accounts.find((a) => a.id === e.account)?.name ??
                  (e.account ? '账号已移除' : '未指定账号')}{' '}
                · {e.category ?? '未指定品类'}
              </p>
              <small>
                登记 {display(e.requested, e.kind)} · {stamp(e.time)} ·{' '}
                {e.voidedAt !== null
                  ? '已撤销'
                  : e.settled === null
                    ? e.expires && e.expires <= Date.now()
                      ? '已到期'
                      : '待兑现'
                    : '实际 ' + display(e.settled, e.kind)}
              </small>
              {e.settledAt !== null && <p>兑现日期 {dateInChina(e.settledAt)}</p>}
              {e.expires && e.settled === null && e.voidedAt === null && <p>{stamp(e.expires)} 到期</p>}
              <div className="mt-3">
                {e.settled === null && e.voidedAt === null && settling !== e.id && (
                  <Button
                    size="small"
                    variant="outline"
                    onClick={() => {
                      setSettling(e.id)
                      setActual('')
                      setActualDate('')
                    }}
                  >
                    记录实收
                  </Button>
                )}
                {settling === e.id && e.voidedAt === null && e.settled === null && (
                  <div>
                    <label>
                      实际兑现{e.kind === '积分' ? '（分）' : '（元）'}
                      <input
                        inputMode="decimal"
                        value={actual}
                        onChange={(ev) => setActual(ev.target.value)}
                      />
                    </label>
                    <label>
                      兑现日期
                      <input
                        type="date"
                        value={actualDate}
                        max={dateInChina(Date.now())}
                        onChange={(ev) => setActualDate(ev.target.value)}
                      />
                    </label>
                    <Button
                      size="small"
                      onClick={async () => {
                        if (
                          await update(
                            () =>
                              api('entries/' + e.id, 'PUT', {
                                settled: parseAmount(actual, e.kind),
                                settledAt: actualDate ? dateStart(actualDate) : undefined,
                              }),
                            '已记录兑现',
                          )
                        )
                          setSettling(null)
                      }}
                    >
                      保存兑现
                    </Button>
                    <Button variant="ghost" size="small" onClick={() => setSettling(null)}>
                      取消编辑
                    </Button>
                  </div>
                )}
                {e.voidedAt === null && (
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => {
                      if (confirm('撤销此记录并从报表扣除金额？'))
                        void update(() => api('entries/' + e.id + '/void', 'POST'), '记录已撤销')
                    }}
                  >
                    撤销
                  </Button>
                )}
              </div>
            </div>
          </div>
        ))}
      </section>
    </div>
  )
}
