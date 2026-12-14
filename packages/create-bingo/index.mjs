#!/usr/bin/env node
import { mkdir, writeFile, readFile, readdir, cp } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve, join, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const here = dirname(fileURLToPath(import.meta.url))
const entries = ['frame', 'server', 'island', 'hydrate', 'embed', 'debug', 'devtools']
const packages = resolve(here, '..')
const target = resolve(process.argv[2] || 'my-bingo-app')
const name = basename(target)
if (existsSync(target)) {
  console.error(
    'Bingo: The directory already exists. Choose a new directory. No files were changed.',
  )
  process.exit(1)
}
if (!/^[a-z0-9][a-z0-9._-]*$/.test(name)) {
  console.error(
    'Bingo: Use lowercase letters, numbers, periods, underscores or hyphens in the directory name.',
  )
  process.exit(1)
}
const json = async (path) => JSON.parse(await readFile(path, 'utf8'))
const workspace = await json(join(packages, '../package.json'))
const compiler = await json(join(packages, 'compiler/package.json'))
const manifest = (dir, data) =>
  writeFile(join(dir, 'package.json'), JSON.stringify(data, null, 2) + '\n')

await mkdir(target, { recursive: true })
await cp(join(here, 'template'), target, { recursive: true })
await writeFile(join(target, '.gitignore'), 'node_modules/\ndist/\n*.local\n')
await manifest(target, {
  name,
  private: true,
  type: 'module',
  scripts: { dev: 'vite', build: 'tsc --noEmit && vite build', preview: 'vite preview' },
  dependencies: {
    '@bingo/core': 'file:vendor/core',
    '@bingo/router': 'file:vendor/router',
    '@bingo/store': 'file:vendor/store',
  },
  devDependencies: {
    '@bingo/vite-plugin': 'file:vendor/vite-plugin',
    vite: workspace.devDependencies.vite,
    typescript: workspace.devDependencies.typescript,
  },
})

// A portable snapshot keeps the starter usable without a public package or a link to this repo.
for (const pkg of ['core', 'router', 'store', 'vite-plugin']) {
  const core = pkg === 'core'
  const store = pkg === 'store'
  const usesCore = store || pkg === 'router'
  const plugin = pkg === 'vite-plugin'
  const dir = join(target, 'vendor', pkg)
  const src = join(packages, pkg, 'dist')
  const babel = {
    '@babel/core': compiler.dependencies['@babel/core'],
    '@babel/types': compiler.dependencies['@babel/types'],
  }
  await build({
    entryPoints: [join(src, 'index.js')],
    bundle: !store,
    format: 'esm',
    platform: plugin ? 'node' : 'browser',
    target: 'es2022',
    // The router and store share the app's active effect, cleanup owner and flush queue.
    external: plugin ? Object.keys(babel) : pkg === 'router' ? ['@bingo/core'] : [],
    outfile: join(dir, 'index.js'),
  })
  if (core) await cp(join(packages, 'core/form.css'), join(dir, 'form.css'))
  if (core || store) {
    // Share the core owner and the store's canonical proxy cache across optional entries.
    const modules = core ? [...entries, 'row-key'] : ['deep', 'debug']
    await build({
      entryPoints: modules.map((name) => join(src, name + '.js')),
      bundle: false,
      format: 'esm',
      target: 'es2022',
      outdir: dir,
    })
  }
  await cp(join(packages, '../LICENSE'), join(dir, 'LICENSE'))
  await manifest(dir, {
    name: '@bingo/' + pkg,
    license: workspace.license,
    version: workspace.version,
    type: 'module',
    private: true,
    main: './index.js',
    types: core ? './core/index.d.ts' : './index.d.ts',
    sideEffects: core ? ['./form.css'] : false,
    ...(core || store
      ? {
          exports: {
            ...(core ? { './form.css': './form.css' } : {}),
            '.': { types: core ? './core/index.d.ts' : './index.d.ts', import: './index.js' },
            ...Object.fromEntries(
              (core ? entries : ['debug']).map((name) => [
                './' + name,
                { types: (core ? './core/' : './') + name + '.d.ts', import: './' + name + '.js' },
              ]),
            ),
          },
        }
      : {}),
    ...(usesCore ? { peerDependencies: { '@bingo/core': workspace.version } } : {}),
    ...(plugin ? { dependencies: babel, peerDependencies: { vite: '^7.0.0' } } : {}),
  })
  for (const module of core ? ['core', 'reactivity', 'scheduler', 'runtime-dom'] : [pkg]) {
    const out = core ? join(dir, module) : dir
    await mkdir(out, { recursive: true })
    const from = join(packages, module, 'dist')
    for (const file of await readdir(from)) {
      if (!file.endsWith('.d.ts')) continue
      let content = (await readFile(join(from, file), 'utf8')).replace(
        /\/\/# sourceMappingURL=.*/g,
        '',
      )
      // Only core embeds its internal packages. Router and store resolve the same core peer as JS.
      if (core) content = content.replace(/['"]@bingo\/([\w-]+)['"]/g, "'../$1/index.js'")
      await writeFile(join(out, file), content)
    }
  }
}
console.log(
  'Created a Bingo app in ' +
    target +
    '\n\n  cd ' +
    JSON.stringify(target) +
    '\n  npm install\n  npm run dev\n',
)
