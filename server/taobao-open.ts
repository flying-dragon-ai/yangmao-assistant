import { createHmac } from 'node:crypto'
import { z } from 'zod'

const gateway = 'https://eco.taobao.com/router/rest'
const formatTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium',
})
type Credentials = { key: string; secret: string }
type TaobaoMarket = '淘宝' | '天猫'

export function taobaoClickForm(credentials: Credentials, href: string, now = new Date()) {
  const params = {
    app_key: credentials.key,
    format: 'json',
    method: 'taobao.tbk.item.click.extract',
    timestamp: formatTime.format(now),
    sign_method: 'hmac',
    v: '2.0',
    click_url: href,
  }
  const canonical = Object.keys(params).sort() as Array<keyof typeof params>
  const digest = createHmac('md5', credentials.secret)
  for (const key of canonical) digest.update(key + params[key])
  return new URLSearchParams({ ...params, sign: digest.digest('hex').toUpperCase() })
}

const responseSchema = z.object({
  tbk_item_click_extract_response: z
    .object({
      item_id: z.union([z.string().regex(/^\d{4,22}$/), z.number().int().safe()]).optional(),
    })
    .optional(),
})
export function parseTaobaoClick(raw: unknown, platform: TaobaoMarket) {
  const id = responseSchema.parse(raw).tbk_item_click_extract_response?.item_id
  // An open_iid is not a public product ID.
  if (!id || !/^\d{4,22}$/.test(String(id))) return null
  const root = platform === '天猫' ? 'https://detail.tmall.com' : 'https://item.taobao.com'
  return root + '/item.htm?id=' + String(id)
}

export function taobaoLocator(credentials: Credentials, request = fetch) {
  return async (href: string, platform: TaobaoMarket) => {
    const url = new URL(href)
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 's.click.taobao.com' ||
      url.port ||
      url.username ||
      url.password
    )
      return null
    const response = await request(gateway, {
      method: 'POST',
      body: taobaoClickForm(credentials, href),
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw Error('淘宝开放平台暂时不可用')
    return parseTaobaoClick(await response.json(), platform)
  }
}
