import { expect, it, vi } from 'vitest'
import { createApp } from '../server/api.ts'
import { noticeChannels } from '../server/notice-channels.ts'
import { openStore } from '../server/store.ts'
import { webhookSender } from '../server/webhook.ts'

const config = {
  YANGMAO_WEBHOOK_URL: 'https://example.net/hook',
  YANGMAO_WECOM_WEBHOOK_URL: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=loopback-key',
  YANGMAO_BARK_KEY: 'bark-loopback-key',
  YANGMAO_BARK_SERVER: 'https://example.net/bark/',
  YANGMAO_TELEGRAM_BOT_TOKEN: '0000:loopback-token-for-tests',
  YANGMAO_TELEGRAM_CHAT_ID: '-1000001',
}

it('拒绝不完整、带重定向参数或指向假冒主机的配置', () => {
  const channels = noticeChannels({
    YANGMAO_WECOM_WEBHOOK_URL: config.YANGMAO_WECOM_WEBHOOK_URL.replace(
      'weixin.qq.com',
      'weixin.qq.com.example.net',
    ),
    YANGMAO_BARK_SERVER: 'http://example.net',
    YANGMAO_BARK_KEY: config.YANGMAO_BARK_KEY,
    YANGMAO_TELEGRAM_CHAT_ID: config.YANGMAO_TELEGRAM_CHAT_ID,
  })
  expect(channels.webhook.state).toBe('disabled')
  expect(channels.wecom.state).toBe('invalid')
  expect(channels.bark.state).toBe('invalid')
  expect(channels.telegram.state).toBe('invalid')
  expect(
    noticeChannels({ ...config, YANGMAO_WECOM_WEBHOOK_URL: config.YANGMAO_WECOM_WEBHOOK_URL + '&key=again' })
      .wecom.target,
  ).toBeNull()
})

it('各通道独立发送，采用平台回执判定 HTTP 200 中的业务失败', async () => {
  const channels = noticeChannels(config)
  const { wecom, bark, telegram } = channels
  const store = openStore(':memory:', {
    wecom: wecom.target!.id,
    bark: bark.target!.id,
    telegram: telegram.target!.id,
  })
  const request = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(input.toString())
    if (url.host === 'qyapi.weixin.qq.com') return Response.json({ errcode: 40001, errmsg: 'loopback-key' })
    if (url.host === 'api.telegram.org') return Response.json({ ok: true, result: { message_id: 78 } })
    return Response.json({ code: 200 })
  })
  const senders = (['wecom', 'bark', 'telegram'] as const).map((name) =>
    webhookSender(channels[name].target, store.noticeOutbox(name), request),
  )
  try {
    store.notify('个人价格', '店铺、账号别名、地区和价格', null, 'checkout-low')
    await Promise.all(senders.map((sender) => sender.flush()))
    expect(store.noticeOutbox('wecom').recent()[0]).toMatchObject({
      state: 'failed',
      detail: '平台代码 40001',
    })
    expect(store.noticeOutbox('bark').recent()[0]).toMatchObject({ state: 'sent' })
    expect(store.noticeOutbox('telegram').recent()[0]).toMatchObject({ state: 'sent' })
    expect(store.outbox.recent()).toEqual([])
    const wire = request.mock.calls.map(([url, init]) => ({
      url: String(url),
      body: JSON.parse(String(init?.body)),
      redirect: init?.redirect,
    }))
    expect(wire).toContainEqual({
      url: config.YANGMAO_WECOM_WEBHOOK_URL,
      redirect: 'manual',
      body: { msgtype: 'text', text: { content: expect.stringContaining('结算复核出现新低') } },
    })
    expect(wire).toContainEqual({
      url: 'https://example.net/bark/push',
      redirect: 'manual',
      body: {
        device_key: config.YANGMAO_BARK_KEY,
        title: '结算复核出现新低',
        body: expect.any(String),
        group: '羊毛助手',
      },
    })
    expect(wire).toContainEqual({
      url: 'https://api.telegram.org/bot' + config.YANGMAO_TELEGRAM_BOT_TOKEN + '/sendMessage',
      redirect: 'manual',
      body: { chat_id: config.YANGMAO_TELEGRAM_CHAT_ID, text: expect.stringContaining('结算复核出现新低') },
    })
    expect(JSON.stringify(wire)).not.toMatch(/店铺|账号别名|地区和价格/)
  } finally {
    await Promise.all(senders.map((sender) => sender.stop()))
    store.close()
  }
})

it('Telegram 业务限流会暂停同一接收端的其他排队消息，其他通道独立', async () => {
  const channels = noticeChannels(config)
  const telegram = channels.telegram.target!
  const store = openStore(':memory:', { telegram: telegram.id, bark: channels.bark.target!.id })
  const mock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      Response.json({ ok: false, error_code: 429, parameters: { retry_after: 111 } }, { status: 429 }),
    )
  const outbox = store.noticeOutbox('telegram')
  const sender = webhookSender(telegram, outbox, mock)
  try {
    vi.setSystemTime(100_000)
    store.notify('开抢', '规则', null, 'sale-reminder')
    store.notify('券到期', '规则', null, 'coupon-expiry')
    await sender.flush()
    expect(outbox.recent()).toContainEqual(expect.objectContaining({ state: 'queued', attempts: 1 }))
    expect(store.noticeOutbox('bark').claim(100_000)).toBeTruthy()
    expect(outbox.claim(210_999)).toBeUndefined()
    expect(outbox.claim(211_000)).toBeTruthy()
  } finally {
    vi.useRealTimers()
    await sender.stop()
    store.close()
  }
})

it('网页单独测试所选通道、拒绝越权重试且状态响应不含接收凭证', async () => {
  for (const [key, value] of Object.entries(config)) vi.stubEnv(key, value)
  const { app, store } = createApp(':memory:', {
    webhookRequest: async () => new Response(null, { status: 503 }),
  })
  const headers = { 'X-Yangmao': 'local' }
  try {
    const res = await app.inject({ method: 'POST', url: '/api/notices/wecom/test', headers })
    expect(res.statusCode).toBe(200)
    const { deliveries, state } = (await app.inject('/api/notices/wecom')).json()
    expect(state).toBe('ready')
    expect(deliveries).toHaveLength(1)
    expect(store.outbox.recent()).toEqual([])
    expect(store.noticeOutbox('bark').recent()).toEqual([])
    expect(store.noticeOutbox('telegram').recent()).toEqual([])
    expect((await app.inject({ method: 'POST', url: '/api/notices/wecom/test', headers })).statusCode).toBe(
      429,
    )
    const row = store.noticeOutbox('wecom').claim(Date.now())!
    store.noticeOutbox('wecom').finish(row, Date.now(), '平台代码 40001', false, false)
    const wrong = await app.inject({ method: 'POST', url: '/api/notices/bark/' + row.id + '/retry', headers })
    expect(wrong.statusCode).toBe(409)
    const right = await app.inject({
      method: 'POST',
      url: '/api/notices/wecom/' + row.id + '/retry',
      headers,
    })
    expect(right.statusCode).toBe(200)
    const all = await Promise.all(
      ['webhook', 'wecom', 'bark', 'telegram'].map((name) => app.inject('/api/notices/' + name)),
    )
    expect(all.map((status) => status.body).join()).not.toMatch(/loopback|example\.net|0000001/)
  } finally {
    await app.close()
    vi.unstubAllEnvs()
  }
})
