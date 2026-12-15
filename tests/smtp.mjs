import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'
import { SMTPServer } from 'smtp-server'

const base = 'http://127.0.0.1:4992'
const health = () =>
  fetch(base + '/api/health')
    .then((response) => response.ok)
    .catch(() => false)
assert.equal(await health(), false, '邮件测试端口已占用')
await mkdir('.local/qa', { recursive: true })
const directory = resolve(await mkdtemp('.local/qa/notice-smtp-'))
const cert = resolve(directory, 'test.pem')
const key = resolve(directory, 'test-key.pem')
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
    '/CN=127.0.0.1',
    '-addext',
    'subjectAltName=IP:127.0.0.1',
    '-keyout',
    key,
    '-out',
    cert,
  ],
  { stdio: 'ignore', windowsHide: true, env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' } },
)
const messages = []
const server = new SMTPServer({
  secure: false,
  cert: await readFile(cert),
  key: await readFile(key),
  authMethods: ['PLAIN', 'LOGIN'],
  onAuth(auth, session, callback) {
    assert.equal(session.secure, true)
    assert.equal(auth.username, 'loopback-user')
    assert.equal(auth.password, 'loopback-secret')
    callback(null, { user: 'loopback-user' })
  },
  onData(stream, session, callback) {
    assert.equal(session.secure, true)
    assert.deepEqual(
      session.envelope.rcptTo.map((row) => row.address),
      ['receiver@example.test'],
    )
    let text = ''
    stream.on('data', (chunk) => {
      text += chunk.toString('utf8')
    })
    stream.on('end', () => {
      messages.push(text)
      if (messages.length === 1)
        callback(Object.assign(Error('temporary fixture failure'), { responseCode: 451 }))
      else callback(null, 'received')
    })
  },
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('YANGMAO_')),
)
let child
let browser
async function until(check, ms = 20000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const result = await check()
    if (result) return result
    await wait(250)
  }
  throw Error('等待邮件状态超时')
}
async function start() {
  child = spawn(process.execPath, ['dist/server.cjs'], {
    env: {
      ...environment,
      PORT: '4992',
      DATA_DIR: directory,
      NODE_EXTRA_CA_CERTS: cert,
      YANGMAO_SMTP_HOST: '127.0.0.1',
      YANGMAO_SMTP_PORT: String(server.server.address().port),
      YANGMAO_SMTP_TLS: 'starttls',
      YANGMAO_SMTP_USER: 'loopback-user',
      YANGMAO_SMTP_PASSWORD: 'loopback-secret',
      YANGMAO_SMTP_FROM: 'sender@example.test',
      YANGMAO_SMTP_TO: 'receiver@example.test',
    },
    stdio: 'inherit',
    windowsHide: true,
  })
  await until(health)
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return
  const ended = new Promise((done) => child.once('exit', done))
  child.kill()
  await ended
}
const status = () => fetch(base + '/api/notices/email').then((response) => response.json())
try {
  await start()
  browser = await chromium.launch({ channel: process.env.CHANNEL || 'chrome' })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await page.goto(base)
  await page.getByRole('button', { name: '打开消息中心' }).click()
  await page.getByText('邮件 送达记录', { exact: true }).click()
  await page.getByRole('button', { name: '发送 邮件 测试', exact: true }).click()
  await page.getByText('邮件 测试已排队', { exact: true }).waitFor()
  await browser.close()
  browser = undefined
  const first = await until(async () =>
    (await status()).deliveries.find((row) => row.state === 'queued' && row.detail === 'SMTP 451'),
  )
  await stop()
  await start()
  const sent = await until(async () =>
    (await status()).deliveries.find((row) => row.id === first.id && row.state === 'sent'),
  )
  assert.equal(sent.attempts, 2)
  for (const message of messages) {
    assert.ok(message.includes('Message-ID: <' + first.id + '@example.test>'))
    assert.doesNotMatch(message, /loopback-secret|loopback-user/)
  }
  assert.doesNotMatch(JSON.stringify(await status()), /loopback-secret|receiver@example.test/)
  assert.equal(messages.length, 2)
  await fetch(base + '/api/entries', {
    method: 'POST',
    headers: { 'X-Yangmao': 'local', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: '优惠券',
      platform: '京东',
      label: 'fixture-personal-name',
      requested: 300,
      settled: null,
      expires: Date.now() + 3600000,
    }),
  }).then((response) => assert.ok(response.ok))
  const reminder = await until(async () =>
    (await status()).deliveries.find((row) => row.event === 'coupon-expiry' && row.state === 'sent'),
  )
  assert.equal(reminder.attempts, 1)
  assert.equal(messages.length, 3)
  assert.doesNotMatch(messages[2], /fixture-personal-name/)
  console.log(
    'SMTP STARTTLS, login, 451 retry after restart, stable Message-ID and closed-browser reminders verified',
  )
} finally {
  if (browser) await browser.close()
  await stop()
  await new Promise((done) => server.close(done))
}
