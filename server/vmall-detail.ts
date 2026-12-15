import { execFile } from 'node:child_process'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { promisify } from 'node:util'
import { load } from 'cheerio'
import { z } from 'zod'
import { cents, yuan } from '../src/model.ts'
import { browserPath, withoutServiceCredentials } from './windows.ts'
import { vmallPicture, vmallProductUrl } from './vmall.ts'
import { category, type Offer } from './sources.ts'

const run = promisify(execFile)
const skuOffer = /^h(\d{4,22})-(\d{4,22})$/
function vmallIds(id: string) {
  const match = skuOffer.exec(id)
  if (!match) throw Error('来源商品或规格编号不正确')
  return [match[1], match[2]] as const
}
const numberCode = z.union([z.string().regex(/^\d{4,22}$/), z.number().int().safe()]).transform(String)
const kind = (value: number) => z.union([z.literal(value), z.literal(String(value))])
const detail = z.object({
  query: z.object({ prdId: numberCode, sbomCode: numberCode }),
  props: z.object({
    pageProps: z.object({
      isSSR: z.literal(true),
      sbomCode: numberCode,
      mainData: z.object({
        current: z.object({
          disPrdId: numberCode,
          currentSbomCode: numberCode,
          name: z.string().trim().min(1).max(160),
          base: z.record(z.string(), z.unknown()),
        }),
      }),
    }),
  }),
})
const listedSku = z.object({
  disPrdId: numberCode,
  sbomCode: numberCode,
  name: z.string().trim().min(1).max(160),
  price: z.union([z.string(), z.number().finite()]).transform((value) => cents(String(value))),
  priceMode: kind(1),
  status: kind(2),
  buttonMode: kind(1),
  estPriceFlag: kind(0),
  commingSoonFlag: kind(0),
  subsidyActivity: z.literal(false),
  photoPath: z.string().optional(),
  photoName: z.string().optional(),
})

export function vmallDetail(html: string, offerId: string): Offer {
  const [product, sku] = vmallIds(offerId)
  const $ = load(html)
  if ($('#__NEXT_DATA__').length !== 1)
    throw Error(
      /当前商品已下架|商品不存在/.test($('body').text()) ? '来源商品已下架或不存在' : '来源详情解析失败',
    )
  let raw: unknown
  try {
    raw = JSON.parse($('#__NEXT_DATA__').text())
  } catch {
    throw Error('来源详情解析失败')
  }
  const parsed = detail.safeParse(raw)
  if (!parsed.success) {
    if (/当前商品已下架|商品不存在/.test($('body').text())) throw Error('来源商品已下架或不存在')
    throw Error('来源详情解析失败')
  }
  const {
    query,
    props: { pageProps },
  } = parsed.data
  const current = pageProps.mainData.current
  if (
    query.prdId !== product ||
    query.sbomCode !== sku ||
    pageProps.sbomCode !== sku ||
    current.disPrdId !== product ||
    current.currentSbomCode !== sku
  )
    throw Error('来源详情选中的商品或规格不一致')
  const parsedSku = listedSku.safeParse(current.base[sku])
  if (!parsedSku.success || !parsedSku.data.price) throw Error('来源详情没有可核对的同规格公开标价')
  const { disPrdId, sbomCode, price, name, photoPath, photoName } = parsedSku.data
  if (disPrdId !== product || sbomCode !== sku) throw Error('来源详情商品或规格编号不一致')
  return {
    id: offerId,
    title: current.name,
    category: category(current.name),
    source: '华为商城',
    platform: '华为商城',
    url: vmallProductUrl(product, sku),
    price,
    offer: ('商城标价 ¥' + yuan(price) + ' · 规格 ' + name).slice(0, 200),
    buy: null,
    image: vmallPicture(photoPath, photoName),
  }
}

async function browserDetail(url: string) {
  const browser = browserPath()
  if (!browser) throw Error('来源详情回查需要本机 Chrome 或 Edge')
  const tempRoot = await realpath(tmpdir())
  const profile = await mkdtemp(join(tempRoot, 'yangmao-vmall-'))
  try {
    const { stdout } = await run(
      browser,
      [
        '--headless=new',
        '--dump-dom',
        '--disable-background-networking',
        '--disable-sync',
        '--disable-extensions',
        '--no-first-run',
        '--no-default-browser-check',
        '--user-data-dir=' + profile,
        url,
      ],
      {
        windowsHide: true,
        env: withoutServiceCredentials(),
        maxBuffer: 5_000_000,
        timeout: 16_000,
        encoding: 'utf8',
      },
    )
    return stdout
  } catch {
    throw Error('来源详情暂时无法打开')
  } finally {
    const resolved = await realpath(profile).catch(() => '')
    if (resolved && /^yangmao-vmall-[a-zA-Z0-9]+$/.test(relative(tempRoot, resolved)))
      await rm(resolved, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 }).catch(() => {})
  }
}

export async function readVmallDetail(offerId: string, visit = browserDetail) {
  const [product, sku] = vmallIds(offerId)
  const url = new URL(vmallProductUrl(product, sku))
  url.hostname = 'item.vmall.com'
  return vmallDetail(await visit(url.href), offerId)
}
