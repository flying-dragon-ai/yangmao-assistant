import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Account } from '../src/model.ts'

const official = {
  京东: 'https://www.jd.com/',
  淘宝: 'https://www.taobao.com/',
  天猫: 'https://www.tmall.com/',
  拼多多: 'https://mobile.yangkeduo.com/',
  小米商城: 'https://www.mi.com/shop',
  华为商城: 'https://www.vmall.com/index.html',
  当当: 'https://book.dangdang.com/',
  苏宁易购: 'https://www.suning.com/',
  唯品会: 'https://www.vip.com/',
  得物: 'https://www.dewu.com/',
  抖音商城: 'https://www.douyin.com/',
  小红书: 'https://www.xiaohongshu.com/',
}
export function withoutServiceCredentials() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.toUpperCase().startsWith('YANGMAO_')),
  )
}
export function browserPath() {
  for (const root of [process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env['ProgramFiles(x86)']]) {
    if (!root) continue
    for (const name of ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe']) {
      const exe = join(root, name)
      if (existsSync(exe)) return exe
    }
  }
}
export async function openProfile(account: Account, root: string, product?: string) {
  const browser = browserPath()
  if (!browser || !Object.hasOwn(official, account.platform) || !/^[-0-9a-f]{36}$/.test(account.id))
    throw Error('缺少支持的本机浏览器')
  const location = resolve(root, 'profiles', account.id)
  await new Promise<void>((done, fail) => {
    const child = spawn(
      browser,
      [
        '--user-data-dir=' + location,
        '--no-first-run',
        '--no-default-browser-check',
        '--new-window',
        product ?? official[account.platform],
      ],
      { stdio: 'ignore', detached: true, env: withoutServiceCredentials() },
    )
    child.once('error', fail)
    child.once('spawn', () => {
      child.unref()
      done()
    })
  })
}
// The command is constant. Only the number of new notifications goes to Windows.
export async function notifyWindows(count: number) {
  if (process.platform !== 'win32' || !Number.isSafeInteger(count) || count < 1)
    throw Error('需要 Windows 桌面')
  const ps = join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
  const script = `$ErrorActionPreference="Stop"
 [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime] > $null
 [Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType=WindowsRuntime] > $null
 [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime] > $null
 $xml=New-Object Windows.Data.Xml.Dom.XmlDocument
 $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>羊毛助手</text><text>有 ${count} 条新消息，打开消息中心查看。</text></binding></visual></toast>')
 $notifier=[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Microsoft.Windows.PowerShell')
 if ([string]$notifier.Setting -ne 'Enabled') { throw 'notifications disabled' }
 $notifier.Show([Windows.UI.Notifications.ToastNotification]::new($xml))`
  return new Promise<void>((done, fail) => {
    execFile(
      ps,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 8000, env: withoutServiceCredentials() },
      (err) => (err ? fail(err) : done()),
    )
  })
}
