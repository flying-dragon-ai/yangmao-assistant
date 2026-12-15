export const protectionOutcome = ['现金到账', '已收到返券', '已收到积分', '驳回'] as const
export type ProtectionOutcome = (typeof protectionOutcome)[number]
export type ProtectionRequest = {
  id: number
  caseId: number
  difference: number
  requested: number
  recorded: number
  outcome: ProtectionOutcome | null
  credited: number | null
  decided: number | null
}
export type ProtectionCase = {
  id: number
  account: string
  reference: string
  paid: number
  expires: number
  attempts: ProtectionRequest[]
}
