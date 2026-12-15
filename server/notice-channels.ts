import { createHash } from 'node:crypto'
import { webhookTarget, type DeliveryTarget, type DeliveryReceipt } from './webhook.ts'

const digest = (values: string[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
const https = (input: string) => {
  try {
    const url = new URL(input)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null
  } catch {
    return null
  }
}
const fail = { success: false, retryable: false, detail: '应答无法确认' }
const accepted = { success: true, retryable: false, detail: '平台接口已受理' }
function errorCode(code: number, retryable: boolean, retryMs?: number): DeliveryReceipt {
  return { success: false, retryable, detail: '平台代码 ' + code, retryMs }
}

function wecomTarget(input: string): DeliveryTarget | null {
  const url = https(input)
  const key = url?.searchParams.get('key')
  if (
    !url ||
    url.origin !== 'https://qyapi.weixin.qq.com' ||
    url.pathname !== '/cgi-bin/webhook/send' ||
    url.searchParams.size !== 1 ||
    !key ||
    !/^[a-zA-Z0-9_-]{8,128}$/.test(key)
  )
    return null
  return {
    id: digest(['wecom', key]),
    url: url.href,
    spacing: 3200,
    encode: (message) => ({ msgtype: 'text', text: { content: message.text } }),
    receipt: (value) => {
      const code = value?.errcode
      if (code === 0) return accepted
      if (typeof code !== 'number' || !Number.isSafeInteger(code)) return fail
      return errorCode(code, code === -1 || code === 45009, code === 45009 ? 60_000 : undefined)
    },
  }
}

function barkTarget(key: string, server: string): DeliveryTarget | null {
  const base = https(server)
  if (!base || base.search || !/^[a-zA-Z0-9_-]{4,128}$/.test(key)) return null
  const url = base.href.replace(/\/$/, '') + '/push'
  return {
    id: digest(['bark', url, key]),
    url,
    encode: (message) => ({
      title: message.title,
      body: message.time + '\n' + message.id,
      device_key: key,
      group: '羊毛助手',
    }),
    receipt: (value) => {
      const code = value?.code
      if (code === 200) return accepted
      if (typeof code !== 'number' || !Number.isSafeInteger(code)) return fail
      return errorCode(code, code === 429 || code >= 500)
    },
  }
}

function telegramTarget(token: string, chat: string): DeliveryTarget | null {
  if (
    !/^\d{4,16}:[a-zA-Z0-9_-]{20,100}$/.test(token) ||
    !/^(?:-?[1-9]\d{0,18}|@[a-zA-Z0-9_]{5,32})$/.test(chat)
  )
    return null
  return {
    id: digest(['telegram', token, chat]),
    url: 'https://api.telegram.org/bot' + token + '/sendMessage',
    spacing: 3200,
    encode: (message) => ({ chat_id: chat, text: message.text }),
    receipt: (value) => {
      if (
        value?.ok === true &&
        typeof (value.result as { message_id?: unknown } | undefined)?.message_id === 'number'
      )
        return accepted
      const code = value?.error_code
      if (value?.ok !== false || typeof code !== 'number' || !Number.isSafeInteger(code)) return fail
      const delay = (value.parameters as { retry_after?: unknown } | undefined)?.retry_after
      const retryMs =
        typeof delay === 'number' && Number.isSafeInteger(delay) && delay > 0
          ? Math.min(delay, 86400) * 1000
          : undefined
      return errorCode(code, code === 429 || code >= 500, retryMs)
    },
  }
}

function configured(present: boolean, target: DeliveryTarget | null) {
  return {
    state: target ? ('ready' as const) : present ? ('invalid' as const) : ('disabled' as const),
    target,
  }
}
export function noticeChannels(env: NodeJS.ProcessEnv) {
  const webhook = env.YANGMAO_WEBHOOK_URL ?? ''
  const wecom = env.YANGMAO_WECOM_WEBHOOK_URL ?? ''
  const bark = env.YANGMAO_BARK_KEY ?? ''
  const barkServer = env.YANGMAO_BARK_SERVER ?? 'https://api.day.app'
  const token = env.YANGMAO_TELEGRAM_BOT_TOKEN ?? ''
  const chat = env.YANGMAO_TELEGRAM_CHAT_ID ?? ''
  return {
    webhook: configured(!!webhook, webhookTarget(webhook, env.YANGMAO_WEBHOOK_SECRET)),
    wecom: configured(!!wecom, wecomTarget(wecom)),
    bark: configured(!!bark || !!env.YANGMAO_BARK_SERVER, barkTarget(bark, barkServer)),
    telegram: configured(!!(token || chat), telegramTarget(token, chat)),
  }
}
