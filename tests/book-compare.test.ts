import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../server/api'
import { bookListing, parseBookQuote, readBookQuote } from '../server/book-compare'
import { compareBookQuotes, isbn13, type BookQuote } from '../src/book-compare'

const dangdang = bookListing('https://product.dangdang.com/30129856.html')!
const kongfz = bookListing('https://book.kongfz.com/569401/10747563744/')!
const xhsd = bookListing('https://item.xhsd.com/items/1010000103261680')!
const isbn = '9787580813589'
const publisher = '江苏凤凰文艺出版社'
const detail = (title: string, checkout = true) => `
<h1><img class="icon_name" src="images/icon_ddzy.png">${title}</h1>
<input id="user-msg-productId" value="30129856">
<span dd_name="出版社"><a>${publisher}</a></span>
<ul class="key"><li>包 装：平装</li><li>是否套装：否</li><li>国际标准书号ISBN：${isbn}</li></ul>
<div id="original-price">¥99.00</div><div id="dd-price">¥56.80</div>
${checkout ? '<a id="part_buy_button" class="btn_red">加入购物车</a>' : ''}
`
const kongPage = `
<link rel="canonical" href="${kongfz.url}">
<h1>世界癫狂，内心要稳</h1>
<p class="keywords-lock"><a href="https://www.kongfz.com/publisher/4845/">${publisher}</a></p>
<ul class="detail-list2">
  <li>ISBN: <span class="keywords-define-txt">${isbn}</span></li>
  <li>装帧: <span class="keywords-define-txt">平装</span></li>
</ul>
<p class="quality"><span class="quality-text-cot">全新</span></p>
<span itemprop="price" class="now-price-text-cont" price="31.00">31元（5折）</span>
<a class="add-cart">加入购物车</a>
`
const htmlResponse = (html: string) =>
  new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })

describe('Book comparisons', () => {
  it('normalizes only recognized storefronts and validates the ISBN checksum', () => {
    expect(bookListing(kongfz.url.slice(0, -1) + '?tracking=1')).toEqual(kongfz)
    expect(bookListing(dangdang.url + '#reviews')).toEqual(dangdang)
    expect(bookListing('https://product.dangdang.com.example.com/30129856.html')).toBeNull()
    expect(bookListing('https://product.dangdang.com@127.0.0.1/30129856.html')).toBeNull()
    expect(bookListing('https://product.dangdang.com:9000/30129856.html')).toBeNull()
    expect(bookListing('https://product.dangdang.com/preview?item=30129856')).toBeNull()
    expect(isbn13('978-7-5808-1358-9')).toBe(isbn)
    expect(isbn13('9787580813580')).toBeNull()
  })

  it('ranks only matching new stock, excluding special printing, damaged copies and incomplete facts', () => {
    const first = parseBookQuote(dangdang, detail('世界癫狂，内心要稳'), 1)!
    const second = parseBookQuote(kongfz, kongPage, 2)!
    expect(first).toMatchObject({ isbn, price: 5680, publisher, checked: 1 })
    expect(second).toMatchObject({ isbn, price: 3100, publisher, checked: 2 })
    expect(compareBookQuotes(first, second).match).toBe(true)
    const special = parseBookQuote(dangdang, detail('世界癫狂，内心要稳（当当印签版）'), 1)!
    expect(compareBookQuotes(special, second).match).toBe(false)
    for (const change of [
      { condition: '九品' },
      { publisher: '' },
      { isbn: '9787506365437' },
      { binding: '精装' },
      { binding: '' },
    ] satisfies Partial<BookQuote>[])
      expect(compareBookQuotes(first, { ...second, ...change }).match).toBe(false)
    expect(parseBookQuote(dangdang, detail('下架图书', false), 1)?.price).toBeNull()
    expect(parseBookQuote(kongfz, kongPage.replace('class="add-cart"', ''), 1)?.price).toBeNull()
    expect(parseBookQuote(kongfz, kongPage.replace('/569401/', '/222222/'), 1)).toBeNull()
    expect(parseBookQuote(dangdang, detail('书名（精装）'), 1)?.binding).toBe('')
  })

  it('reads the Xinhua sale price and explicit single-volume details', () => {
    const fields = {
      '商品编码（ISBN）': '9787506365437',
      出版社: '作家出版社',
      包装: '平装',
      媒质: '图书',
      是否套装: '单册',
    }
    const rows = Object.entries(fields)
      .map(
        ([name, value]) =>
          `<tr><td class="main-parameter">${name}</td><td class="parameter-espercial">${value}</td></tr>`,
      )
      .join('')
    const html = `<h1 id="js-item-name">活着/余华作品</h1><span id="js-item-price" class="sale-price">￥28.00</span><table>${rows}</table>`
    expect(parseBookQuote(xhsd, html, 1)).toMatchObject({
      isbn: fields['商品编码（ISBN）'],
      binding: '平装',
      condition: '全新',
      price: 2800,
      special: false,
    })
  })

  it('leaves redirects and oversized pages unread', async () => {
    const redirect = vi.fn<typeof fetch>().mockResolvedValue(Response.redirect('https://example.com/'))
    expect(await readBookQuote(dangdang, redirect)).toHaveProperty('error')
    expect(redirect).toHaveBeenCalledExactlyOnceWith(
      dangdang.url,
      expect.objectContaining({ redirect: 'manual', credentials: 'omit' }),
    )
    const oversized = vi.fn<typeof fetch>().mockResolvedValue(htmlResponse('a'.repeat(1_500_001)))
    expect(await readBookQuote(dangdang, oversized)).toHaveProperty('error')
    const challenge = vi.fn<typeof fetch>().mockResolvedValue(htmlResponse('<title>滑动验证页面</title>'))
    expect(await readBookQuote(dangdang, challenge)).toHaveProperty(
      'error',
      expect.stringContaining('访问验证'),
    )
  })

  let app: ReturnType<typeof createApp>['app'] | undefined
  afterEach(async () => app?.close())

  it('uses the local request guard and preserves the other valid quote when one listing fails', async () => {
    const request = vi.fn<typeof fetch>(async (input) =>
      input === dangdang.url
        ? htmlResponse(detail('世界癫狂，内心要稳'))
        : new Response(null, { status: 403 }),
    )
    app = createApp(':memory:', { bookRequest: request }).app
    const route = {
      method: 'POST' as const,
      url: '/api/compare/books',
      payload: { links: [dangdang.url, kongfz.url] },
    }
    expect((await app.inject(route)).statusCode).toBe(403)
    const headers = { 'X-Yangmao': 'local' }
    expect(
      (await app.inject({ ...route, headers, payload: { links: [dangdang.url, dangdang.url] } })).statusCode,
    ).toBe(400)
    expect(request).not.toHaveBeenCalled()
    const response = await app.inject({ ...route, headers })
    expect(response.statusCode).toBe(200)
    expect(response.json()).toEqual([
      expect.objectContaining({ ...dangdang, quote: expect.objectContaining({ price: 5680 }) }),
      expect.objectContaining({ ...kongfz, error: expect.any(String) }),
    ])
  })
})
