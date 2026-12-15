import { createHash, createHmac } from 'node:crypto'
import { z } from 'zod'
import {
  deliveryAccepted as accepted,
  receiptUnclear as fail,
  postNotice,
  httpNoticeReceipt,
  readNoticeReceipt,
  webhookTarget,
  type DeliveryTarget,
  type DeliveryReceipt,
} from './webhook.ts'
import { emailTarget } from './notice-email.ts'

const digest = (values: string[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
const https = (input: string) => {
  try {
    const url = new URL(input)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url : null
  } catch {
    return null
  }
}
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

function feishuTarget(input: string, secret: string): DeliveryTarget | null {
  const url = https(input)
  if (
    !url ||
    url.origin !== 'https://open.feishu.cn' ||
    url.search ||
    !/^\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9_-]{8,128}$/.test(url.pathname) ||
    secret.length > 256 ||
    /[\r\n\0]/.test(secret)
  )
    return null
  return {
    id: digest(['feishu', url.href]),
    url: url.href,
    encode: (message) => {
      const timestamp = String(Math.floor(Date.now() / 1000))
      return {
        ...(secret
          ? { timestamp, sign: createHmac('sha256', timestamp + '\n' + secret).digest('base64') }
          : {}),
        msg_type: 'text',
        content: { text: message.text },
      }
    },
    receipt: (value) => {
      const code = value?.code
      if (code === 0) return accepted
      if (typeof code !== 'number' || !Number.isSafeInteger(code)) return fail
      return errorCode(code, code === 11232, code === 11232 ? 60_000 : undefined)
    },
  }
}

const dingToken = z.object({
  accessToken: z
    .string()
    .min(1)
    .max(2048)
    .regex(/^[\x21-\x7e]+$/),
  expireIn: z.number().int().positive().max(86400),
})
const dingError = (detail: string, retryable = false): DeliveryReceipt => ({
  success: false,
  retryable,
  detail,
})
function dingTalkTarget(env: NodeJS.ProcessEnv) {
  const {
    YANGMAO_DINGTALK_APP_KEY: appKey,
    YANGMAO_DINGTALK_APP_SECRET: appSecret,
    YANGMAO_DINGTALK_ROBOT_CODE: robotCode,
    YANGMAO_DINGTALK_GROUP_ID: groupId,
    YANGMAO_DINGTALK_COOL_APP_CODE: coolAppCode,
  } = env
  const present = [appKey, appSecret, robotCode, groupId, coolAppCode].some(Boolean)
  let target: DeliveryTarget | null = null
  const key = /^[\w-]{6,128}$/
  if (
    !appKey ||
    !key.test(appKey) ||
    !appSecret ||
    !/^[\x21-\x7e]{8,256}$/.test(appSecret) ||
    !robotCode ||
    !key.test(robotCode) ||
    !groupId ||
    !/^cid[a-zA-Z0-9+/_=-]{3,250}$/.test(groupId) ||
    (coolAppCode && !key.test(coolAppCode))
  )
    return { present, target }
  let token: { value: string; expires: number } | undefined
  const origin = 'https://api.dingtalk.com/v1.0'
  target = {
    id: digest(['dingtalk', appKey, robotCode, groupId, coolAppCode ?? '']),
    spacing: 3200,
    async transmit(message, request) {
      if (!token || token.expires <= Date.now()) {
        const response = await postNotice(
          request,
          origin + '/oauth2/accessToken',
          JSON.stringify({ appKey, appSecret }),
        )
        const value = dingToken.safeParse(await readNoticeReceipt(response))
        if (!response.ok)
          return { ...httpNoticeReceipt(response), detail: '钉钉应用授权 HTTP ' + response.status }
        if (!value.success) return dingError('钉钉应用授权应答无法确认')
        const lifetime = value.data.expireIn
        token = {
          value: value.data.accessToken,
          expires: Date.now() + (lifetime - Math.min(60, lifetime / 2)) * 1000,
        }
      }
      const response = await postNotice(
        request,
        origin + '/robot/groupMessages/send',
        JSON.stringify({
          robotCode,
          openConversationId: groupId,
          msgKey: 'sampleText',
          msgParam: JSON.stringify({ content: message.text }),
          ...(coolAppCode ? { coolAppCode } : {}),
        }),
        { 'x-acs-dingtalk-access-token': token.value },
      )
      const value = await readNoticeReceipt(response)
      const code = value?.code
      if (
        response.status === 401 ||
        code === 'token.notExisted' ||
        code === 'invalidParameter.token.invalid'
      ) {
        token = undefined
        return dingError('钉钉访问令牌失效', true)
      }
      if (
        typeof code === 'string' &&
        ['send.byToken.tooFast', 'send.too.fast', 'too.many.group'].includes(code)
      )
        return { ...dingError('钉钉发送限流', true), retryMs: 60_000 }
      if (!response.ok) return httpNoticeReceipt(response)
      return !code && typeof value?.processQueryKey === 'string' && value.processQueryKey.length > 0
        ? accepted
        : fail
    },
  }
  return { present, target }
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
  const feishu = env.YANGMAO_FEISHU_WEBHOOK_URL ?? ''
  const feishuSecret = env.YANGMAO_FEISHU_SECRET ?? ''
  const ding = dingTalkTarget(env)
  const email = emailTarget(env)
  return {
    webhook: configured(!!webhook, webhookTarget(webhook, env.YANGMAO_WEBHOOK_SECRET)),
    wecom: configured(!!wecom, wecomTarget(wecom)),
    bark: configured(!!bark || !!env.YANGMAO_BARK_SERVER, barkTarget(bark, barkServer)),
    telegram: configured(!!(token || chat), telegramTarget(token, chat)),
    feishu: configured(!!(feishu || feishuSecret), feishuTarget(feishu, feishuSecret)),
    dingtalk: configured(ding.present, ding.target),
    email: configured(email.present, email.target),
  }
}
