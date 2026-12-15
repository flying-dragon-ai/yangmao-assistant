import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import nodemailer from 'nodemailer'
import { deliveryAccepted, receiptUnclear, type DeliveryTarget } from './webhook.ts'

const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i
function mailbox(value?: string) {
  if (!value || value.length > 254) return false
  const [local, host, extra] = value.split('@')
  return (
    !extra &&
    !!host &&
    /^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*$/i.test(local) &&
    local.length <= 64 &&
    domain.test(host)
  )
}
export function emailTarget(env: NodeJS.ProcessEnv) {
  const {
    YANGMAO_SMTP_HOST: host,
    YANGMAO_SMTP_PORT: port,
    YANGMAO_SMTP_TLS: mode,
    YANGMAO_SMTP_USER: user,
    YANGMAO_SMTP_PASSWORD: pass,
    YANGMAO_SMTP_FROM: from,
    YANGMAO_SMTP_TO: to,
  } = env
  const present = [host, port, mode, user, pass, from, to].some(Boolean)
  let target: DeliveryTarget | null = null
  const number = Number(port ?? (mode === 'starttls' ? 587 : 465))
  const secure = mode ? mode === 'implicit' : number === 465
  if (
    !host ||
    host.length > 253 ||
    (!domain.test(host) && !isIP(host) && host !== 'localhost') ||
    !from ||
    !to ||
    !mailbox(from) ||
    !mailbox(to) ||
    !Number.isInteger(number) ||
    number < 1 ||
    number > 65535 ||
    (port !== undefined && !/^\d{1,5}$/.test(port)) ||
    (mode !== undefined && mode !== 'implicit' && mode !== 'starttls') ||
    !!user !== !!pass ||
    (user && (user.length > 256 || /[\r\n\0]/.test(user))) ||
    (pass && (pass.length > 2048 || /[\r\n\0]/.test(pass)))
  )
    return { present, target }

  const transport = nodemailer.createTransport({
    host,
    port: number,
    secure,
    requireTLS: !secure,
    tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth: user && pass ? { user, pass } : undefined,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 8000,
    dnsTimeout: 5000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
  const id = createHash('sha256')
    .update(JSON.stringify(['email', host, number, secure, user, from, to]))
    .digest('hex')
  target = {
    id,
    async transmit(message) {
      try {
        const receipt = await transport.sendMail({
          from,
          to,
          subject: '羊毛助手 · ' + message.title,
          text: message.text,
          messageId: '<' + message.id + '@' + from.split('@')[1] + '>',
        })
        if (receipt.accepted.length === 1 && !receipt.rejected.length) return deliveryAccepted
        return receiptUnclear
      } catch (failure) {
        const error = failure as { responseCode?: number; code?: string }
        const code = error.responseCode
        if (typeof code === 'number' && Number.isSafeInteger(code) && code >= 400 && code <= 599)
          return { success: false, retryable: code < 500, detail: 'SMTP ' + code }
        const retryable = ['EDNS', 'ETIMEDOUT', 'ECONNECTION', 'ESOCKET'].includes(error.code ?? '')
        return {
          success: false,
          retryable,
          detail: retryable ? '邮件连接失败' : '邮件发送失败，请检查连接或授权',
        }
      }
    },
  }
  return { present, target }
}
