import { ExternalLink } from 'lucide-react'
import { stamp } from './api'
import type { DouyinPreview } from './douyin-link'
import { yuan } from './model'

const statusText = {
  unconfigured: '配置精选联盟应用和达人或抖客授权后，可以查商品参考价。',
  unavailable: '精选联盟查询失败，请检查本机应用权限或在抖音 App 核对。',
  'no-match': '精选联盟当前没有返回匹配的商品。',
  quoted: '直播价时段、优惠资格和实际应付请在抖音 App 核对。',
}

export function DouyinProductPreview({ product }: { product: DouyinPreview }) {
  const { quote } = product
  return (
    <section aria-label="抖音商城商品" className="panel mb-4">
      <h2>{quote?.title ?? '抖音商城商品'}</h2>
      <p>商品编号 {product.id}</p>
      {quote?.price != null && <p>联盟商品价 ¥{yuan(quote.price)}</p>}
      {quote?.coupon != null && <p>联盟券后参考价 ¥{yuan(quote.coupon)}</p>}
      {quote?.available === false && <p>联盟暂未显示有库存</p>}
      <p>{statusText[product.status]}</p>
      <a
        href={product.url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 underline"
      >
        抖音官方商品入口 <ExternalLink size={14} />
      </a>
      <p className="sub">读取于 {stamp(product.checked)}</p>
    </section>
  )
}
