export const screenshotLimit = 6 * 1024 * 1024
export const screenshotRetention = 7 * 86400000
export type AccountScreenshot = { id: string; created: number; expires: number }
