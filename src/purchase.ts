import type { Receipt } from './check'

export const purchaseWindow = 15 * 60_000
export const confirmationWindow = 3 * 60_000
export const checkoutWindow = 5 * 60_000

export type PurchaseOffer = {
  receipt: Receipt
  title: string
  platform: string
  accountName: string
  target: number | null
}

export type PurchaseReview = {
  id: string
  deal: string
  dueAt: number
  expires: number
  offer: PurchaseOffer
  status: 'awaiting' | 'opening' | 'opened' | 'cancelled' | 'failed'
}
export type PurchaseState = {
  candidate: PurchaseOffer | null
  review: PurchaseReview | null
  message: string
}
