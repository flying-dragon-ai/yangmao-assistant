import { ExternalLink } from 'lucide-react'
import { stamp } from './api'
import type { DewuPreview } from './dewu-link'
import { yuan } from './model'

export function DewuProductPreview({ product }: { product: DewuPreview }) {
  return (
    <section aria-label="得物商品资料" className="panel mb-4 flex flex-wrap items-start gap-4">
      {product.image && (
        <img
          src={product.image}
          className="h-24 w-24 rounded-lg object-contain"
          referrerPolicy="no-referrer"
          alt=""
        />
      )}
      <div className="min-w-0 flex-1">
        <h2>{product.title}</h2>
        <p>
          商品 {product.id}
          {product.sku && ' · 分享规格 ' + product.sku}
          {product.model && ' · 货号 ' + product.model}
        </p>
        {product.retail !== null && <p>发售价 ¥{yuan(product.retail)}</p>}
        <p>尺码售价和费用请在得物 App 核对。网页可能跳转到得物首页。</p>
        <a
          href={product.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 underline"
        >
          得物官方商品入口 <ExternalLink size={14} />
        </a>
        <p className="sub">读取于 {stamp(product.checked)}</p>
      </div>
    </section>
  )
}
