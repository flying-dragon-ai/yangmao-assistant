import Fastify from 'fastify'
import staticFiles from '@fastify/static'
import { z } from 'zod'
import { resolve, dirname, join } from 'node:path'
import {
  categories,
  entryKinds,
  isOfficialStore,
  isTicketSource,
  offerIdPattern,
  platforms,
  type Account,
} from '../src/model.ts'
import { platformBatches } from '../src/platform-catalog.ts'
import { audit, sameProduct } from '../src/check.ts'
import { destination, locate } from './resolve.ts'
import { jdSku, jdUnion } from './jd-union.ts'
import { pddGoodsSign, pddPromotions } from './pdd-promotions.ts'
import { vipUnion } from './vip-union.ts'
import { vipIds } from '../src/vip-link.ts'
import { inspectDewu } from './dewu.ts'
import { lookupDouyin } from './douyin-open.ts'
import { douyinLink, type DouyinPreview } from '../src/douyin-link.ts'
import { articleId, importArticle } from './article.ts'
import { taobaoIdentity, taobaoLocator, taobaoSessions } from './taobao-open.ts'
import { purchases } from './purchase.ts'
import { protectionOutcome } from '../src/protection.ts'
import { openProfile, notifyWindows } from './windows.ts'
import { existsSync } from 'node:fs'
import { openStore } from './store.ts'
import { scheduler } from './scheduler.ts'
import { synchronizer } from './sync.ts'
import { productLink, type pull } from './sources.ts'
import { webhookSender } from './webhook.ts'
import { channelLabels, notificationChannels, type WebhookStatus } from '../src/notification.ts'
import { noticeChannels } from './notice-channels.ts'
import { canVerifyProduct } from '../src/deal-groups.ts'
import { localScreenshots } from './screenshots.ts'
import { screenshotLimit } from '../src/evidence.ts'
import { meituanCampaigns } from './meituan-campaigns.ts'
import { cloudWatchSync } from './cloud-watch.ts'
import { publicWatchIdPattern, publicWatchLimit } from '../src/cloud-watch.ts'
import { bookListing, readBookQuote } from './book-compare.ts'
import { readDamaiDetail } from './damai.ts'
import { wechatProductId, wechatShopLink } from '../src/wechat-shop.ts'
import { previewWechatShop, queryWechatShop } from './wechat-shop.ts'
import { readXhsOffer } from './xiaohongshu.ts'
import { xhsListing } from '../src/xiaohongshu-link.ts'

