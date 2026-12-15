export const webhookEvents = {
  test: 'Webhook 测试',
  subscription: '优惠订阅更新',
  'source-drop': '关注的来源报价下降',
  'checkout-target': '结算复核达到目标价',
  'checkout-low': '结算复核出现新低',
  'sale-reminder': '开抢提醒到点',
  'coupon-expiry': '优惠券将到期',
} as const

export const notificationChannels = [
  'webhook',
  'wecom',
  'bark',
  'telegram',
  'feishu',
  'dingtalk',
  'email',
] as const
export type NotificationChannel = (typeof notificationChannels)[number]
export const channelLabels: Record<NotificationChannel, string> = {
  webhook: 'Webhook',
  wecom: '企业微信',
  bark: 'Bark',
  telegram: 'Telegram',
  feishu: '飞书',
  dingtalk: '钉钉',
  email: '邮件',
}

export type WebhookEvent = keyof typeof webhookEvents
export type WebhookDelivery = {
  id: string
  event: WebhookEvent
  time: number
  state: 'queued' | 'sending' | 'sent' | 'failed'
  attempts: number
  updated: number
  detail: string | null
}
export type WebhookStatus = {
  state: 'disabled' | 'invalid' | 'ready'
  deliveries: WebhookDelivery[]
}
