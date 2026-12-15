import { cpSync, mkdirSync, mkdtempSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
mkdirSync('.local', { recursive: true })
const dir = mkdtempSync(resolve('.local/clean-'))
console.log('Testing', dir)
for (const a of [
  '.gitignore',
  '.prettierrc',
  'src',
  'server',
  'scripts',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'index.html',
  'public',
  'tsconfig.json',
  'vite.config.ts',
  'tests',
  'eslint.config.js',
  'THIRD_PARTY.md',
  'launcher',
]) {
  cpSync(a, dir + '/' + a, { recursive: true })
}
for (const cmd of ['pnpm install --offline --frozen-lockfile', 'pnpm build']) {
  const result = spawnSync(cmd, { cwd: dir, shell: true, stdio: 'inherit', windowsHide: true })
  if (result.status !== 0) process.exit(result.status || 1)
}
