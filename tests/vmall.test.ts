import { expect, it } from 'vitest'
import { articleId, reviews } from '../server/article.ts'
import { createApp } from '../server/api.ts'
import { openStore } from '../server/store.ts'
import { synchronizer } from '../server/sync.ts'
import { parseVmallCatalogue, pullVmall } from '../server/vmall.ts'
import { readVmallDetail, vmallDetail } from '../server/vmall-detail.ts'
import { sameProduct } from '../src/check.ts'
import type { Offer } from '../server/sources.ts'

const row = {
  dataType: 'selectionSet',
  productPageType: 0,
  prdId: 10086876262582,
  skuCode: '3102010033901',
  prdName: '移动电源',
  sbomName: '移动电源 白色',
  displayPrice: 249,
  salePrice: 249,
  originPrice: 299,
  priceMode: '1',
  photoPath: '/FssCdnProxy/vmall_product_uom/pmsSalesFile/',
  photoName: 'battery.png',
}
const response = (...rows: unknown[]) => ({
  code: '0',
  pageInfos: [
    {
      pageId: 301,
      cards: [
        { cardType: 'prod', dataSourceList: [{ dataSourceType: 'prod', product: { dataInfos: rows } }] },
      ],
    },
  ],
})
const testOffer = (): Offer => ({
  ...parseVmallCatalogue(response(row))[0],
  source: '华为商城',
  platform: '华为商城',
  category: '数码家电',
  buy: null,
})
const product = '10086876262582'
const sku = '3102010033902'
const detailId = 'h' + product + '-' + sku
const detailBase = {
  disPrdId: Number(product),
  sbomCode: sku,
  name: '移动电源 黄色',
  price: 249,
  priceMode: '1',
  status: '2',
  buttonMode: '1',
  estPriceFlag: '0',
  commingSoonFlag: '0',
  subsidyActivity: false,
}
const detailHtml = (selected = sku, base: unknown = detailBase) =>
  '<script type="application/json" id="__NEXT_DATA__">' +
  JSON.stringify({
    query: { prdId: product, sbomCode: sku },
    props: {
      pageProps: {
        isSSR: true,
        sbomCode: selected,
        mainData: {
          current: {
            disPrdId: product,
            currentSbomCode: selected,
            name: '移动电源',
            base: { [sku]: base, [row.skuCode]: { ...detailBase, sbomCode: row.skuCode, price: 99 } },
          },
        },
      },
    },
  }) +
  '</script>'

it('详情只读取页面实际选中的标准标价规格，拒绝另一规格、资格价格和下架页', async () => {
  const item = await readVmallDetail(detailId, async (url) => {
    expect(url).toBe(
      'https://item.vmall.com/product/comdetail/index.html?prdId=' + product + '&sbomCode=' + sku,
    )
    return detailHtml()
  })
  expect(item).toMatchObject({ id: detailId, price: 24900, offer: '商城标价 ¥249 · 规格 移动电源 黄色' })
  expect(() => vmallDetail(detailHtml(row.skuCode), detailId)).toThrow('规格不一致')
  expect(() => vmallDetail(detailHtml(sku, { ...detailBase, sbomCode: row.skuCode }), detailId)).toThrow(
    '编号不一致',
  )
  expect(() => vmallDetail(detailHtml(sku, { ...detailBase, estPriceFlag: '1' }), detailId)).toThrow(
    '没有可核对',
  )
  expect(() => vmallDetail('<body>当前商品已下架</body>', detailId)).toThrow('来源商品已下架')
})

it('首页未返回同规格时仍定向回查，预估价记录保留原有历史', async () => {
  const store = openStore(':memory:')
  const read = reviews(store, async (previous) => ({
    ...previous,
    ...vmallDetail(detailHtml(sku, { ...detailBase, price: 229 }), detailId),
  }))
  try {
    const item = vmallDetail(detailHtml(), detailId)
    const estimated = { ...testOffer(), offer: '商城预估到手价 ¥219', price: 21900 }
    const before = Date.now() - 120000
    store.record('华为商城', [item, estimated], before)
    store.save(item.id, null, item.url)
    store.save(estimated.id, null, estimated.url)
    expect(store.missing(Date.now())).toEqual([{ id: detailId }])
    await read.missing(Date.now())
    expect(store.history(item.id).map((point) => point.price)).toEqual([24900, 22900])
    expect(store.state().tracking.find(({ id }) => id === detailId)?.note).toBe('已回查同规格商城标价')
    expect(store.history(estimated.id)).toHaveLength(1)
  } finally {
    await read.stop()
    store.close()
  }
})

