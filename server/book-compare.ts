import { load, type CheerioAPI } from 'cheerio'
import { isbn13, type BookListing, type BookQuote, type BookResult } from '../src/book-compare.ts'

export function bookListing(value: string): BookListing | null {
  if (!/^https:\/\//i.test(value.trim())) return null
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const { hostname, pathname } = url
  const canonical = 'https://' + hostname + pathname
  if (hostname === 'product.dangdang.com' && /^\/\d{6,12}\.html$/.test(pathname))
    return { store: 'dangdang', url: canonical }
  if (hostname === 'book.kongfz.com' && /^\/\d{1,12}\/\d{1,16}\/?$/.test(pathname))
    return { store: 'kongfz', url: canonical.replace(/\/?$/, '/') }
  if (hostname === 'item.xhsd.com' && /^\/items\/\d{8,18}$/.test(pathname))
    return { store: 'xhsd', url: canonical }
  return null
}

const clean = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 240)
const normalizeBinding = (value: string) =>
  /^(平装|胶装|简装|精装|线装|软精装|裸脊精装)$/.test(value) ? value : ''
const editionMarker =
  /印签|亲签|签名|手签|签章|钤印|盖章|特装|函套|毛边|纪念版|典藏版|珍藏版|限量|限定|刷边|预售|套装|套书|全集|合售|全\s*[二三四五六七八九十\d]+\s*册|[2-9]\s*册|\+|赠品|赠送|附赠|无封面|残本|影印本|复印本/

type Details = {
  isbn: string
  publisher: string
  binding: string
  condition: string
  sale: string
  markers: string
}

function money(value: string) {
  const match = /^[¥￥]?\s*(\d{1,7})(?:\.(\d{1,2}))?$/.exec(clean(value))
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return cents > 0 ? cents : null
}

function dangdang($: CheerioAPI, listing: BookListing): Details | null {
  const productId = new URL(listing.url).pathname.slice(1, -5)
  if ($('#user-msg-productId').attr('value') !== productId) return null
  const field = (label: RegExp) =>
    clean(
      $('ul.key li')
        .toArray()
        .map((li) => $(li).text())
        .find((row) => label.test(row))
        ?.split(/[：:]/)[1],
    )
  const pack = field(/是否套装/)
  return {
    isbn: field(/ISBN/),
    publisher: clean($('span[dd_name="出版社"] a').first().text() || $('a#pub-name').first().text()),
    binding: field(/包\s*装/),
    condition: $('h1 .icon_name[src$="icon_ddzy.png"]').length ? '全新' : '',
    sale: $('#part_buy_button.btn_red').length ? $('#dd-price').text() : '',
    markers: pack === '否' ? '' : '套装待核对',
  }
}

function kongfz($: CheerioAPI, listing: BookListing): Details | null {
  if ($('link[rel=canonical]').attr('href') !== listing.url) return null
  const field = (label: string) =>
    clean(
      $('.keywords-define-title')
        .filter((_, el) => $(el).text().trim().startsWith(label))
        .first()
        .siblings('.keywords-define-txt')
        .text() ||
        $('ul.detail-list2 li')
          .filter((_, el) => $(el).text().trim().startsWith(label))
          .first()
          .children('.keywords-define-txt')
          .text(),
    )
  return {
    isbn: field('ISBN'),
    publisher: field('出版社') || clean($('.keywords-lock a[href*="/publisher/"]').first().text()),
    binding: field('装帧'),
    condition: clean($('.quality .quality-text-cot').first().text()),
    sale: $('a.add-cart').length
      ? ($('.now-price-text-cont[itemprop=price]').first().attr('price') ?? '')
      : '',
    markers: clean($('h1').next('h2,.sub-title,.subtitle').text()),
  }
}

function xhsd($: CheerioAPI): Details | null {
  if (!$('#js-item-name').length) return null
  const field = (label: string) =>
    clean(
      $('.main-parameter')
        .filter((_, el) => $(el).text().trim() === label)
        .first()
        .siblings('.parameter-espercial')
        .text(),
    )
  return {
    isbn: field('商品编码（ISBN）'),
    publisher: field('出版社'),
    binding: field('包装'),
    condition: field('媒质') === '图书' ? '全新' : '',
    sale: $('#js-item-price.sale-price').text(),
    markers: field('是否套装') === '单册' ? '' : '套装待核对',
  }
}

export function parseBookQuote(listing: BookListing, html: string, checked: number): BookQuote | null {
  const $ = load(html)
  const title = clean($('h1').first().text())
  const fields = { dangdang, kongfz, xhsd }[listing.store]($, listing)
  if (!title || !fields || (!fields.isbn && !fields.binding)) return null
  const binding = normalizeBinding(fields.binding)
  const titleBinding = title.match(/(裸脊精装|软精装|精装|线装|平装|胶装|简装)/)?.[1]
  return {
    title,
    isbn: isbn13(fields.isbn),
    publisher: fields.publisher,
    binding: titleBinding && titleBinding !== binding ? '' : binding,
    condition: fields.condition,
    price: money(fields.sale),
    special: editionMarker.test(title + ' ' + fields.markers),
    checked,
  }
}

async function readHtml(response: Response) {
  const type = response.headers.get('content-type') ?? ''
  const limit = 1_500_000
  const body = response.body
  if (!body) return null
  if (!/^text\/html(?:;|$)/i.test(type) || Number(response.headers.get('content-length')) > limit) {
    await body.cancel()
    return null
  }
  const reader = body.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel()
      return null
    }
    parts.push(value)
  }
  return new TextDecoder(/charset\s*=\s*["']?gb(?:k|2312|18030)/i.test(type) ? 'gb18030' : 'utf-8').decode(
    Buffer.concat(parts, size),
  )
}

export async function readBookQuote(
  listing: BookListing,
  request: typeof fetch = fetch,
): Promise<BookResult> {
  try {
    const response = await request(listing.url, {
      redirect: 'manual',
      credentials: 'omit',
      headers: { Accept: 'text/html' },
      signal: AbortSignal.timeout(9000),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return { ...listing, error: '商品页暂时无法读取，可以打开原商品查看。' }
    }
    const html = await readHtml(response)
    const quote = html && parseBookQuote(listing, html, Date.now())
    if (quote) return { ...listing, quote }
    if (html && /访问验证|滑动验证|安全验证/.test(html))
      return { ...listing, error: '平台要求访问验证，请在原商品页手动查看。' }
    return { ...listing, error: '未从页面核对到图书资料，可以打开原商品查看。' }
  } catch {
    return { ...listing, error: '读取商品页超时或连接失败，请稍后重试。' }
  }
}
