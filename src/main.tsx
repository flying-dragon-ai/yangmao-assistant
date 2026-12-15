import { createRoot } from 'react-dom/client'
import { Accounts } from './Accounts'
import { Alarms, Offers, Ledger } from './Activities'
import { Compare } from './Compare'
import { BookCompare } from './BookCompare'
import { useState, useEffect, useCallback, useRef } from 'react'
import {
  LayoutGrid,
  List,
  ChevronDown,
  Compass,
  Heart,
  TicketPercent,
  ShieldCheck,
  Timer,
  Bell,
  Users,
  Settings2,
  Search,
  RefreshCw,
  Menu,
  X,
  SlidersHorizontal,
  ArrowUpRight,
  Flame,
  ChevronRight,
  Inbox,
  Check,
} from 'lucide-react'
import { api, ago, clock, stamp } from './api'
import { categories, sources, type Run, type Feed, type Item, yuan, offerPriceLabel } from './model'
import { visibleItems } from './filter'
import { Detail, Photo, Price } from './Detail'
import { Button } from './components/ui/button'
import { Settings, Inbox as Messages } from './Settings'
import { DewuProductPreview } from './DewuProductPreview'
import { dewuShare, type DewuPreview } from './dewu-link'
import { DouyinProductPreview } from './DouyinProductPreview'
import { douyinLink, type DouyinPreview } from './douyin-link'
import { groupOffers } from './deal-groups'
import { productLink } from './product-link'
import { WechatPreview } from './WechatShop'
import { wechatShopLink, type WechatShopPreview } from './wechat-shop'
import { xhsListing } from './xiaohongshu-link'
import './style.css'
const importable =
  /^https:\/\/(?:(?:(?:www\.)?(?:smzdm|guangdiu|mi)\.com|(?:www|item)\.vmall\.com|product\.(?:dangdang|suning)\.com)\/|show\.maoyan\.com\/qqw\/detail\?)/i

