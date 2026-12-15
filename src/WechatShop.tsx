import { useState, type FormEvent } from 'react'
import { ExternalLink } from 'lucide-react'
import { api, stamp } from './api'
import { Button } from './components/ui/button'
import { yuan } from './model'
import { wechatProductId, type WechatShopPreview, type WechatShopQuote } from './wechat-shop'

const messages = {
  ready: '使用手机微信打开原链接或商品口令，查看规格、优惠和实际应付。',
  removed: '微信小店标记为商品已下架。',
  invalid: '微信小店标记为商品链接无效。',
  unavailable: '暂时无法核对链接状态。可打开官方页查看。',
}

export function WechatPreview({ item }: { item: WechatShopPreview }) {
  const [copied, setCopied] = useState<string>()
  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied('已复制' + label)
    } catch {
      setCopied('复制未成功，可在官方页复制商品链接。')
    }
  }

  return (
    <section aria-label="微信小店商品" className="panel mb-4 min-w-0">
      <h2 className="break-words">{item.status === 'ready' ? item.title : '微信小店商品'}</h2>
      {item.status === 'ready' && item.shop && <p>店铺 · {item.shop}</p>}
      <p>{messages[item.status]}</p>
      <div className="links">
        <a href={item.url} target="_blank" rel="noreferrer">
          打开微信小店官方页 <ExternalLink size={14} />
        </a>
        {item.status === 'ready' && (
          <Button
            size="small"
            variant="outline"
            onClick={() => copy(item.tag ?? item.url, item.tag ? '商品口令' : '商品链接')}
          >
            {item.tag ? '复制微信商品口令' : '复制微信商品链接'}
          </Button>
        )}
      </div>
      {copied && <p role="status">{copied}</p>}
      <p className="sub">读取于 {stamp(item.checked)}</p>
    </section>
  )
}

export function WechatQuoteLookup() {
  const [id, setId] = useState('')
  const [quote, setQuote] = useState<WechatShopQuote | null>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  async function query(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    setQuote(undefined)
    try {
      const { quote } = await api<{ quote: WechatShopQuote | null }>('wechat-shop/quote', 'POST', { id })
      setQuote(quote)
    } catch (err) {
      setError(err instanceof Error ? err.message : '暂时无法查询')
    } finally {
      setPending(false)
    }
  }

  return (
    <details className="panel col-span-full min-w-0">
      <summary className="cursor-pointer font-semibold">微信小店商家授权报价</summary>
      <p>使用本机已配置的商家授权，按商品编号查询该店已经上架的规格售价。</p>
      <form onSubmit={query}>
        <label>
          微信小店商品编号
          <input
            value={id}
            inputMode="numeric"
            maxLength={24}
            disabled={pending}
            onChange={(event) => {
              setId(event.target.value)
              setQuote(undefined)
              setError('')
            }}
          />
        </label>
        <Button size="small" type="submit" disabled={pending || !wechatProductId.test(id.trim())}>
          {pending ? '正在查询…' : '查询规格售价'}
        </Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {quote === null && <p role="status">未找到授权店铺中匹配且已上架的商品。</p>}
      {quote && (
        <>
          <h3 className="break-words">{quote.title}</h3>
          <p className="sub">{stamp(quote.checked)} 查询 · 买家优惠、运费和应付请在微信结算页核对。</p>
          {quote.skus.length > 0 ? (
            <ul className="max-h-72 overflow-y-auto">
              {quote.skus.map((sku) => (
                <li key={sku.id} className="break-words py-1">
                  {sku.specs || '规格 ' + sku.id} · 售价 ¥{yuan(sku.price)}
                  {sku.inStock === false ? ' · 商家反馈无库存' : ''}
                </li>
              ))}
            </ul>
          ) : (
            <p>当前响应缺少可核对的规格售价。</p>
          )}
        </>
      )}
    </details>
  )
}
