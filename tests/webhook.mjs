import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { createServer } from 'node:https'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const base = 'http://127.0.0.1:4984'
const secret = 'local-webhook-test'
const health = () =>
  fetch(base + '/api/health')
    .then((r) => r.ok)
    .catch(() => false)
assert.equal(await health(), false, '隔离测试端口已占用')
await mkdir('.local/qa', { recursive: true })
const root = resolve(await mkdtemp('.local/qa/webhook-'))
const cert = resolve(root, 'cert.pem')
const key = resolve(root, 'key.pem')
execFileSync(
  'openssl',
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '1',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-keyout',
    key,
    '-out',
    cert,
  ],
  { stdio: 'ignore', windowsHide: true, env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } },
)
const requests = []
const receiver = createServer({ cert: await readFile(cert), key: await readFile(key) }, (req, res) => {
  req.setEncoding('utf8')
  let body = ''
  req.on('data', (part) => {
    body += part
  })
  req.on('end', () => {
    requests.push({ body, headers: req.headers })
    res.writeHead(requests.length === 1 ? 503 : 204).end()
  })
})
await new Promise((ready) => receiver.listen(0, '127.0.0.1', ready))
const url = 'https://127.0.0.1:' + receiver.address().port + '/notifications?receiver=test-location'
async function until(check, seconds = 16) {
  for (let i = 0; i < seconds * 4; i++) {
    const value = await check()
    if (value) return value
    await wait(250)
  }
  throw Error('等待消息状态超时')
}
let proc
let browser
async function start() {
  proc = spawn(process.execPath, ['dist/server.cjs'], {
    env: {
      ...process.env,
      PORT: '4984',
      DATA_DIR: root,
      NODE_EXTRA_CA_CERTS: cert,
      YANGMAO_WEBHOOK_URL: url,
      YANGMAO_WEBHOOK_SECRET: secret,
    },
    stdio: 'inherit',
    windowsHide: true,
  })
  await until(health)
}
async function stop() {
  if (!proc || proc.exitCode !== null) return
  const exited = new Promise((done) => proc.once('exit', done))
  proc.kill()
  await exited
}
const status = async () => fetch(base + '/api/notices/webhook').then((r) => r.json())
try {
  await start()
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage()
  await page.goto(base)
  await page.getByRole('button', { name: '打开消息中心', exact: true }).click()
  await page.getByText('Webhook 送达记录', { exact: true }).click()
  await page.getByRole('button', { name: '发送 Webhook 测试' }).click()
  await page.getByText('Webhook 测试已排队', { exact: true }).waitFor()
  await browser.close()
  browser = undefined
  const pending = await until(async () =>
    (await status()).deliveries.find((row) => row.detail === 'HTTP 503' && row.state === 'queued'),
  )
  await stop()
  await start()
  const sent = await until(
    async () => (await status()).deliveries.find((row) => row.id === pending.id && row.state === 'sent'),
    25,
  )
  assert.equal(sent.attempts, 2)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].body, requests[1].body)
  for (const request of requests) {
    assert.equal(request.headers['idempotency-key'], pending.id)
    assert.equal(
      request.headers['x-yangmao-signature'],
      'sha256=' + createHmac('sha256', secret).update(request.body).digest('hex'),
    )
    assert.deepEqual(Object.keys(JSON.parse(request.body)), ['id', 'event', 'title', 'time'])
  }
  assert.doesNotMatch(JSON.stringify(await status()), /test-location|local-webhook-test/)
  const coupon = await fetch(base + '/api/entries', {
    method: 'POST',
    headers: { 'X-Yangmao': 'local', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: '优惠券',
      platform: '京东',
      label: 'private-coupon-label',
      requested: 1000,
      settled: null,
      expires: Date.now() + 3600000,
    }),
  })
  assert.ok(coupon.ok)
  const reminder = await until(async () =>
    (await status()).deliveries.find((row) => row.event === 'coupon-expiry' && row.state === 'sent'),
  )
  assert.equal(reminder.attempts, 1)
  assert.equal(requests.length, 3)
  assert.equal(JSON.parse(requests[2].body).event, 'coupon-expiry')
  assert.doesNotMatch(requests[2].body, /private-coupon-label|京东/)
  console.log(
    'Webhook reached loopback HTTPS, retried after restart and delivered a coupon reminder while browser closed',
  )
} finally {
  if (browser) await browser.close()
  await stop()
  await new Promise((closed) => receiver.close(closed))
}