export function createApp(
  file: string,
  options: {
    dev?: boolean
    fetcher?: typeof pull
    assets?: string
    openAccount?: typeof openProfile
    purchaseClock?: () => number
    taobaoRequest?: typeof fetch
    vipRequest?: typeof fetch
    dewuRequest?: typeof fetch
    douyinRequest?: typeof fetch
    webhookRequest?: typeof fetch
    campaignRequest?: typeof fetch
    cloudWatchRequest?: typeof fetch
    bookRequest?: typeof fetch
    damaiRequest?: typeof fetch
    wechatRequest?: typeof fetch
    xhsRequest?: typeof fetch
  } = {},
) {
  const app = Fastify({ bodyLimit: 16384, logger: false })
  const screenshots = file === ':memory:' ? null : localScreenshots(join(dirname(file), 'screenshots'))
  app.addContentTypeParser('image/png', { parseAs: 'buffer' }, (_req, body, done) => done(null, body))
  const channels = noticeChannels(process.env)
  const store = openStore(
    file,
    Object.fromEntries(notificationChannels.map((name) => [name, channels[name].target?.id])),
  )
  const listCampaigns = meituanCampaigns(store.readCampaigns, store.saveCampaigns, options.campaignRequest)
  const senders = notificationChannels.map((name) =>
    webhookSender(channels[name].target, store.noticeOutbox(name), options.webhookRequest),
  )
  const sync = synchronizer(store)
  const cloudWatch = cloudWatchSync(store, options.cloudWatchRequest)
  const resumeCloudWatch = () => void cloudWatch.sync().catch(() => console.error('云端定向追踪同步失败'))
  const jobs = scheduler(store, options.fetcher, sync)
  const openAccount = options.openAccount ?? openProfile
  const purchase = purchases(store, openAccount, dirname(file), options.purchaseClock)
  let timer: NodeJS.Timeout | undefined
  function arm() {
    clearTimeout(timer)
    const due = store.nextAlarm()
    if (due === undefined) return
    timer = setTimeout(
      () => {
        const n = store.fire(Date.now())
        if (n && store.readConfig().windows)
          void notifyWindows(n).catch(() => {
            if (timer) store.notify('提醒已保存在站内', '未能发送 Windows 桌面通知。')
          })
        arm()
      },
      Math.max(0, Math.min(86400000, due - Date.now())),
    )
    timer.unref()
  }
  arm()
  function prune() {
    try {
      store.pruneRuns(Date.now())
      screenshots?.prune()
    } catch {
      console.error('本机运行记录或截图清理失败')
    }
  }
  app.addHook('onReady', async () => {
    prune()
    resumeCloudWatch()
  })
  const retentionTimer = setInterval(prune, 60 * 60_000)
  retentionTimer.unref()
  app.addHook('onClose', async () => {
    clearInterval(retentionTimer)
    clearTimeout(timer)
    timer = undefined
    await jobs.stop()
    await cloudWatch.stop()
    await Promise.all(senders.map((sender) => sender.stop()))
    store.close()
  })
  app.addHook('onRequest', async (req, reply) => {
    const host = req.headers.host || ''
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host))
      return reply.code(403).send({ error: '只允许本机访问' })
    const origin = req.headers.origin
    if (origin && origin !== 'http://' + host) return reply.code(403).send({ error: '不允许跨站请求' })
    if (!['GET', 'HEAD'].includes(req.method) && req.headers['x-yangmao'] !== 'local')
      return reply.code(403).send({ error: '缺少本机请求标识' })
    reply
      .header('Referrer-Policy', 'no-referrer')
      .header('X-Content-Type-Options', 'nosniff')
      .header('X-Frame-Options', 'DENY')
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store')
    if (!options.dev)
      reply.header(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      )
  })
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: '输入格式不正确，请重新检查' })
    if (
      err instanceof Error &&
      'statusCode' in err &&
      typeof err.statusCode === 'number' &&
      err.statusCode < 500
    )
      return reply.code(err.statusCode).send({ error: '无法读取请求' })
    console.error(err)
    return reply.code(500).send({ error: '服务处理失败，请检查本地服务日志' })
  })
  app.get('/api/health', async () => ({ ok: true, app: 'yangmao' }))
  app.get('/api/campaigns/meituan', listCampaigns)
  let comparingBooks = false
  app.post('/api/compare/books', async (req, reply) => {
    const [left, right] = z
      .object({ links: z.tuple([z.string().max(1000), z.string().max(1000)]) })
      .parse(req.body)
      .links.map(bookListing)
    if (!left || !right || left.store === right.store)
      return reply.code(400).send({ error: '请输入两个不同平台的图书详情链接。' })
    if (comparingBooks) return reply.code(429).send({ error: '正在读取一组报价，请稍后再试。' })
    comparingBooks = true
    try {
      return await Promise.all([
        readBookQuote(left, options.bookRequest),
        readBookQuote(right, options.bookRequest),
      ])
    } finally {
      comparingBooks = false
    }
  })
  const taobaoKey = process.env.YANGMAO_TAOBAO_APP_KEY
  const taobaoSecret = process.env.YANGMAO_TAOBAO_APP_SECRET
  const taobaoCredentials = taobaoKey && taobaoSecret ? { key: taobaoKey, secret: taobaoSecret } : null
  const taobao = taobaoCredentials ? taobaoLocator(taobaoCredentials, options.taobaoRequest) : undefined
  const taobaoCheck = taobaoCredentials ? taobaoIdentity(taobaoCredentials, options.taobaoRequest) : undefined
  const sessions = taobaoSessions(process.env.YANGMAO_TAOBAO_ACCOUNTS)
  const identityAvailable = (a: Account) =>
    !!taobaoCheck && (a.platform === '淘宝' || a.platform === '天猫') && Object.hasOwn(sessions, a.id)
  const union = jdUnion(
    process.env.YANGMAO_JD_UNION_KEY && process.env.YANGMAO_JD_UNION_SECRET
      ? {
          key: process.env.YANGMAO_JD_UNION_KEY,
          secret: process.env.YANGMAO_JD_UNION_SECRET,
        }
      : null,
  )
  const pddClient = process.env.YANGMAO_PDD_CLIENT_ID
  const wechatToken = process.env.YANGMAO_WECHAT_SHOP_ACCESS_TOKEN?.trim()
  const pddSecret = process.env.YANGMAO_PDD_CLIENT_SECRET
  const pddPid = process.env.YANGMAO_PDD_PID
  const vipKey = process.env.YANGMAO_VIP_APP_KEY
  const vipSecret = process.env.YANGMAO_VIP_APP_SECRET
  const vip = vipUnion(vipKey && vipSecret ? { key: vipKey, secret: vipSecret } : null, options.vipRequest)
  const pddQuery =
    pddClient && pddSecret && pddPid
      ? pddPromotions({ client: pddClient, secret: pddSecret, pid: pddPid })
      : undefined
  let pddNext = 0
  let pddBusy = false
  app.get('/api/feed', async () => {
    const state = store.state()
    return {
      ...state,
      accounts: state.accounts.map((a) => ({ ...a, identityAvailable: identityAvailable(a) })),
      ...jobs.summary(),
      channels: { jdUnion: union.enabled, pdd: !!pddQuery, vip: vip.enabled, wechatShop: !!wechatToken },
    }
  })
  app.post('/api/jd-union/:id', async (req, reply) => {
    if (!union.enabled) return reply.code(503).send({ error: '京东联盟未配置' })
    const { id } = z.object({ id: z.string().regex(/^[gz]\d+$/) }).parse(req.params)
    const item = store.get(id)
    const watch = store.state().tracking.find((t) => t.id === id)
    const sku = watch?.product && jdSku(watch.product)
    if (item?.platform !== '京东' || !sku)
      return reply.code(400).send({ error: '请先关注并绑定京东商品链接' })
    try {
      return await union.lookup(sku)
    } catch (e) {
      return reply.code(503).send({ error: (e as Error).message })
    }
  })
  app.post('/api/vip-union/:id', async (req, reply) => {
    if (!vip.enabled) return reply.code(503).send({ error: '唯品会联盟未配置' })
    const { id } = z.object({ id: z.string().regex(offerIdPattern) }).parse(req.params)
    const watch = store.state().tracking.find((t) => t.id === id)
    const product = watch?.product ? vipIds(new URL(watch.product)) : null
    if (!product || store.get(id)?.platform !== '唯品会')
      return reply.code(400).send({ error: '请先关注并绑定唯品会原商品链接' })
    try {
      return await vip.lookup(product)
    } catch (e) {
      return reply.code(503).send({ error: (e as Error).message })
    }
  })
  app.post('/api/pdd-promotion/:id', async (req, reply) => {
    if (!pddQuery) return reply.code(503).send({ error: '多多进宝应用未配置' })
    const { id } = z.object({ id: z.string().regex(/^[gz]\d+$/) }).parse(req.params)
    const { goodsSign } = z.object({ goodsSign: pddGoodsSign }).parse(req.body)
    const watch = store.state().tracking.find((t) => t.id === id)
    const url = watch?.product && destination(watch.product, '拼多多')
    const goodsId = url && new URL(url).searchParams.get('goods_id')
    if (!goodsId || store.get(id)?.platform !== '拼多多')
      return reply.code(400).send({ error: '请先关注并绑定拼多多原商品' })
    if (pddBusy || Date.now() < pddNext)
      return reply.code(429).send({ error: '刚发起过多多进宝查询，请稍后再试' })
    pddBusy = true
    pddNext = Date.now() + 5000
    try {
      return await pddQuery(goodsSign, goodsId)
    } catch {
      pddNext = Date.now() + 60000
      return reply.code(503).send({ error: '多多进宝查询失败，请核对商品标识和应用权限' })
    } finally {
      pddBusy = false
    }
  })
  app.post('/api/refresh', async () => jobs.refresh())
  let nextImport = 0
  let importing = false
  app.post('/api/articles/import', async (req, reply) => {
    const { url } = z.object({ url: z.string().trim().max(2048) }).parse(req.body)
    const id = articleId(url)
    if (!id)
      return reply
        .code(400)
        .send({ error: '请粘贴支持的优惠原文或商城商品链接。华为商城需要包含商品和规格编号。' })
    const started = Date.now()
    const existing = store.get(id)
    if (existing && started - existing.checked < 60000) return { id }
    if (importing || started < nextImport)
      return reply.code(429).send({ error: '刚发起过原文读取，请稍后再试' })
    importing = true
    nextImport = started + 2000
    try {
      const xhs = xhsListing(url)
      const offer = xhs
        ? { ...(await readXhsOffer(id, options.xhsRequest)), url: xhs.url }
        : id.startsWith('a')
          ? (await readDamaiDetail(id, options.damaiRequest)).offer
          : await importArticle(id, existing)
      if (!store.get(id) || store.get(id).checked <= started)
        store.record(offer.source, [offer], Date.now(), null, undefined, true)
      return { id }
    } catch (e) {
      const detail = (e as Error).message
      return reply
        .code(422)
        .send({ error: /^(原文|来源)/.test(detail) ? detail : '原文暂时无法获取，请稍后再试' })
    } finally {
      importing = false
    }
  })
  let loadingTicketRules = false
  app.post('/api/damai/:id/rules', async (req, reply) => {
    const { id } = z.object({ id: z.string().regex(/^a[1-9]\d{3,14}$/) }).parse(req.params)
    if (store.get(id)?.source !== '大麦') return reply.code(404).send({ error: '未找到该演出' })
    if (loadingTicketRules) return reply.code(429).send({ error: '正在读取演出优惠，请稍后再试' })
    loadingTicketRules = true
    try {
      const { rules } = await readDamaiDetail(id, options.damaiRequest)
      return { rules, checked: Date.now() }
    } catch {
      return reply.code(503).send({ error: '暂时无法读取公开优惠规则，请在官方演出页查看' })
    } finally {
      loadingTicketRules = false
    }
  })
  const recent = new Map<string, number>()
  let locating = false
  let dewuBusy = false
  let nextDewu = 0
  let douyinBusy = false
  let nextDouyin = 0
  let wechatBusy = false
  let wechatNext = 0
  app.post('/api/wechat-shop/preview', async (req, reply) => {
    const { url } = z.object({ url: z.string().trim().max(4096) }).parse(req.body)
    if (!wechatShopLink(url)) return reply.code(400).send({ error: '请粘贴微信小店官方商品短链' })
    if (wechatBusy || Date.now() < wechatNext)
      return reply.code(429).send({ error: '正在读取或刚读取过，请稍后再试' })
    wechatBusy = true
    wechatNext = Date.now() + 1000
    try {
      return await previewWechatShop(url, options.wechatRequest)
    } finally {
      wechatBusy = false
    }
  })
  let quotingWechat = false
  let wechatQuoteNext = 0
  app.post('/api/wechat-shop/quote', async (req, reply) => {
    if (!wechatToken) return reply.code(503).send({ error: '本机未配置微信小店商家授权' })
    const { id } = z.object({ id: z.string().trim().regex(wechatProductId) }).parse(req.body)
    if (quotingWechat || Date.now() < wechatQuoteNext)
      return reply.code(429).send({ error: '刚发起过查询，请稍后再试' })
    quotingWechat = true
    wechatQuoteNext = Date.now() + 2000
    try {
      return { quote: await queryWechatShop(wechatToken, id, options.wechatRequest) }
    } catch {
      return reply.code(503).send({ error: '微信小店查询失败，请核对授权凭证、商品归属及权限' })
    } finally {
      quotingWechat = false
    }
  })
  const douyinKey = process.env.YANGMAO_DOUYIN_APP_KEY
  const douyinSecret = process.env.YANGMAO_DOUYIN_APP_SECRET
  const douyinToken = process.env.YANGMAO_DOUYIN_ACCESS_TOKEN
  app.post('/api/douyin/preview', async (req, reply) => {
    const { url } = z.object({ url: z.string().trim().max(4096) }).parse(req.body)
    const link = douyinLink(url)
    if (!link) return reply.code(400).send({ error: '请粘贴含商品编号的抖音商城官方商品链接' })
    const result = (
      status: DouyinPreview['status'],
      quote: DouyinPreview['quote'] = null,
    ): DouyinPreview => ({ ...link, status, quote, checked: Date.now() })
    if (!douyinKey || !douyinSecret || !douyinToken) return result('unconfigured')
    if (douyinBusy || Date.now() < nextDouyin)
      return reply.code(429).send({ error: '刚发起过查询，请稍后再试' })
    nextDouyin = Date.now() + 2000
    douyinBusy = true
    try {
      const quote = await lookupDouyin(
        { key: douyinKey, secret: douyinSecret, token: douyinToken },
        link.id,
        options.douyinRequest,
      )
      return result(quote ? 'quoted' : 'no-match', quote)
    } catch {
      nextDouyin = Date.now() + 60000
      return result('unavailable')
    } finally {
      douyinBusy = false
    }
  })
  app.post('/api/dewu/preview', async (req, reply) => {
    const { url } = z.object({ url: z.string().trim().max(4096) }).parse(req.body)
    if (dewuBusy || Date.now() < nextDewu) return reply.code(429).send({ error: '刚发起过读取，请稍后再试' })
    dewuBusy = true
    nextDewu = Date.now() + 2000
    try {
      return await inspectDewu(url, options.dewuRequest)
    } catch (e) {
      const message = (e as Error).message
      return reply
        .code(422)
        .send({ error: /^(得物|请粘贴|分享链接)/.test(message) ? message : '得物页面暂时无法读取' })
    } finally {
      dewuBusy = false
    }
  })
  app.post('/api/locate/:id', async (req, reply) => {
    const id = z.object({ id: z.string().regex(offerIdPattern) }).parse(req.params).id
    const item = store.get(id)
    if (!item?.buy) return reply.code(404).send({ error: '这条优惠没有可解析的商城入口' })
    const now = Date.now()
    for (const [key, until] of recent) if (until <= now) recent.delete(key)
    if (locating || recent.has(id) || recent.size >= 6)
      return reply.code(429).send({ error: '正在定位或刚刚尝试过，请稍后再试' })
    recent.set(id, now + 60000)
    locating = true
    try {
      const url = await locate(item, fetch, taobao)
      if (url) return { url }
      return reply.code(422).send({ error: '未定位到同平台的商品，请从原文或商城手动打开' })
    } catch {
      return reply.code(503).send({ error: '商城中转暂时不可用，请稍后尝试' })
    } finally {
      locating = false
    }
  })
  const amount = z.number().int().positive().max(999999999)
  const money = z.number().int().min(0).max(999999999)
  const text = z.string().trim().min(1).max(60)
  app.get('/api/checks/:id', async (req) => store.checks(z.object({ id: text }).parse(req.params).id))
  app.delete('/api/checks/:id/watch', async (req) => {
    store.clearCheckoutWatch(z.object({ id: text }).parse(req.params).id)
    return { ok: true }
  })
  app.post('/api/checks', async (req, reply) => {
    const data = z
      .object({
        shop: text,
        variant: text,
        region: text.max(30),
        quantity: z.number().int().min(1).max(9999),
        account: z.uuid(),
        deal: text,
        product: z.string().max(2048),
        subtotal: amount,
        discount: money,
        freight: money,
        extra: money,
        due: money,
        checkoutObserved: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional(),
        pinCheckout: z.boolean().optional(),
      })
      .parse(req.body)
    const { accounts, tracking } = store.state()
    const match = tracking.find((t) => t.id === data.deal && t.product === data.product)
    const platform = store.get(data.deal)?.platform
    if (!match || !accounts.some((a) => a.id === data.account && a.platform === platform && !a.paused))
      return reply.code(409).send({ error: '请核对关注的商品和对应账号' })
    const product = destination(data.product, platform)
    if (!product || !audit(data)?.match) return reply.code(400).send({ error: '商品或金额校验未通过' })
    const { checkoutObserved, pinCheckout, ...statement } = data
    const now = Date.now()
    if (checkoutObserved !== undefined && checkoutObserved > now)
      return reply.code(400).send({ error: '结算核对时间不能晚于当前时间' })
    if (
      pinCheckout &&
      (!match.target || !checkoutObserved || now - checkoutObserved > store.readConfig().interval * 60000)
    )
      return reply.code(409).send({ error: '请先保存目标价，并用当前的结算明细设定提醒条件' })
    const evidence = checkoutObserved
      ? { source: 'confirmed-checkout' as const, observed: checkoutObserved }
      : undefined
    const notice = store.checkStatement({ ...statement, product }, evidence, pinCheckout)
    if (notice && store.readConfig().windows) {
      try {
        await notifyWindows(1)
      } catch {
        store.notify('桌面通知未发送', '结算复核提醒已写入站内消息，请检查 Windows 通知权限。', data.deal)
      }
    }
    return store.checks(data.deal)
  })
  const numericId = (params: unknown) => z.object({ id: z.coerce.number().positive().int() }).parse(params).id
  app.post('/api/entries', async (req, reply) => {
    const entry = z
      .object({
        platform: z.enum([...platformBatches.flat(), '其他']),
        kind: z.enum(entryKinds),
        label: z.string().trim().min(1).max(60),
        requested: amount,
        settled: amount.nullable(),
        settledAt: z.number().int().nonnegative().optional(),
        account: z.uuid().optional(),
        category: z.enum(categories).optional(),
        expires: z.number().int().positive().optional(),
      })
      .parse(req.body)
    if (entry.settled && entry.settled > entry.requested)
      return reply.code(400).send({ error: '实收超过登记金额' })
    if (entry.settledAt !== undefined && (entry.settled === null || entry.settledAt > Date.now()))
      return reply.code(400).send({ error: '请填写有效的兑现时间' })
    if (
      entry.account &&
      !store.state().accounts.some((a) => a.id === entry.account && a.platform === entry.platform)
    )
      return reply.code(400).send({ error: '请选择该平台的本机账号' })
    if (
      entry.expires &&
      (entry.kind !== '优惠券' ||
        entry.settled !== null ||
        entry.expires <= Date.now() ||
        entry.expires > Date.now() + 366 * 86400000)
    )
      return reply.code(400).send({ error: '仅可为未使用优惠券登记未来一年内的到期时间' })
    const added = store.addEntry({
      ...entry,
      account: entry.account ?? null,
      category: entry.category ?? null,
      settledAt: entry.settled === null ? null : (entry.settledAt ?? Date.now()),
    })
    if (!added) return reply.code(409).send({ error: '该账号的同类记录已存在，请检查是否重复' })
    arm()
    return { ok: true }
  })
  app.put('/api/entries/:id', async (req, reply) => {
    const { settled, settledAt = Date.now() } = z
      .object({ settled: amount, settledAt: z.number().int().nonnegative().optional() })
      .parse(req.body)
    if (settledAt > Date.now()) return reply.code(400).send({ error: '兑现时间不能晚于当前时间' })
    if (!store.settle(numericId(req.params), settled, settledAt))
      return reply.code(400).send({ error: '实收超过登记金额或记录已经结算' })
    arm()
    return { ok: true }
  })
  app.post('/api/entries/:id/void', async (req, reply) => {
    if (!store.voidEntry(numericId(req.params))) return reply.code(409).send({ error: '记录已撤销或不存在' })
    arm()
    return { ok: true }
  })
  app.delete('/api/entries/:id', async (req) => {
    store.removeEntry(numericId(req.params))
    arm()
    return { ok: true }
  })
  app.get('/api/price-protection', async () => store.protectionCases())
  app.post('/api/price-protection', async (req, reply) => {
    const order = z
      .object({
        account: z.uuid(),
        reference: text.max(40),
        paid: amount,
        expires: z.number().int().positive(),
      })
      .parse(req.body)
    const account = store.account(order.account)
    const now = Date.now()
    if (!account || account.platform !== '京东' || account.paused)
      return reply.code(400).send({ error: '请选择启用的京东账号' })
    if (order.expires <= now || order.expires > now + 366 * 86400000)
      return reply.code(400).send({ error: '请输入平台显示的有效价保截止时间' })
    if (!store.addProtectionCase(order))
      return reply.code(409).send({ error: '该账号已有相同的本机订单别名' })
    return { ok: true }
  })
  app.post('/api/price-protection/:id/attempts', async (req, reply) => {
    const { difference, allowAdditional } = z
      .object({ difference: amount, allowAdditional: z.boolean(), checked: z.literal(true) })
      .parse(req.body)
    const result = store.recordProtectionRequest(numericId(req.params), difference, allowAdditional)
    return 'error' in result ? reply.code(409).send(result) : result
  })
  app.post('/api/price-protection/attempts/:id/result', async (req, reply) => {
    const { outcome, received } = z
      .object({ outcome: z.enum(protectionOutcome), received: money, checked: z.literal(true) })
      .parse(req.body)
    if ((outcome === '驳回' && received !== 0) || (outcome !== '驳回' && received === 0))
      return reply.code(400).send({ error: '请选择与实际到账情况一致的结果' })
    const result = store.settleProtectionRequest(numericId(req.params), outcome, received)
    return 'error' in result ? reply.code(409).send(result) : result
  })
  app.post('/api/alarms', async (req, reply) => {
    const { deal, due } = z.object({ deal: z.string(), due: z.number().int().positive() }).parse(req.body)
    if (!store.get(deal) || due <= Date.now() || due > Date.now() + 366 * 86400000)
      return reply.code(400).send({ error: '选择有效商品及未来一年内的时间' })
    store.setAlarm(deal, due)
    arm()
    return { ok: true }
  })
  app.delete('/api/alarms/:deal', async (req) => {
    store.cancelAlarm(z.object({ deal: z.string() }).parse(req.params).deal)
    arm()
    return { ok: true }
  })
  const alarmDeal = (params: unknown) => z.object({ deal: z.string().min(1).max(60) }).parse(params).deal
  app.get('/api/purchases/:deal', async (req) => purchase.status(alarmDeal(req.params)))
  app.post('/api/purchases/:deal/prepare', async (req, reply) => {
    const { receipt } = z
      .object({ receipt: z.number().positive().int(), stockConfirmed: z.literal(true) })
      .parse(req.body)
    const result = purchase.prepare(alarmDeal(req.params), receipt)
    return 'error' in result ? reply.code(409).send(result) : result
  })
  app.post('/api/purchases/:deal/confirm', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body)
    const result = await purchase.confirm(alarmDeal(req.params), id)
    return 'error' in result ? reply.code(409).send(result) : result
  })
  app.post('/api/purchases/:deal/cancel', async (req, reply) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.body)
    if (!purchase.cancel(alarmDeal(req.params), id))
      return reply.code(409).send({ error: '该确认已处理或已更换' })
    return { ok: true }
  })
  app.post('/api/accounts', async (req, reply) => {
    const input = z
      .object({
        platform: z.enum(platforms),
        name: z.string().trim().min(1).max(30),
        group: z.string().trim().max(20),
      })
      .parse(req.body)
    if (!store.addAccount(input)) return reply.code(409).send({ error: '该平台已存在相同别名' })
    return { ok: true }
  })
  const accountId = (params: unknown) => z.object({ id: z.uuid() }).parse(params).id
  app.get('/api/accounts/:id/screenshots', async (req, reply) => {
    const account = accountId(req.params)
    if (!store.account(account)) return reply.code(404).send({ error: '账号不存在' })
    return screenshots?.list(account) ?? []
  })
  app.post('/api/accounts/:id/screenshots', { bodyLimit: screenshotLimit }, async (req, reply) => {
    const account = accountId(req.params)
    if (!store.account(account)) return reply.code(404).send({ error: '账号不存在' })
    const id = screenshots?.save(account, req.body)
    if (!id) return reply.code(400).send({ error: '请保存有效的 PNG 截图' })
    return reply.code(201).send({ id })
  })
  app.get('/api/accounts/:id/screenshots/:shot', async (req, reply) => {
    const { id, shot } = z.object({ id: z.uuid(), shot: z.uuid() }).parse(req.params)
    if (!store.account(id)) return reply.code(404).send({ error: '账号不存在' })
    const bytes = screenshots?.read(id, shot)
    if (!bytes) return reply.code(404).send({ error: '截图已过期或删除' })
    return reply.type('image/png').header('Cross-Origin-Resource-Policy', 'same-origin').send(bytes)
  })
  app.delete('/api/accounts/:id/screenshots', async (req, reply) => {
    const account = accountId(req.params)
    if (!store.account(account)) return reply.code(404).send({ error: '账号不存在' })
    return { removed: screenshots?.clear(account) ?? 0 }
  })
  app.delete('/api/screenshots', async () => ({ removed: screenshots?.clear() ?? 0 }))
  const checking = new Set<string>()
  app.post('/api/accounts/:id/verify', async (req, reply) => {
    const id = accountId(req.params)
    const account = store.account(id)
    if (!account || account.paused) return reply.code(409).send({ error: '账号已暂停或已移除' })
    if (!taobaoCheck || !identityAvailable(account))
      return reply.code(503).send({ error: '此账号的开放平台授权尚未配置' })
    if (checking.has(id) || checking.size >= 2) return reply.code(429).send({ error: '正在复核，请稍后重试' })
    checking.add(id)
    try {
      const state = await taobaoCheck(sessions[id]).catch(() => 'unavailable' as const)
      const result = { state, checked: Date.now() }
      if (!store.recordIdentity(id, result)) return reply.code(409).send({ error: '账号状态已变化' })
      return result
    } finally {
      checking.delete(id)
    }
  })
  app.put('/api/accounts/:id', async (req, reply) => {
    if (!store.pauseAccount(accountId(req.params), z.object({ paused: z.boolean() }).parse(req.body).paused))
      return reply.code(404).send({ error: '账号不存在' })
    return { ok: true }
  })
  app.delete('/api/accounts/:id', async (req, reply) => {
    if (!store.removeAccount(accountId(req.params))) return reply.code(404).send({ error: '账号不存在' })
    return { ok: true }
  })
  app.post('/api/accounts/:id/open', async (req, reply) => {
    const id = accountId(req.params)
    const a = store.state().accounts.find((x) => x.id === id)
    if (!a || a.paused) return reply.code(409).send({ error: '账号已暂停或已移除' })
    const { deal, service } = z
      .object({ deal: text.optional(), service: z.enum(['coupon-wallet', 'price-protection']).optional() })
      .parse(req.body ?? {})
    if (service && (deal || a.platform !== '京东'))
      return reply.code(400).send({ error: '请选择京东账号的独立服务入口' })
    let product: string | undefined
    if (service) {
      product =
        service === 'coupon-wallet' ? 'https://quan.jd.com/user_quan.action' : 'https://pcsitepp-fm.jd.com/'
    } else if (deal) {
      const watch = store.state().tracking.find((t) => t.id === deal)
      product = watch?.product ? (destination(watch.product, a.platform) ?? undefined) : undefined
      if (!product || store.get(deal)?.platform !== a.platform)
        return reply.code(409).send({ error: '此账号与关注商品不属于同一平台' })
    }
    try {
      await openAccount(a, dirname(file), product)
      return { ok: true }
    } catch {
      return reply.code(503).send({ error: '无法启动浏览器，请检查本机 Chrome 或 Edge' })
    }
  })
  app.post('/api/notices/windows', async (_req, reply) => {
    try {
      await notifyWindows(1)
      return { ok: true }
    } catch {
      return reply.code(503).send({ error: '未能发送 Windows 通知，请检查系统设置' })
    }
  })
  app.post('/api/sync', async (_req, reply) => {
    try {
      resumeCloudWatch()
      return await sync()
    } catch {
      return reply.code(503).send({ error: '未能同步，请检查私有隧道与采集服务' })
    }
  })
  const cloudWatchId = z.object({ id: z.string().regex(publicWatchIdPattern) })
  app.get('/api/tracking/cloud', async () =>
    store
      .cloudWatchRows()
      .filter((row) => !row.desired)
      .map((row) => ({ id: row.id, error: row.error })),
  )
  app.get('/api/tracking/:id/cloud', async (req) => cloudWatch.status(cloudWatchId.parse(req.params).id))
  app.put('/api/tracking/:id/cloud', async (req, reply) => {
    const { id } = cloudWatchId.parse(req.params)
    if (!store.watching(id) || store.get(id)?.source !== '苏宁易购')
      return reply.code(404).send({ error: '请先关注苏宁易购的公开商品' })
    const active = store.cloudWatchRows().filter((row) => row.desired)
    if (active.length >= publicWatchLimit && !active.some((row) => row.id === id))
      return reply.code(409).send({ error: '云端追踪已达到数量上限' })
    store.setCloudWatch(id, true)
    resumeCloudWatch()
    return cloudWatch.status(id)
  })
  app.delete('/api/tracking/:id/cloud', async (req) => {
    const { id } = cloudWatchId.parse(req.params)
    store.setCloudWatch(id, false)
    resumeCloudWatch()
    return cloudWatch.status(id)
  })
  app.get('/api/history/:id', async (req) => store.history(z.object({ id: z.string() }).parse(req.params).id))
  app.post('/api/review/:id', async (req, reply) => {
    const id = z.object({ id: z.string().regex(offerIdPattern) }).parse(req.params).id
    if (!store.watching(id)) return reply.code(404).send({ error: '请先关注这条优惠' })
    if (!(await jobs.review(id)))
      return reply.code(409).send({ error: '未获取新报价。请查看上次检查结果，稍后再试' })
    return { ok: true }
  })
  app.put('/api/tracking', async (req, reply) => {
    const body = z
      .object({
        id: z.string(),
        target: z.number().int().positive().max(999999999).nullable(),
        product: z.string().max(2048).nullable(),
        verify: z
          .union([
            z.literal(false),
            z.object({ title: z.string().max(160), buy: z.string().max(10000).nullable() }),
          ])
          .optional(),
      })
      .parse(req.body)
    const item = store.get(body.id)
    if (!item) return reply.code(404).send({ error: '未找到此条优惠' })
    if (isTicketSource(item.source) && body.target !== null)
      return reply.code(400).send({ error: '演出公开票价可关注，目标价需按具体场次与票档确认' })
    const product = body.product
      ? productLink(body.product)
      : isOfficialStore(item.source)
        ? productLink(item.url)
        : null
    if (
      body.product &&
      (!product ||
        (platforms.some((platform) => platform === item.platform) && product.platform !== item.platform))
    )
      return reply.code(400).send({ error: '请填写同平台的 HTTPS 商品详情链接' })
    if (isOfficialStore(item.source) && product && !sameProduct(item.url, product.url))
      return reply.code(400).send({ error: '请保留这条商城报价对应的商品和规格链接' })
    if (body.verify && (!product || !canVerifyProduct(item, product.url)))
      return reply.code(400).send({ error: '请填写含明确商品规格的同平台链接，再确认商品匹配' })
    if (body.verify && (body.verify.title !== item.title || body.verify.buy !== item.buy))
      return reply.code(409).send({ error: '来源的商品标题或推广入口已变化，请刷新后重新核对' })
    store.save(
      body.id,
      body.target,
      product?.url || null,
      body.verify === undefined ? undefined : !!body.verify,
    )
    if (!options.fetcher && !store.reviewTime(body.id)) void jobs.review(body.id)
    return { ok: true }
  })
  app.delete('/api/tracking/:id', async (req) => {
    store.remove(z.object({ id: z.string() }).parse(req.params).id)
    resumeCloudWatch()
    return { ok: true }
  })
  app.put('/api/config', async (req) => {
    const config = z
      .object({
        interval: z.number().int().min(10).max(1440),
        auto: z.boolean(),
        desktop: z.boolean(),
        cloud: z.boolean().optional(),
        keywords: z.array(z.string().trim().min(1).max(48)).max(30).optional(),
        priceHints: z.boolean().optional(),
        windows: z.boolean().optional(),
      })
      .parse(req.body)
    store.configure(config)
    jobs.schedule()
    return config
  })
  app.post('/api/notices/test', async () =>
    store.notify('通知测试', '本地消息中心已就绪。此消息不会计入降价或省钱记录。'),
  )
  const noticeChannel = z.object({ channel: z.enum(notificationChannels) })
  app.get('/api/notices/:channel', async (req): Promise<WebhookStatus> => {
    const { channel } = noticeChannel.parse(req.params)
    return { state: channels[channel].state, deliveries: store.noticeOutbox(channel).recent() }
  })
  app.post('/api/notices/:channel/test', async (req, reply) => {
    const { channel } = noticeChannel.parse(req.params)
    const label = channelLabels[channel]
    if (!channels[channel].target) return reply.code(503).send({ error: label + ' 尚未正确配置' })
    if (
      store
        .noticeOutbox(channel)
        .recent()
        .some((row) => row.event === 'test' && Date.now() - row.time < 15000)
    )
      return reply.code(429).send({ error: '刚发送过测试消息，请稍后再试' })
    store.notify(label + ' 测试', '测试消息已加入 ' + label + ' 发送队列。', null, 'test', channel)
    return { ok: true }
  })
  app.post('/api/notices/:channel/:id/retry', async (req, reply) => {
    const { id, channel } = noticeChannel.extend({ id: z.uuid() }).parse(req.params)
    if (!channels[channel].target || !store.noticeOutbox(channel).retry(id, Date.now()))
      return reply.code(409).send({ error: '这条消息当前无法重试' })
    return { ok: true }
  })
  app.post('/api/notices/seen', async () => {
    store.seen()
    return { ok: true }
  })
  const assets = options.assets || resolve('dist/web')
  if (!options.dev && existsSync(assets)) app.register(staticFiles, { root: assets })
  return { app, jobs, store }
}
