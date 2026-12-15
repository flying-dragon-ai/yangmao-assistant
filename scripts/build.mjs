import { build } from 'esbuild'
await build({
  entryPoints: ['server/start.ts'],
  platform: 'node',
  target: 'node24',
  bundle: true,
  format: 'cjs',
  outfile: 'dist/server.cjs',
  logLevel: 'info',
  minify: true,
  legalComments: 'linked',
})
