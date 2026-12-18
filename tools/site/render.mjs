import { JSDOM } from 'jsdom'
import { Marked } from 'marked'

export const repo = 'https://github.com/ClarkPgOne/bingox'
const internal = 'https://docs.invalid/'
const allowed = new Set(
  'h1 h2 h3 h4 h5 h6 p br hr strong em del a code pre ul ol li blockquote table thead tbody tr th td'.split(
    ' ',
  ),
)
export const escape = (value) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const markdown = new Marked()
markdown.use({
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => escape(text),
  },
})

function href(source, raw, files, ref) {
  if (!raw || raw.startsWith('//') || raw.includes('\\')) return null
  let url
  try {
    url = new URL(raw, internal + source)
  } catch {
    return null
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
  if (url.origin + '/' !== internal) return url.href
  const name = url.pathname.slice(1)
  const page = files.get(name)
  if (page) return './' + page + url.search + url.hash
  if (name === 'llms.txt') return './llms.txt'
  if (name === 'LICENSE') return './LICENSE.txt'
  if (name.endsWith('.md')) throw new Error('Missing page in ' + source + ': ' + name)
  if (name === 'examples/playground/grid.html') return './playground/grid.html'
  if (name === 'examples/playground/index.html') return './playground/'
  const path = ['benchmarks', 'tests'].includes(name) ? '/tree/' : '/blob/'
  return repo + path + ref + '/' + name + url.hash
}

export function render(body, source, files, ref = 'main') {
  // Parse in an inert template, then serialize only approved markup and generated attributes.
  const fragment = JSDOM.fragment(markdown.parse(body))
  const contents = []
  const ids = new Set(['content'])
  function serialize(node) {
    if (node.nodeType === 3) return escape(node.textContent)
    const tag = node.localName
    if (!allowed.has(tag)) return ''
    if (tag === 'br' || tag === 'hr') return '<' + tag + '>'
    const inner = Array.from(node.childNodes, serialize).join('')
    let attributes = ''
    if (tag === 'a') {
      const target = href(source, node.getAttribute('href'), files, ref)
      if (!target) return inner
      attributes = ' href="' + escape(target) + '"'
    }
    if (/^h[1-6]$/.test(tag)) {
      const title = node.textContent.trim()
      const slug =
        title
          .toLowerCase()
          .replace(/[^a-z0-9_ -]/g, '')
          .replaceAll(' ', '-') || 'section'
      let id = slug
      for (let i = 1; ids.has(id); i++) id = slug + '-' + i
      ids.add(id)
      attributes = ' id="' + id + '"'
      if (tag === 'h2') contents.push('<a href="#' + id + '">' + escape(title) + '</a>')
    }
    const result = '<' + tag + attributes + '>' + inner + '</' + tag + '>'
    if (tag === 'table') return '<div class="matrix" tabindex="0">' + result + '</div>'
    if (tag === 'pre') return '<div class="snippet" tabindex="0">' + result + '</div>'
    return result
  }
  return {
    title: fragment.querySelector('h1')?.textContent ?? source,
    contents,
    html: Array.from(fragment.childNodes, serialize).join(''),
  }
}
