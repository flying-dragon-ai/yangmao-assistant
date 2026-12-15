import { mkdir, copyFile, cp, writeFile, access } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('需要 Windows x64 构建机')
const dest = path.resolve('release', '羊毛助手')
for (const folder of ['data', 'logs', 'backups', 'runtime', 'dist'])
  await mkdir(path.join(dest, folder), { recursive: true })
try {
  await access(path.join(dest, 'data/active'))
  throw Error('请先停止便携版服务')
} catch (e) {
  if (e.code !== 'ENOENT') throw e
}
await cp('dist/web', path.join(dest, 'dist/web'), { recursive: true })
for (const file of ['dist/server.cjs', 'dist/server.cjs.LEGAL.txt', 'THIRD_PARTY.md'])
  await copyFile(file, path.join(dest, file))
await copyFile(process.execPath, path.join(dest, 'runtime/node.exe'))
const nodeLicense = path.resolve(path.dirname(process.execPath), 'LICENSE')
try {
  await copyFile(nodeLicense, path.join(dest, 'runtime/LICENSE'))
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  const url = 'https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE'
  const response = await fetch(url, { signal: AbortSignal.timeout(25000) })
  const license = await response.text()
  if (!response.ok || !license.includes('Node.js') || !license.includes('Permission is hereby granted'))
    throw Error('无法获取匹配版本的 Node 授权文件')
  await writeFile(path.join(dest, 'runtime/LICENSE'), license)
}
const exe = path.join(dest, '启动羊毛助手.exe')
execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w -H=windowsgui', '-o', exe, './launcher/main.go'], {
  stdio: 'inherit',
})
await copyFile(exe, path.join(dest, '停止羊毛助手.exe'))
await writeFile(
  path.join(dest, '使用说明.txt'),
  [
    '双击启动羊毛助手.exe 打开 http://127.0.0.1:3787 。关闭网页后服务继续运行。用停止羊毛助手.exe 结束服务。',
    '请完整解压到可写目录。不要同时运行两个副本。升级时请先停止服务。请勿分享含有账号目录和本机数据库的 data 目录。',
    '首次联网会获取公开优惠。来源报价可能有件数、会员、返现与运费条件。请以商城结算页为准。领券与价保需要手动办理，程序不会下单或付款。',
    '公开云端同步默认关闭。本机采集、关注和提醒不依赖云端。',
  ].join('\r\n'),
)
execFileSync('python', ['scripts/zip-win.py'], { stdio: 'inherit' })
console.log(dest)
