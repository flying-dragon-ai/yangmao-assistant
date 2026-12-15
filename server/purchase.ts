import { randomUUID } from 'node:crypto'
import { sameProduct } from '../src/check.ts'
import {
  checkoutWindow,
  confirmationWindow,
  purchaseWindow,
  type PurchaseOffer,
  type PurchaseReview,
  type PurchaseState,
} from '../src/purchase.ts'
import { destination } from './resolve.ts'
import type { Store } from './store.ts'
import type { openProfile } from './windows.ts'

function sameOffer(current: PurchaseOffer | null, original: PurchaseOffer) {
  return (
    current !== null &&
    current.receipt.id === original.receipt.id &&
    current.title === original.title &&
    current.platform === original.platform &&
    current.target === original.target &&
    current.accountName === original.accountName
  )
}

export function purchases(store: Store, launch: typeof openProfile, directory: string, clock = Date.now) {
  function status(deal: string): PurchaseState {
    const alarm = store.alarm(deal)
    const review = store.purchaseReview(deal)
    const unavailable = (message: string) => ({ candidate: null, review, message })
    const now = clock()
    if (!alarm || alarm.state !== 'sent') return unavailable('开抢提醒送达后可以核对购买条件')
    if (now >= alarm.due + purchaseWindow) return unavailable('此次开抢复核已超时')
    const tracking = store.trackedPurchase(deal)
    const item = store.get(deal)
    if (!tracking?.product || !item) return unavailable('请先关注并绑定原商品')
    const receipt = store
      .checks(deal)
      .filter((record) => {
        const observed = record.evidence?.observed
        return (
          observed !== undefined &&
          observed >= alarm.due &&
          observed <= now &&
          sameProduct(record.product, tracking.product!)
        )
      })
      .sort((a, b) => b.evidence!.observed - a.evidence!.observed || b.id - a.id)[0]
    if (!receipt || now - receipt.evidence!.observed >= checkoutWindow)
      return unavailable('请在商品详情登记开抢后核对的结算明细，记录须在最近五分钟内')
    if (tracking.target !== null && receipt.due > tracking.target)
      return unavailable('平台应付金额高于当前目标价')
    const account = store.account(receipt.account)
    if (!account || account.paused || account.platform !== item.platform)
      return unavailable('本次结算关联的账号不可用')
    const candidate = {
      receipt,
      title: item.title,
      platform: item.platform,
      accountName: account.name,
      target: tracking.target,
    }
    const message =
      review?.status === 'awaiting' && (review.expires <= now || !sameOffer(candidate, review.offer))
        ? '结算条件有变化或确认已过期，请重新核对库存'
        : '请在商城核对当前库存和所用账号'
    return { candidate, review, message }
  }

  function prepare(deal: string, receiptId: number) {
    const current = status(deal)
    if (current.review && current.review.status !== 'awaiting') return { error: '此次提醒已结束' } as const
    if (current.candidate?.receipt.id !== receiptId)
      return { error: current.candidate ? '结算记录已变化，请重新核对后提交' : current.message } as const
    const alarm = store.alarm(deal)
    const now = clock()
    const review: PurchaseReview = {
      id: randomUUID(),
      deal,
      dueAt: alarm.due,
      expires: Math.min(
        now + confirmationWindow,
        alarm.due + purchaseWindow,
        current.candidate.receipt.evidence!.observed + checkoutWindow,
      ),
      offer: current.candidate,
      status: 'awaiting',
    }
    if (!store.savePurchaseReview(review)) return { error: '此次提醒已结束' } as const
    return { review } as const
  }

  async function confirm(deal: string, id: string) {
    const { candidate, review } = status(deal)
    if (!review || review.id !== id || review.status !== 'awaiting')
      return { error: '该确认已处理，或当前显示的是旧记录' } as const
    if (review.expires <= clock() || !sameOffer(candidate, review.offer))
      return { error: '购买条件已变更或确认已过期，请重新复核' } as const
    const account = store.account(review.offer.receipt.account)
    const url = destination(review.offer.receipt.product, review.offer.platform)
    if (!account || account.paused || !url) return { error: '账号或商品链接不可用' } as const
    if (!store.transitionPurchaseReview(id, 'awaiting', 'opening')) return { error: '该确认已处理' } as const
    try {
      await launch(account, directory, url)
    } catch {
      store.transitionPurchaseReview(id, 'opening', 'failed')
      return { error: '商城窗口启动失败，请在自己的平台页面核对' } as const
    }
    store.transitionPurchaseReview(id, 'opening', 'opened')
    return { ok: true } as const
  }
  return {
    status,
    prepare,
    confirm,
    cancel: (deal: string, id: string) => {
      if (store.purchaseReview(deal)?.id !== id) return false
      return !!store.transitionPurchaseReview(id, 'awaiting', 'cancelled')
    },
  }
}