it('只收录真实商品规格，区分预估、起价和标价，拒绝冲突行', () => {
  const blue = {
    ...row,
    skuCode: '3102010033902',
    sbomName: '移动电源 蓝色',
    displayPrice: 239,
    salePrice: 269,
    estPrice: 239,
  }
  const black = {
    ...row,
    skuCode: '3102010033903',
    sbomName: '移动电源 黑色',
    displayPrice: 219,
    salePrice: 219,
    priceEndWithQi: '1',
  }
  const items = parseVmallCatalogue(
    response(
      row,
      row,
      blue,
      black,
      { ...row, productPageType: 1 },
      { ...row, skuCode: undefined },
      { ...row, skuCode: '3102010033904', displayPrice: -1 },
    ),
  )
  expect(items.map((i) => i.price)).toEqual([24900, 23900, 21900])
  expect(items.map((i) => i.id)).toEqual([
    'h10086876262582-3102010033901',
    'h10086876262582-3102010033902',
    'h10086876262582-3102010033903',
  ])
  expect(items[0].offer).toContain('商城标价 ¥249')
  expect(items[1].offer).toContain('商城预估到手价 ¥239')
  expect(items[2].offer).toContain('商城起价 ¥219')
  expect(
    parseVmallCatalogue(response(row, { ...row, displayPrice: 239, salePrice: 239 }, blue)),
  ).toHaveLength(1)
  expect(
    parseVmallCatalogue(response({ ...row, photoPath: '/FssCdnProxy/../../random/' }))[0].image,
  ).toBeNull()
})

it('只请求官网公开目录，直接链接要求规格编号，规格变化不可用同一记录', async () => {
  const list = await pullVmall(async (url, request) => {
    const u = new URL(String(url))
    expect(u.origin).toBe('https://openapi.vmall.com')
    expect(u.searchParams.get('pageId')).toBe('301')
    expect(request?.credentials).toBe('omit')
    expect(request?.redirect).toBe('error')
    return Response.json(response(row))
  })
  const url = list[0].url
  expect(articleId(url)).toBe(list[0].id)
  expect(articleId(url + '&sbomCode=101010')).toBeNull()
  expect(articleId(url.split('&')[0])).toBeNull()
  expect(articleId(url.replace('www.vmall.com', 'vmall.com.example.org'))).toBeNull()
  expect(sameProduct(url, url.replace('www.vmall.com', 'item.vmall.com'))).toBe(true)
  expect(sameProduct(url, url.replace(row.skuCode, '3102010033902'))).toBe(false)
})

it('商城报价与关注绑定不能替换成同商品的其他规格，云端也会核对商品编号', async () => {
  const item = testOffer()
  const { app, store } = createApp(':memory:', { dev: true })
  const mirror = openStore(':memory:')
  try {
    const time = Date.now()
    store.record(item.source, [item], time)
    const track = (product: string | null) =>
      app.inject({
        method: 'PUT',
        url: '/api/tracking',
        headers: { 'x-yangmao': 'local' },
        payload: { id: item.id, target: null, product },
      })
    expect((await track(item.url.replace(row.skuCode, '3102010033902'))).statusCode).toBe(400)
    expect((await track(null)).statusCode).toBe(200)
    expect(store.state().tracking[0].product).toBe(item.url)
    const cloud = (value: Offer) =>
      synchronizer(mirror, async () =>
        Response.json({
          first: 1,
          last: 1,
          events: [{ seq: 1, created: time, source: item.source, items: [value] }],
        }),
      )
    const wrong = { ...item, url: item.url.replace(row.skuCode, '3102010033902') }
    await expect(cloud(wrong)()).rejects.toThrow('拒绝无效采集批次')
    expect(mirror.sync().cursor).toBe(0)
    expect((await cloud(item)()).count).toBe(1)
    expect(mirror.get(item.id).price).toBe(24900)
  } finally {
    mirror.close()
    await app.close()
  }
}, 20000)
