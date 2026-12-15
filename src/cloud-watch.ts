export const publicWatchIdPattern = /^s\d{10}-[1-9]\d{3,17}$/
export const publicWatchLimit = 20
export const publicWatchHeader = 'X-Yangmao-Public-Watch'
export const publicWatchPath = '/watch/v1/'

export type PublicWatchStatus = {
  state: 'off' | 'pending' | 'active' | 'removing'
  checked: number | null
  error: string | null
}
