import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import { escape, render, repo } from '../tools/site/render.mjs'

const output = resolve('dist/site')
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const groups = [
  [
    'Start',
    [
      'index',
      'getting-started',
      'guide',
      'communication',
      'errors',
      'automatic',
      'interactive-state',
      'deep',
      'router',
      'forms',
    ],
  ],
  ['Build', ['server', 'static', 'embedding', 'frame', 'form-grid', 'mobile']],
  [
    'Inspect',
    ['debug', 'communication-debug', 'devtools', 'editor', 'diagnostics', 'architecture'],
  ],
  [
    'Benchmarks',
    [
      'v11-benchmarks',
      'v1-benchmarks',
      'performance-checks',
      'performance',
      'complex-performance',
      'browser-performance',
    ],
  ],
  ['Project', ['release', 'changelog', 'roadmap', 'contributing', 'security', 'site']],
]
const labels = {
  index: 'Overview',
  'getting-started': 'Getting started',
  guide: 'Components and APIs',
  deep: 'Deep state',
  frame: 'Frame scheduling',
  embedding: 'HTML, React and Vue',
  'form-grid': 'Dense forms',
  mobile: 'Mobile checks',
  debug: 'Trace updates',
  devtools: 'DevTools',
  editor: 'VS Code snippets',
  architecture: 'Architecture',
  'v11-benchmarks': 'Bingo · 5331c59',
  'v1-benchmarks': 'Bingo · 5bedd36',
  performance: 'List rendering',
  'complex-performance': 'Complex workloads',
  'browser-performance': 'Browser comparisons',
  contributing: 'Contributing',
  security: 'Security',
  release: 'Release notes',
  changelog: 'Changelog',
  roadmap: 'Roadmap',
  site: 'Documentation site',
}
const sources = new Map([
  ['README.md', 'index.html'],
  ['CHANGELOG.md', 'changelog.html'],
  ['benchmarks/results/v1.1.0/report.md', 'v11-benchmarks.html'],
  ['benchmarks/results/v1.0.0/report.md', 'v1-benchmarks.html'],
  ['CONTRIBUTING.md', 'contributing.html'],
  ['SECURITY.md', 'security.html'],
])
for (const file of (await readdir('docs')).sort()) {
  if (!file.endsWith('.md')) continue
  const slug = file.slice(0, -3)
  if (!/^[a-z0-9-]+$/.test(slug) || [...sources.values()].includes(slug + '.html'))
    throw new Error('Invalid or duplicate page: ' + file)
  if (!groups.some(([, names]) => names.includes(slug))) groups.at(-1)[1].push(slug)
  sources.set('docs/' + file, slug + '.html')
}
const pages = new Map()
for (const [source, file] of sources) {
  const page = render(await readFile(source, 'utf8'), source, sources)
  const slug = file.slice(0, -5)
  if (!Object.hasOwn(labels, slug)) labels[slug] = page.title
  pages.set(slug, { source, ...page })
}
const order = groups.flatMap(([, names]) => names)
for (const slug of order) {
  if (!pages.has(slug)) throw new Error('Unknown navigation page: ' + slug)
}
const link = (name, active) =>
  '<a href="./' +
  name +
  '.html"' +
  (name === active ? ' aria-current="page"' : '') +
  '>' +
  escape(labels[name]) +
  '</a>'

function documentFor(slug, { source, title, contents, html }) {
  const index = order.indexOf(slug)
  const nav = groups
    .map(
      ([label, names]) => '<h2>' + label + '</h2>' + names.map((name) => link(name, slug)).join(''),
    )
    .join('')
  const next = order[index + 1]
  const prev = order[index - 1]
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'">
  <title>${escape(title)} · BingoX Docs</title>
  <link rel="icon" href="./bingox.svg">
  <link rel="stylesheet" href="./site.css">
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header><div>
    <a class="brand" href="./index.html"><img src="./bingox.svg" alt="" width="29" height="29">BingoX <span>Docs</span></a>
    <small>v${escape(version)}</small>
    <a class="github" href="${repo}">GitHub</a>
    <a class="play" href="./playground/">Playground ↗</a>
  </div></header>
  <div class="layout">
    <nav aria-label="Documentation" class="side">${nav}</nav>
    <details><summary>Browse documentation</summary><nav aria-label="All topics">${nav}</nav></details>
    <main id="content">
      <article>${html}</article>
      <footer><a href="${repo}/blob/main/${source}">View source ↗</a></footer>
      <nav class="pager" aria-label="Adjacent topics">
        <div>${prev ? 'Previous' + link(prev) : ''}</div>
        <div>${next ? 'Next' + link(next) : ''}</div>
      </nav>
    </main>
    <nav aria-label="On this page" class="outline">${contents.length ? '<h2>On this page</h2>' + contents.join('') : ''}</nav>
  </div>
</body>
</html>\n`
}
await mkdir(output, { recursive: true })
await cp('llms.txt', output + '/llms.txt')
await cp('LICENSE', output + '/LICENSE.txt')
await cp('tools/site/site.css', output + '/site.css')
await cp('examples/playground/public/bingox.svg', output + '/bingox.svg')
for (const [slug, page] of pages)
  await writeFile(output + '/' + slug + '.html', documentFor(slug, page))
await build({
  root: resolve('examples/playground'),
  base: './',
  build: {
    outDir: output + '/playground',
    emptyOutDir: true,
    sourcemap: false,
  },
})
console.log('Built ' + pages.size + ' documentation pages and the playground in dist/site')
