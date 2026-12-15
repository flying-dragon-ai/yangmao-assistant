import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

const gateway = 'https://eco.taobao.com/router/rest'
const formatTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  dateStyle: 'short',
  timeStyle: 'medium',
})
type Credentials = { key: string; secret: string }
type TaobaoMarket = '淘宝' | '天猫'
const sessionSchema = z.object({
  session: z.string().trim().min(1).max(4096),
  expected: z.string().trim().min(1).max(300),
})
export function taobaoSessions(input?: string): Record<string, z.infer<typeof sessionSchema>> {
  if (!input) return {}
  try {
    return z.record(z.uuid(), sessionSchema).parse(JSON.parse(input))
  } catch {
    return {}
  }
}

function taobaoForm(
  credentials: Credentials,
  method: 'taobao.tbk.item.click.extract' | 'taobao.openuid.get',
  params: Record<string, string>,
  now: Date,
) {
  const fields = {
    app_key: credentials.key,
    format: 'json',
    method,
    timestamp: formatTime.format(now),
    sign_method: 'hmac',
    v: '2.0',
    ...params,
  }
  const canonical = Object.keys(fields).sort() as Array<keyof typeof fields>
  const digest = createHmac('md5', credentials.secret)
  for (const key of canonical) digest.update(key + fields[key])
  return new URLSearchParams({ ...fields, sign: digest.digest('hex').toUpperCase() })
}
export function taobaoClickForm(credentials: Credentials, href: string, now = new Date()) {
  return taobaoForm(credentials, 'taobao.tbk.item.click.extract', { click_url: href }, now)
}
async function requestTaobao(request: typeof fetch, form: URLSearchParams) {
  const response = await request(gateway, {
    method: 'POST',
    body: form,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw Error('淘宝开放平台暂时不可用')
  return response.json() as Promise<unknown>
}
export function taobaoIdentity(credentials: Credentials, request = fetch) {
  const schema = z.object({ openuid_get_response: z.object({ open_uid: z.string().trim().min(1).max(300) }) })
  const fingerprint = (value: string) => createHash('sha256').update(value.trim()).digest()
  return async ({ session, expected }: { session: string; expected: string }) => {
    const result = await requestTaobao(
      request,
      taobaoForm(credentials, 'taobao.openuid.get', { session }, new Date()),
    )
    const parsed = schema.safeParse(result)
    if (!parsed.success) return 'unavailable' as const
    return timingSafeEqual(fingerprint(parsed.data.openuid_get_response.open_uid), fingerprint(expected))
      ? ('verified' as const)
      : ('mismatch' as const)
  }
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
    return parseTaobaoClick(await requestTaobao(request, taobaoClickForm(credentials, href)), platform)
  }
}
