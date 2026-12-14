import { readFile, writeFile } from 'node:fs/promises'

const output = new URL('./dist/static/', import.meta.url)

// Only simple, unique page names can become files next to the Vite assets.
export function validatePages(pages) {
  const seen = new Set()
  for (const { file } of pages) {
    if (typeof file !== 'string' || !/^[a-z0-9][a-z0-9-]*\.html$/.test(file))
      throw new Error('Invalid static page name: ' + file)
    if (seen.has(file)) throw new Error('Duplicate static page: ' + file)
    seen.add(file)
  }
  if (!seen.has('index.html')) throw new Error('Missing index.html page')
}

export async function generate(pages) {
  validatePages(pages)
  const shell = await readFile(new URL('index.html', output), 'utf8')
  const parts = shell.split('<!--page-->')
  if (parts.length !== 2) throw new Error('Expected one page slot in the static shell')
  const generated = []
  for (const { file, render } of pages) {
    const chunks = [parts[0]]
    for await (const section of render()) chunks.push(section)
    chunks.push(parts[1])
    generated.push({ file, html: chunks.join('') })
  }
  for (const { file, html } of generated) {
    await writeFile(new URL(file, output), html, { flag: file === 'index.html' ? 'w' : 'wx' })
  }
  console.log('Generated static pages: ' + generated.map(({ file }) => file).join(', '))
}