const nav = [
  ['发现优惠', Compass],
  ['我的关注', Heart],
  ['含券优惠', TicketPercent],
  ['价保台账', ShieldCheck],
  ['开抢提醒', Timer],
  ['消息中心', Bell],
  ['账号管理', Users],
  ['系统设置', Settings2],
] as const
function Choice({
  value,
  options,
  onChange,
  label,
}: {
  value: string
  options: string[]
  onChange: (s: string) => void
  label: string
}) {
  return (
    <label className="choice">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
function Card({
  item,
  saved,
  show,
  toggle,
  note,
  related,
  openOffer,
}: {
  item: Item
  saved: boolean
  show: () => void
  toggle: () => void
  note?: string
  related: Item[]
  openOffer: (id: string) => void
}) {
  return (
    <article className={related.length > 1 ? 'card grouped' : 'card'}>
      <button className="detailButton" onClick={show} aria-label={'查看 ' + item.title}>
        <div className="mediaBox">
          <Photo item={item} />
        </div>
        <div className="copy">
          <h3>
            <span className="mall" data-shop={item.platform}>
              {item.platform}
            </span>
            {item.title}
          </h3>
          <Price item={item} />
          {note && <p className="trackingNote">{note}</p>}
          <div className="meta">
            <span className="sourceMark" data-source={item.source}>
              {
                {
                  逛丢: '逛',
                  什么值得买: '值',
                  小米商城: '米',
                  华为商城: '华',
                  当当: '当',
                  苏宁易购: '苏',
                  猫眼: '猫',
                  大麦: '麦',
                  小红书: '红',
                }[item.source]
              }
            </span>
            {item.source}
            <span className="dot">·</span>
            {ago(item.checked)}更新
            <ArrowUpRight className="arr" size={16} />
          </div>
        </div>
      </button>
      {related.length > 1 && (
        <details className="offer-group">
          <summary>{related.length} 条同商品报价</summary>
          <ul>
            {related.map((offer) => (
              <li key={offer.id}>
                <button type="button" onClick={() => openOffer(offer.id)}>
                  <span>
                    {offer.source} · {offer.title}
                  </span>
                  <span>
                    {offerPriceLabel(offer)} ¥{yuan(offer.price)} · {stamp(offer.checked)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
      <button
        className={'save ' + (saved ? 'saved' : '')}
        aria-label={saved ? '管理关注' : '关注商品'}
        aria-pressed={saved}
        onClick={toggle}
      >
        <Heart size={18} fill={saved ? 'currentColor' : 'none'} />
      </button>
    </article>
  )
}
function App() {
  const [page, go] = useState(0)
  const [feed, setFeed] = useState<Feed>()
  const [selected, open] = useState('')
  const [q, query] = useState('')
  const [platform, shop] = useState('全部平台')
  const [source, from] = useState('全部来源')
  const [sort, order] = useState('最新收录')
  const [category, change] = useState('全部')
  const [showFilters, filters] = useState(false)
  const [mobile, menu] = useState(false)
  const [range, setRange] = useState(['', ''])
  const [exclude, hide] = useState(localStorage.getItem('exclude') || '')
  const [layout, display] = useState(localStorage.getItem('layout') || 'grid')
  const [offline, fail] = useState(false)
  const [updating, spin] = useState(false)
  const [importing, importBusy] = useState(false)
  const [dewu, setDewu] = useState<{ input: string; product: DewuPreview }>()
  const [douyin, setDouyin] = useState<{ input: string; product: DouyinPreview }>()
  const [wechat, setWechat] = useState<{ input: string; product: WechatShopPreview }>()
  const [message, toast] = useState('')
  const timer = useRef<number>(0)
  const latestNotice = useRef<number | undefined>(undefined)
  const search = useRef<HTMLInputElement>(null)
  const notify = useCallback((m: string) => {
    toast(m)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => toast(''), 3800)
  }, [])
  const reload = useCallback(async () => {
    try {
      const data = await api<Feed>('feed')
      if (
        data.config.desktop &&
        latestNotice.current !== undefined &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        const incoming = data.notices.filter(
          (n) => n.id > (latestNotice.current || 0) && n.title !== '通知测试' && !n.seen,
        )
        if (incoming.length) {
          const first = incoming[0]
          new Notification(
            incoming.length === 1 ? first.title : '羊毛助手 · ' + incoming.length + ' 条新消息',
            { body: first.body, tag: 'ym-' + first.id, icon: '/mark.svg' },
          )
        }
      }
      latestNotice.current = data.notices[0]?.id ?? 0
      setFeed(data)
      fail(false)
    } catch {
      fail(true)
    }
  }, [])
  useEffect(() => {
    void reload()
    const id = setInterval(reload, feed?.busy ? 1500 : 15000)
    return () => clearInterval(id)
  }, [feed?.busy, reload])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault()
        search.current?.focus()
      }
      if (e.key === 'Escape') {
        menu(false)
        filters(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const update = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn()
      await reload()
      notify(msg)
      return true
    } catch (e) {
      await reload()
      notify((e as Error).message)
      return false
    }
  }
  async function refresh() {
    if (updating || feed?.busy) return
    spin(true)
    try {
      const runs = await api<Run[]>('refresh', 'POST')
      await reload()
      const n = runs.reduce((v, r) => v + r.found, 0)
      notify(
        n
          ? '已获取 ' + n + ' 条优惠' + (runs.some((r) => r.error) ? '，部分来源失败' : '')
          : '本次更新失败，请查看采集记录',
      )
    } catch {
      notify('无法连接本机服务')
    } finally {
      spin(false)
    }
  }
  const reset = () => {
    query('')
    shop('全部平台')
    from('全部来源')
    change('全部')
    setRange(['', ''])
    filters(false)
  }
  async function importByUrl() {
    const input = q.trim()
    importBusy(true)
    try {
      if (dewuShare(input)) {
        setDewu(undefined)
        setDewu({ input, product: await api<DewuPreview>('dewu/preview', 'POST', { url: input }) })
        return
      }
      if (douyinLink(input)) {
        setDouyin(undefined)
        setDouyin({ input, product: await api<DouyinPreview>('douyin/preview', 'POST', { url: input }) })
        return
      }
      if (wechatShopLink(input)) {
        setWechat(undefined)
        setWechat({
          input,
          product: await api<WechatShopPreview>('wechat-shop/preview', 'POST', { url: input }),
        })
        return
      }
      const { id } = await api<{ id: string }>('articles/import', 'POST', { url: input })
      reset()
      await reload()
      open(id)
    } catch (e) {
      notify((e as Error).message)
    } finally {
      importBusy(false)
    }
  }
  function navigate(i: number) {
    go(i)
    reset()
    menu(false)
    window.scrollTo(0, 0)
  }
  const watching = new Map(feed?.tracking.map((t) => [t.id, t]))
  const list = feed?.items || []
  const shops = ['全部平台', ...new Set(list.map((d) => d.platform))]
  const filtered = visibleItems(list, page === 1 ? [] : exclude.split(/[,，]/)).filter(
    (d) =>
      (page !== 1 || watching.has(d.id)) &&
      (category === '全部' || category === d.category) &&
      (source === '全部来源' || d.source === source) &&
      (platform === '全部平台' || d.platform === platform) &&
      (!range[0] || d.price >= +range[0] * 100) &&
      (!range[1] || d.price <= +range[1] * 100) &&
      q
        .trim()
        .toLowerCase()
        .split(/\s+/)
        .every((part) =>
          [d.title, d.platform, d.offer, d.url, d.buy || '', watching.get(d.id)?.product || '']
            .join(' ')
            .toLowerCase()
            .includes(part),
        ),
  )
  filtered.sort((a, b) =>
    sort === '价格从低到高'
      ? a.price - b.price
      : sort === '价格从高到低'
        ? b.price - a.price
        : sort === '最近更新'
          ? b.checked - a.checked
          : b.firstSeen - a.firstSeen,
  )
  const results =
    page === 0
      ? groupOffers(filtered, watching)
      : filtered.map((offer) => ({ key: offer.id, offers: [offer] }))
  const item = list.find((d) => d.id === selected)
  const count = feed?.notices.filter((x) => !x.seen).length || 0
  const busy = updating || feed?.busy
  const lastRun = feed?.runs.find((x) => !x.error)
  const dewuInput = !!dewuShare(q.trim())
  const douyinInput = !!douyinLink(q.trim())
  const wechatInput = !!wechatShopLink(q.trim())
  const xhsInput = !!xhsListing(q.trim())
  const canReadLink =
    dewuInput ||
    douyinInput ||
    wechatInput ||
    xhsInput ||
    importable.test(q.trim()) ||
    productLink(q)?.platform === '大麦'
  const dewuProduct = page === 0 && dewu?.input === q.trim() ? dewu.product : undefined
  const douyinProduct = page === 0 && douyin?.input === q.trim() ? douyin.product : undefined
  const wechatProduct = page === 0 && wechat?.input === q.trim() ? wechat.product : undefined
  return (
    <div className="shell">
      {mobile && <button className="shade" aria-label="收起导航" onClick={() => menu(false)} />}
      <aside className={mobile ? 'sidebar expanded' : 'sidebar'}>
        <button className="brand" onClick={() => navigate(0)}>
          <img src="/mark.svg" alt="" />
          羊毛助手
        </button>
        <nav>
          {nav.map(([title, Symbol], i) => (
            <div key={title}>
              {i === 2 && <div className="navLabel">省钱工具</div>}
              {i === 5 && <div className="navLabel">个人中心</div>}
              <button
                className={page === i ? 'active' : ''}
                aria-current={page === i ? 'page' : undefined}
                onClick={() => navigate(i)}
              >
                <Symbol strokeWidth={1.8} size={19} />
                {title}
                {i === 1 && watching.size > 0 && <small>{watching.size}</small>}
                {i === 5 && count > 0 && <small>{count}</small>}
              </button>
            </div>
          ))}
        </nav>
        <button className="local" onClick={() => navigate(7)}>
          <span className={offline ? 'lamp off' : 'lamp'} />
          <div>
            {offline ? '连接中断' : '本机服务'}
            <small>
              {busy ? '正在采集…' : feed?.next ? '下次更新 ' + clock(feed.next) : '自动采集已暂停'}
            </small>
          </div>
          <ChevronRight size={14} />
        </button>
      </aside>
      <main>
        <header className="bar">
          <Button
            className="menuButton"
            size="icon"
            variant="ghost"
            onClick={() => menu(true)}
            aria-label="打开菜单"
          >
            <Menu size={21} />
          </Button>
          <div className="search">
            <Search size={18} />
            <input
              type="search"
              ref={search}
              placeholder="搜索商品、品牌或粘贴优惠链接"
              value={q}
              aria-label="搜索优惠"
              onChange={(e) => {
                if (page > 1) go(0)
                query(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !importing && canReadLink) void importByUrl()
              }}
            />
            <kbd>/</kbd>
          </div>
          <div className="rightTools">
            <Button variant="outline" size="small" disabled={busy} onClick={refresh} aria-label="刷新优惠">
              <RefreshCw className={busy ? 'spin' : ''} size={15} />
              <span>{busy ? '更新中' : '刷新优惠'}</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="bell"
              aria-label="打开消息中心"
              onClick={() => navigate(5)}
            >
              <Bell size={20} />
              {count > 0 && <i />}
            </Button>
            <button className="profile" aria-label="本机设置" onClick={() => navigate(7)}>
              本
            </button>
          </div>
        </header>
        <div className="content">
          {offline && (
            <div className="error">
              本机服务连接中断，显示上次加载的数据。<button onClick={reload}>重新连接</button>
            </div>
          )}
          <div className="pageTitle">
            <h1>{nav[page][0]}</h1>
            {page <= 1 && (
              <span>
                {filtered.length} 条{page === 1 ? '关注' : '优惠'}
                {results.length < filtered.length && ` · ${results.length} 张卡片`}
                {lastRun && ' · ' + clock(lastRun.time) + ' 更新'}
              </span>
            )}
            {page <= 1 && (
              <div className="layouts">
                {(['grid', 'list'] as const).map((l) => (
                  <button
                    key={l}
                    aria-label={l === 'grid' ? '网格视图' : '列表视图'}
                    className={layout === l ? 'active' : ''}
                    onClick={() => {
                      display(l)
                      localStorage.setItem('layout', l)
                    }}
                  >
                    {l === 'grid' ? <LayoutGrid size={17} /> : <List size={18} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {page <= 1 && (
            <>
              {page === 1 && (
                <Button variant="outline" size="small" onClick={() => navigate(3)}>
                  查看省钱报表 <ChevronRight size={14} />
                </Button>
              )}
              {page === 1 && feed && <Compare feed={feed} open={open} />}
              {page === 1 && <BookCompare />}
              <div className="categories">
                {['全部', ...categories].map((c, i) => (
                  <button key={c} className={category === c ? 'active' : ''} onClick={() => change(c)}>
                    {!i && <Flame size={16} fill="currentColor" strokeWidth={1} />}
                    {i ? c : '全部精选'}
                  </button>
                ))}
              </div>
              <div className="filters">
                <Choice label="平台" value={platform} options={shops} onChange={shop} />
                <Choice label="来源" value={source} options={['全部来源', ...sources]} onChange={from} />
                <button
                  className={showFilters || range.some(Boolean) || exclude ? 'more lit' : 'more'}
                  onClick={() => filters(!showFilters)}
                >
                  <SlidersHorizontal size={15} />
                  筛选
                </button>
                <Choice
                  label="排序"
                  value={sort}
                  options={['最新收录', '最近更新', '价格从低到高', '价格从高到低']}
                  onChange={order}
                />
              </div>
              {page === 0 && canReadLink && (
                <Button
                  className="mb-3"
                  size="small"
                  variant="outline"
                  disabled={importing || offline}
                  onClick={importByUrl}
                >
                  <ArrowUpRight size={15} />
                  {importing
                    ? '正在读取…'
                    : dewuInput
                      ? '查看得物商品'
                      : douyinInput
                        ? '查看抖音商品'
                        : wechatInput
                          ? '查看微信小店商品'
                          : xhsInput
                            ? '读取小红书商品'
                            : '读取优惠原文'}
                </Button>
              )}
              {dewuProduct && <DewuProductPreview product={dewuProduct} />}
              {douyinProduct && <DouyinProductPreview product={douyinProduct} />}
              {wechatProduct && <WechatPreview key={wechatProduct.checked} item={wechatProduct} />}
              {showFilters && (
                <div className="extra">
                  <label>
                    价格范围（元）
                    <div>
                      <input
                        type="number"
                        min="0"
                        placeholder="最低"
                        value={range[0]}
                        onChange={(e) => setRange([e.target.value, range[1]])}
                      />
                      <input
                        type="number"
                        min="0"
                        placeholder="最高"
                        value={range[1]}
                        onChange={(e) => setRange([range[0], e.target.value])}
                      />
                    </div>
                  </label>
                  {page !== 1 && (
                    <label>
                      屏蔽关键词
                      <input
                        placeholder="多个词用逗号隔开"
                        value={exclude}
                        onChange={(e) => {
                          hide(e.target.value)
                          localStorage.setItem('exclude', e.target.value)
                        }}
                      />
                    </label>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      reset()
                      hide('')
                      localStorage.removeItem('exclude')
                    }}
                  >
                    清空筛选
                  </Button>
                </div>
              )}
              {filtered.length ? (
                <div className={layout === 'grid' ? 'products' : 'products compact'}>
                  {results.map(({ key, offers }) => {
                    const d = offers[0]
                    return (
                      <Card
                        key={key}
                        item={d}
                        related={offers}
                        openOffer={open}
                        saved={watching.has(d.id)}
                        note={
                          page === 1
                            ? watching.get(d.id)?.note +
                              ' · ' +
                              (watching.get(d.id)?.target
                                ? '目标 ¥' + yuan(watching.get(d.id)!.target!)
                                : '未设目标价')
                            : undefined
                        }
                        show={() => open(d.id)}
                        toggle={() => {
                          if (watching.has(d.id)) {
                            open(d.id)
                            return
                          }
                          void update(
                            () => api('tracking', 'PUT', { id: d.id, target: null, product: null }),
                            '已加入我的关注',
                          )
                        }}
                      />
                    )
                  })}
                </div>
              ) : busy || (!feed && !offline) ? (
                <div className="products">
                  {Array.from({ length: 8 }, (_, i) => (
                    <div className="skeleton" key={i} />
                  ))}
                </div>
              ) : dewuProduct || douyinProduct || wechatProduct ? null : (
                <div className="empty panel">
                  <Inbox size={34} />
                  <h2>
                    {page === 1 && !watching.size
                      ? '还没有关注的商品'
                      : !list.length
                        ? '暂未采集到优惠'
                        : '没有匹配的优惠'}
                  </h2>
                  <p>
                    {page === 1 && !watching.size
                      ? '点击商品上的爱心，即可在此追踪报价。'
                      : !list.length
                        ? '检查网络连接或前往设置查看采集记录。'
                        : '试试更短的关键词或清除筛选条件。'}
                  </p>
                  <Button
                    onClick={() => {
                      if (!list.length) void refresh()
                      else navigate(0)
                    }}
                  >
                    {!list.length ? '重新采集' : '查看全部优惠'}
                  </Button>
                </div>
              )}
            </>
          )}
          {feed && page === 7 && <Settings feed={feed} update={update} />}
          {feed && page === 6 && <Accounts feed={feed} update={update} />}
          {feed && page === 5 && <Messages feed={feed} update={update} open={open} />}
          {page === 2 && feed && <Offers feed={feed} open={open} />}
          {page === 3 && feed && <Ledger feed={feed} update={update} />}
          {page === 4 && feed && <Alarms feed={feed} update={update} open={open} />}
        </div>
      </main>
      {item && (
        <Detail
          key={item.id}
          item={item}
          accounts={feed?.accounts || []}
          jdPromotionEnabled={feed?.channels?.jdUnion}
          pddPromotionEnabled={feed?.channels?.pdd}
          vipPromotionEnabled={feed?.channels?.vip}
          watch={watching.get(item.id)}
          close={() => open('')}
          update={update}
        />
      )}
      {message && (
        <button className="toast" role="status" onClick={() => toast('')}>
          {message.includes('成功') ? <Check size={16} /> : null}
          {message}
          <X size={14} />
        </button>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
