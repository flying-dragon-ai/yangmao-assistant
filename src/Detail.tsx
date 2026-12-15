import { useState, useEffect, useCallback, lazy, Suspense } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { X, ExternalLink, Heart, TrendingDown, Info, ImageOff } from 'lucide-react'
import { api, stamp } from './api'
import {
  type Account,
  type Item,
  type JdPromotion,
  type Tracking,
  type Point,
  cents,
  yuan,
  isOfficialStore,
  isTicketSource,
  offerPriceLabel,
} from './model'
import { Check } from './ManualCheck'
import { VipQuote } from './VipQuote'
import { canVerifyProduct } from './deal-groups'
import { Button } from './components/ui/button'
import { CloudWatch } from './CloudWatch'
import { DamaiRules } from './DamaiRules'
const Trend = lazy(() => import('./Trend'))
export function Photo({ item }: { item: Item }) {
  const [broken, set] = useState(false)
  return item.image && !broken ? (
    <img
      src={item.image}
      loading="lazy"
      onError={() => set(true)}
      referrerPolicy="no-referrer"
      alt={item.title}
    />
  ) : (
    <span className="placeholder">
      <ImageOff size={26} />
      暂无商品图
    </span>
  )
}
export function Price({ item }: { item: Item }) {
  return (
    <div className="price">
      <strong>
        <small>¥</small>
        {yuan(item.price)}
      </strong>
      <span>{offerPriceLabel(item)}</span>
    </div>
  )
}
export function Detail({
  accounts,
  jdPromotionEnabled,
  pddPromotionEnabled,
  vipPromotionEnabled,
  item,
  watch,
  close,
  update,
}: {
  item: Item
  watch?: Tracking
  accounts: Account[]
  jdPromotionEnabled?: boolean
  pddPromotionEnabled?: boolean
  vipPromotionEnabled?: boolean
  close: () => void
  update: (op: () => Promise<unknown>, message: string) => Promise<boolean>
}) {
  const ticket = isTicketSource(item.source)
  const sameSkuQuote = item.source === '华为商城' || item.source === '小红书'
  const [points, setPoints] = useState<Point[]>([])
  const [target, setTarget] = useState(watch?.target ? yuan(watch.target) : '')
  const [product, setProduct] = useState(watch?.product || '')
  const [proof, setProof] = useState(() =>
    watch?.identityVerified ? { title: item.title, buy: item.buy } : null,
  )
  const verified = proof?.title === item.title && proof.buy === item.buy
  function changeProduct(value: string) {
    setProduct(value)
    setProof(null)
  }
  const [candidate, found] = useState('')
  const [locating, busy] = useState(false)
  const [locateError, problem] = useState('')
  const [promotion, setPromotion] = useState<{ product: JdPromotion | null; checked: number }>()
  const [promotionError, setPromotionError] = useState('')
  const [queryingPromotion, setQueryingPromotion] = useState(false)
  const [goodsSign, setGoodsSign] = useState('')
  const [pddResult, setPddResult] = useState<{
    product: { title: string; price: number | null; matchingGoodsId: boolean } | null
    checked: number
  }>()
  const [pddError, setPddError] = useState('')
  const [pddBusy, setPddBusy] = useState(false)
  async function queryPdd() {
    setPddBusy(true)
    setPddError('')
    try {
      const result = await api<typeof pddResult>('pdd-promotion/' + item.id, 'POST', { goodsSign })
      setPddResult(result)
    } catch (e) {
      setPddResult(undefined)
      setPddError((e as Error).message)
    } finally {
      setPddBusy(false)
    }
  }
  async function lookupPromotion() {
    setQueryingPromotion(true)
    setPromotionError('')
    try {
      setPromotion(await api<{ product: JdPromotion | null; checked: number }>('jd-union/' + item.id, 'POST'))
    } catch (e) {
      setPromotionError((e as Error).message)
    } finally {
      setQueryingPromotion(false)
    }
  }
  async function locate() {
    busy(true)
    problem('')
    try {
      const { url } = await api<{ url: string }>('locate/' + item.id, 'POST')
      found(url)
    } catch (e) {
      problem((e as Error).message)
    } finally {
      busy(false)
    }
  }
  const [issue, setIssue] = useState('')
  const [when, alarm] = useState('')
  const refreshHistory = useCallback(() => {
    api<Point[]>('history/' + item.id)
      .then(setPoints)
      .catch(() => setIssue('无法读取价格记录'))
  }, [item.id])
  useEffect(refreshHistory, [refreshHistory, item.checked])
  async function save() {
    const value = target.trim() ? cents(target) : null
    if (target.trim() && !value) {
      setIssue('目标价必须大于零，最多两位小数')
      return
    }
    if (
      await update(
        () =>
          api('tracking', 'PUT', {
            id: item.id,
            target: value,
            product: product.trim() || null,
            verify: verified ? proof : false,
          }),
        watch ? '已保存监控设置' : '已加入我的关注',
      )
    )
      close()
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="drawer">
          <div className="drawerHead">
            <Dialog.Title>优惠详情</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="关闭">
                <X size={20} />
              </Button>
            </Dialog.Close>
          </div>
          <div className="drawerBody">
            <div className="itemSummary">
              <div className="preview">
                <Photo item={item} />
              </div>
              <div>
                <small>
                  {item.platform} · {item.source}
                </small>
                <h2>{item.title}</h2>
                <Price item={item} />
              </div>
            </div>
            <Dialog.Description className="sub">
              最近采集于 {stamp(item.checked)} ·{' '}
              {ticket ? '场次、票档和应付金额以购票页为准' : '个人到手价待核实'}
            </Dialog.Description>
            <div className="terms">
              <b>
                <Info size={15} /> 优惠条件
              </b>
              <p>{item.offer}</p>
              {item.source === '苏宁易购' && <p>库存与配送以商城为准，打开商品页可能需要登录。</p>}
            </div>
            <div className="links">
              {watch?.product && !isOfficialStore(item.source) && (
                <a href={watch.product} target="_blank" rel="noreferrer">
                  原商品 <ExternalLink size={14} />
                </a>
              )}
              {item.buy && (
                <a className="go" href={item.buy} target="_blank" rel="noreferrer">
                  去商城 · 推广链接 <ExternalLink size={14} />
                </a>
              )}
              <a href={item.url} target="_blank" rel="noreferrer">
                {ticket ? '官方演出页' : isOfficialStore(item.source) ? '官方商品页' : '查看原文'}{' '}
                <ExternalLink size={14} />
              </a>
            </div>
            {item.source === '大麦' && <DamaiRules key={item.id} id={item.id} />}
            {item.platform === '唯品会' && watch?.product && vipPromotionEnabled && (
              <VipQuote key={watch.product} id={item.id} />
            )}
            {item.platform === '京东' && watch?.product && jdPromotionEnabled && (
              <>
                <Button size="small" variant="outline" disabled={queryingPromotion} onClick={lookupPromotion}>
                  {queryingPromotion ? '正在查京东联盟…' : '查京东联盟商品'}
                </Button>
                {promotion && (
                  <p className="sub">
                    {promotion.product
                      ? promotion.product.title +
                        (promotion.product.price === null
                          ? ' · 报价待核实'
                          : ' · 联盟商品价 ¥' + yuan(promotion.product.price))
                      : '京东联盟未返回该商品'}{' '}
                    · {stamp(promotion.checked)}
                  </p>
                )}
                {promotionError && (
                  <p className="sub" role="alert">
                    {promotionError}
                  </p>
                )}
              </>
            )}
            {pddPromotionEnabled && watch?.product && item.platform === '拼多多' && (
              <section>
                <h3>查多多进宝推广商品</h3>
                <label>
                  多多进宝商品标识（goods_sign）
                  <input value={goodsSign} onChange={(e) => setGoodsSign(e.target.value)} maxLength={250} />
                </label>
                <Button
                  size="small"
                  variant="outline"
                  disabled={pddBusy || !goodsSign.trim()}
                  onClick={queryPdd}
                >
                  查询推广商品
                </Button>
                {pddResult && (
                  <p className="sub">
                    {pddResult.product
                      ? pddResult.product.title +
                        ' · ' +
                        (pddResult.product.price === null
                          ? '拼团价待核实'
                          : '最低拼团参考价 ¥' + yuan(pddResult.product.price)) +
                        (pddResult.product.matchingGoodsId ? ' · 商品编号匹配' : ' · 商品编号待核对')
                      : '未找到与标识匹配的商品'}{' '}
                    · {stamp(pddResult.checked)}
                  </p>
                )}
                {pddError && (
                  <p className="sub" role="alert">
                    {pddError}
                  </p>
                )}
              </section>
            )}
            {item.buy && !candidate && (
              <Button size="small" variant="outline" disabled={locating} onClick={locate}>
                {locating ? '正在定位…' : '从推广链接定位原商品'}
              </Button>
            )}
            {locateError && (
              <p role="alert" className="sub">
                {locateError}
              </p>
            )}
            {candidate && (
              <div className="terms">
                <b>已定位商品链接 · 规格待核对</b>
                <p className="break-all">{candidate}</p>
                <div className="links">
                  <a href={candidate} target="_blank" rel="noreferrer">
                    打开原商品 <ExternalLink size={14} />
                  </a>
                  <Button
                    size="small"
                    variant="outline"
                    disabled={product === candidate}
                    onClick={() => changeProduct(candidate)}
                  >
                    {product === candidate ? '已填入，保存关注后生效' : '填入关注设置'}
                  </Button>
                </div>
              </div>
            )}
            <section>
              <h3>
                <TrendingDown size={18} />
                来源报价走势
              </h3>
              {points.length > 1 ? (
                <Suspense fallback={<p>载入中…</p>}>
                  <Trend points={points} />
                </Suspense>
              ) : (
                <p className="sub">已记录 {points.length} 次，下一次收录后显示趋势。</p>
              )}
              {points.length > 0 && (
                <div className="range">
                  最低 ¥{yuan(Math.min(...points.map((x) => x.price)))}
                  <span>最高 ¥{yuan(Math.max(...points.map((x) => x.price)))}</span>
                  <span>{points.length} 次记录</span>
                </div>
              )}
            </section>
            <section>
              <h3>
                <Heart size={17} />
                {watch ? '管理关注' : '关注这条优惠'}
              </h3>
              {watch && (
                <p className="sub">
                  {watch.note} · 最近收录 {stamp(watch.lastSeen || watch.created)}
                  {watch.lastReview && (
                    <>
                      <br />
                      最近回查 {stamp(watch.lastReview)}
                    </>
                  )}
                </p>
              )}
              {!ticket && (
                <>
                  <label>
                    目标到手价（可选）
                    <input
                      value={target}
                      onChange={(e) => setTarget(e.target.value)}
                      inputMode="decimal"
                      placeholder="输入金额，单位为元"
                    />
                  </label>
                  <label>
                    绑定原商品链接（可选）
                    <input
                      value={product}
                      onChange={(e) => changeProduct(e.target.value)}
                      placeholder="粘贴同平台的 HTTPS 商品链接"
                    />
                  </label>
                </>
              )}
              {canVerifyProduct(item, product) && (
                <label className="switchline">
                  已核对这条优惠与链接的商品、店铺、规格和成色一致
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => setProof(e.target.checked ? { title: item.title, buy: item.buy } : null)}
                  />
                </label>
              )}
              <p className="sub">
                {ticket
                  ? '关注后记录同一演出的公开报价变化。场次和票档需在官方演出页选择。'
                  : item.source === '苏宁易购'
                    ? '关注后定时复查同一商品和店铺的上海公开报价。'
                    : sameSkuQuote
                      ? '同规格商城标价可从详情页回查。'
                      : '关注后定时复查来源报价。'}
                {!ticket &&
                  '绑定原商品后，可用独立账号打开商品并记录结算复核。达标提醒使用同一购买条件下的新复核记录。'}
              </p>
              {watch &&
                (!isOfficialStore(item.source) || item.source === '苏宁易购' || ticket || sameSkuQuote) && (
                  <Button
                    size="small"
                    variant="outline"
                    onClick={async () => {
                      setIssue('')
                      await update(() => api('review/' + item.id, 'POST'), '来源报价已更新')
                    }}
                  >
                    {ticket
                      ? '回查演出公开报价'
                      : item.source === '苏宁易购'
                        ? '回查上海公开报价'
                        : sameSkuQuote
                          ? '回查同规格商城标价'
                          : '回查原文报价'}
                  </Button>
                )}
              {watch && item.source === '苏宁易购' && (
                <CloudWatch id={item.id} historyChanged={refreshHistory} />
              )}
              {issue && <p className="error">{issue}</p>}
            </section>
            {!ticket && <Check item={item} watch={watch} accounts={accounts} update={update} />}
            <section>
              <h3>开抢提醒</h3>
              <label>
                本机时间
                <input type="datetime-local" value={when} onChange={(e) => alarm(e.target.value)} />
              </label>
              <Button
                variant="outline"
                disabled={!when}
                onClick={async () => {
                  if (
                    await update(
                      () => api('alarms', 'POST', { deal: item.id, due: new Date(when).getTime() }),
                      '已设置开抢提醒',
                    )
                  )
                    close()
                }}
              >
                设置或更新提醒
              </Button>
              <p className="sub">到点发送站内消息，可在设置开启系统通知。不会自动提交订单。</p>
            </section>
          </div>
          <div className="drawerFoot">
            {watch && (
              <Button
                variant="outline"
                onClick={async () => {
                  if (await update(() => api('tracking/' + item.id, 'DELETE'), '已取消关注')) close()
                }}
              >
                取消关注
              </Button>
            )}
            <Button className="grow" onClick={save}>
              {watch ? '保存设置' : '加入我的关注'}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
