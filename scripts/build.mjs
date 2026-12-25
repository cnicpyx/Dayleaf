import { build } from 'esbuild'
import { chmod, readFile } from 'node:fs/promises'
const license = await readFile('LICENSE', 'utf8')
await build({
  entryPoints: { main: 'src/node/main.ts', preload: 'src/node/preload.ts', dayleaf: 'src/node/cli.ts' },
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  banner: { js: '/*!\n' + license.trimEnd() + '\n*/' },
  external: ['electron'],
  outdir: 'out',
  logLevel: 'info',
})
await chmod('out/dayleaf.cjs', 0o755)
