import { createHmac } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { noticeChannels } from '../server/notice-channels.ts'
import { openStore } from '../server/store.ts'
import { webhookSender } from '../server/webhook.ts'

const fixture = {
  YANGMAO_FEISHU_WEBHOOK_URL: 'https://open.feishu.cn/open-apis/bot/v2/hook/loopback-fixture',
  YANGMAO_FEISHU_SECRET: 'feishu-local-secret',
  YANGMAO_DINGTALK_APP_KEY: 'ding-test-app',
  YANGMAO_DINGTALK_APP_SECRET: 'test-app-secret',
  YANGMAO_DINGTALK_GROUP_ID: 'cidgroupFixture==',
  YANGMAO_DINGTALK_ROBOT_CODE: 'ding-robot-local',
  YANGMAO_DINGTALK_COOL_APP_CODE: 'COOLAPP-TEST',
}
const begin = 1_795_000_000_000

it('只允许飞书官方目标，邮件格式无效、账号认证不完整或钉钉群配置缺失时保持关闭', () => {
  const channels = noticeChannels({
    YANGMAO_FEISHU_WEBHOOK_URL: fixture.YANGMAO_FEISHU_WEBHOOK_URL.replace(
      'open.feishu.cn',
      'open.feishu.cn.example.net',
    ),
    YANGMAO_DINGTALK_APP_KEY: fixture.YANGMAO_DINGTALK_APP_KEY,
    YANGMAO_SMTP_HOST: 'smtp.example.test',
    YANGMAO_SMTP_FROM: 'from@example.test',
    YANGMAO_SMTP_TO: 'alice@example.test,bob@example.test',
  })
  for (const key of ['feishu', 'dingtalk', 'email'] as const) expect(channels[key].state).toBe('invalid')
  expect(noticeChannels({}).email.state).toBe('disabled')
})

it('飞书按本次发送时间签名，业务限流后自动重试并保留消息编号', async () => {
  vi.setSystemTime(begin)
  const target = noticeChannels(fixture).feishu.target!
  const store = openStore(':memory:', { feishu: target.id })
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ code: 11232, msg: 'private message' }))
    .mockResolvedValueOnce(Response.json({ code: 0 }))
  const outbox = store.noticeOutbox('feishu')
  const sender = webhookSender(target, outbox, request)
  try {
    const row = outbox.enqueue('coupon-expiry', Date.now())!
    await sender.flush()
    expect(outbox.recent()[0]).toMatchObject({ state: 'queued', detail: '平台代码 11232' })
    vi.setSystemTime(begin + 59_999)
    await sender.flush()
    expect(request).toHaveBeenCalledTimes(1)
    vi.setSystemTime(begin + 60_000)
    await sender.flush()
    expect(outbox.recent()[0]).toMatchObject({ id: row, state: 'sent', attempts: 2 })
    for (const [index, [url, init]] of request.mock.calls.entries()) {
      expect(url).toBe(fixture.YANGMAO_FEISHU_WEBHOOK_URL)
      const timestamp = String(begin / 1000 + index * 60)
      expect(JSON.parse(String(init?.body))).toEqual({
        timestamp,
        sign: createHmac('sha256', timestamp + '\n' + fixture.YANGMAO_FEISHU_SECRET).digest('base64'),
        msg_type: 'text',
        content: { text: expect.stringContaining(row) },
      })
    }
  } finally {
    await sender.stop()
    store.close()
    vi.useRealTimers()
  }
})

it('钉钉按企业机器人协议复用令牌，失效后重试并刷新，依消息回执确认受理', async () => {
  vi.setSystemTime(begin)
  const target = noticeChannels(fixture).dingtalk.target!
  const store = openStore(':memory:', { dingtalk: target.id })
  const outbox = store.noticeOutbox('dingtalk')
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ accessToken: 'test-access-token-1', expireIn: 7200 }))
    .mockResolvedValueOnce(Response.json({ processQueryKey: 'ack-1' }))
    .mockResolvedValueOnce(
      Response.json({ code: 'token.notExisted', message: 'sensitive example' }, { status: 400 }),
    )
    .mockResolvedValueOnce(Response.json({ accessToken: 'test-access-token-2', expireIn: 7200 }))
    .mockResolvedValueOnce(Response.json({ processQueryKey: 'ack-2' }))
  const sender = webhookSender(target, outbox, request)
  try {
    store.notify('内部价格 ¥25', '账号、价格、地区', null, 'checkout-target')
    await sender.flush()
    vi.setSystemTime(begin + 3500)
    const secondId = outbox.enqueue('sale-reminder', Date.now())!
    await sender.flush()
    expect(outbox.recent()[0]).toMatchObject({ state: 'queued', detail: '钉钉访问令牌失效' })
    vi.setSystemTime(begin + 19_000)
    await sender.flush()
    expect(outbox.recent()[0]).toMatchObject({ id: secondId, state: 'sent', attempts: 2 })
    const calls = request.mock.calls.map(([input, init]) => ({
      url: input.toString(),
      body: JSON.parse(String(init?.body)),
      headers: init?.headers,
      redirect: init?.redirect,
    }))
    expect(calls.map((r) => new URL(r.url).pathname)).toEqual([
      '/v1.0/oauth2/accessToken',
      '/v1.0/robot/groupMessages/send',
      '/v1.0/robot/groupMessages/send',
      '/v1.0/oauth2/accessToken',
      '/v1.0/robot/groupMessages/send',
    ])
    expect(calls.every((r) => r.redirect === 'manual')).toBe(true)
    expect(calls[0].body).toEqual({
      appKey: fixture.YANGMAO_DINGTALK_APP_KEY,
      appSecret: fixture.YANGMAO_DINGTALK_APP_SECRET,
    })
    expect(calls[4].headers).toMatchObject({ 'x-acs-dingtalk-access-token': 'test-access-token-2' })
    expect(calls[4].body).toMatchObject({
      openConversationId: fixture.YANGMAO_DINGTALK_GROUP_ID,
      coolAppCode: fixture.YANGMAO_DINGTALK_COOL_APP_CODE,
      msgKey: 'sampleText',
    })
    expect(JSON.parse(calls[4].body.msgParam)).toMatchObject({ content: expect.stringContaining(secondId) })
    expect(JSON.stringify(calls[1].body)).not.toMatch(/内部价格|账号、价格、地区|test-app-secret/)
    expect(JSON.stringify(outbox.recent())).not.toMatch(/secret|access.token|sensitive|ack-/)
  } finally {
    await sender.stop()
    store.close()
    vi.useRealTimers()
  }
})
