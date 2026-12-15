import { createHmac } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { openStore } from '../server/store.ts'
import { webhookSender, webhookTarget } from '../server/webhook.ts'

it('只向配置的 HTTPS 目标发送消息摘要并保留失败状态与幂等编号', async () => {
  expect(webhookTarget('http://receiver.example/')).toBeNull()
  expect(webhookTarget('https://user:pass@receiver.example/')).toBeNull()
  const target = webhookTarget('https://receiver.example/path?key=private', 'signing-key')!
  const store = openStore(':memory:', target.id)
  const now = Date.now()
  store.notify('个人报价 77 元', '含规格、账号及地区', 'g42', 'checkout-target')
  store.notify('仅站内测试', '站内详情')
  store.record(
    '逛丢',
    [
      {
        id: 'g42',
        title: '样本商品',
        price: 1000,
        category: '其他',
        source: '逛丢',
        platform: '京东',
        offer: '公开报价',
        url: 'https://guangdiu.com/detail.php?id=42',
        image: null,
        buy: null,
      },
    ],
    now,
  )
  store.save('g42', null, null)
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { Location: 'https://untrusted.example' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const sender = webhookSender(target, store.outbox, request)
  try {
    const [queued] = store.outbox.recent()
    expect(store.outbox.recent()).toHaveLength(1)
    await sender.flush()
    expect(store.outbox.recent()[0]).toMatchObject({ id: queued.id, state: 'failed', detail: 'HTTP 302' })
    expect(request).toHaveBeenCalledTimes(1)
    const [url, init] = request.mock.calls[0]
    const text = String(init?.body)
    expect(url).toBe(target.url)
    expect(init?.redirect).toBe('manual')
    expect(init?.credentials).toBe('omit')
    expect(init?.headers).toMatchObject({
      'Idempotency-Key': queued.id,
      'X-Yangmao-Signature': 'sha256=' + createHmac('sha256', 'signing-key').update(text).digest('hex'),
    })
    expect(JSON.parse(text)).toEqual({
      id: queued.id,
      event: 'checkout-target',
      title: '结算复核达到目标价',
      time: new Date(queued.time).toISOString(),
    })
    expect(text).not.toMatch(/g42|规格|账号|地区|private/)
    expect(store.outbox.retry(queued.id, Date.now())).toBe(true)
    await sender.flush()
    expect(store.outbox.recent()[0]).toMatchObject({ id: queued.id, state: 'sent', detail: 'HTTP 204' })
    expect(store.outbox.retry(queued.id, Date.now())).toBe(false)
  } finally {
    await sender.stop()
    store.close()
  }
})

it('临时错误按延迟自动重试，达到上限后等待手动重试', () => {
  const store = openStore(':memory:', 'fixture')
  try {
    const id = store.outbox.enqueue('test', 1000)!
    const first = store.outbox.claim(1000)!
    expect(first).toMatchObject({ id, attempts: 1 })
    store.outbox.finish(first, 1005, 'HTTP 503', false, true)
    expect(store.outbox.claim(16004)).toBeUndefined()
    const second = store.outbox.claim(16005)!
    expect(second).toMatchObject({ id, attempts: 2 })
    // The original process disappeared after the second request was claimed.
    expect(store.outbox.claim(46004)).toBeUndefined()
    const third = store.outbox.claim(46005)!
    expect(third).toMatchObject({ id, attempts: 3 })
    store.outbox.finish(second, 46006, 'HTTP 204', true, false)
    expect(store.outbox.recent()[0].state).toBe('sending')
    store.outbox.finish(third, 46010, 'HTTP 503', false, true)
    const fourth = store.outbox.claim(346010)!
    expect(fourth).toMatchObject({ id, attempts: 4 })
    store.outbox.finish(fourth, 346020, 'HTTP 503', false, true)
    expect(store.outbox.recent()[0]).toMatchObject({ id, state: 'failed', attempts: 4 })
    expect(store.outbox.claim(400000)).toBeUndefined()
  } finally {
    store.close()
  }
})
