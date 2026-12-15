import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { readFileSync, writeFileSync } from 'node:fs'
await build({
  entryPoints: ['server/collector.ts'],
  platform: 'node',
  target: 'node24',
  bundle: true,
  format: 'cjs',
  outfile: 'dist/collector.cjs',
  logLevel: 'info',
  minify: true,
  legalComments: 'inline',
})
writeFileSync('dist/collector.cjs.gz', gzipSync(readFileSync('dist/collector.cjs'), { level: 9 }))
