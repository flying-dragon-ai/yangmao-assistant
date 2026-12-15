export type Campaign = {
  url: string
  title: string
  summary: string
  start: string
  end: string | null
  coverage: string
  entry: string
}

export type CampaignSnapshot = {
  checked: number | null
  campaigns: Campaign[]
  status: 'ready' | 'partial' | 'stale' | 'unavailable'
}
