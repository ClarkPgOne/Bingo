import { onCleanup } from '@bingo/core'

const paths = {
  copy: 'M9 9h11v12H9z M5 15H3V3h12v2',
  check: 'm5 12 4 4L19 6',
  code: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  preview: 'M2.5 4.5h19v13h-19zM8 21h8M12 18v3',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0',
  moon: 'M20.6 14A9 9 0 0 1 10 3.4 9 9 0 1 0 20.6 14Z',
  reset: 'M3 11a9 9 0 1 1 2.5 7M3 4v7h7',
  pulse: 'M2 12h5l3-9 4 18 3-9h5',
  trash: 'M3 6h18m-16 0 1.5 15h11L19 6M9 6V3h6v3M10 10v7m4-7v7',
  terminal: 'm4 6 6 6-6 6m9 0h7',
  counter: 'M5 5h8M9 1v8m3 9h8M4 20 20 4',
  bind: 'M3 8h17l-4-4m5 12H4l4 4',
  cart: 'M2 3h3l3 13h11l3-9H6M10 20h.01M18 20h.01',
  list: 'm2 6 2 2 4-5m-6 14 2 2 4-5M12 6h10M12 17h10',
  folder: 'M2 5h8l2 3h10v11H2z',
  right: 'M4 12h16m-6-6 6 6-6 6',
  play: 'M6 4v16l14-8Z',
  file: 'M5 3h9l5 5v13H5ZM14 3v6h5M8 13h8m-8 4h6',
  arrow: 'm6 6 6 6-6 6m6-6h9',
  expand: 'M8 3H3v5m13-5h5v5M8 21H3v-5m18 0v5h-5',
  shrink: 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5',
}
export type IconName = keyof typeof paths
export function Icon(p: { name: IconName; size?: number }) {
  return (
    <svg
      width={p.size ?? 17}
      height={p.size ?? 17}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={paths[p.name]} />
    </svg>
  )
}

export function Copy(p: { text: string; label?: string; title?: string }) {
  let status = 'idle'
  let timer = 0
  onCleanup(() => window.clearTimeout(timer))
  async function copy() {
    try {
      await navigator.clipboard.writeText(p.text)
      status = 'done'
    } catch {
      status = 'error'
    }
    window.clearTimeout(timer)
    timer = window.setTimeout(() => (status = 'idle'), 1600)
  }
  return (
    <button
      class={p.label ? 'copy-command' : 'icon-button'}
      title={p.title ?? 'Copy code'}
      aria-label={p.title ?? 'Copy code'}
      onClick={copy}
    >
      {p.label && (
        <>
          <Icon name="terminal" />
          <code>{p.label}</code>
        </>
      )}
      <Icon name={status === 'done' ? 'check' : 'copy'} size={16} />
      {status !== 'idle' && (
        <span class="toast" role="status">
          {status === 'done' ? 'Copied' : 'Select the text to copy it'}
        </span>
      )}
    </button>
  )
}

// Render tokens as text nodes, including source that looks like HTML.
function tokens(line: string) {
  const painted: (string | Node)[] = []
  const pattern =
    /(\/\/.*$|'[^']*'|"[^"]*"|\b(?:import|export|from|default|function|return|let|const|if|else|type|for|of|true|false|new)\b|\b\d+\b|[a-zA-Z_$][\w$]*(?=\()|(?<=<\/?)[A-Za-z]+|(?:on[A-Z]|bind:)\w+|=>|\+\+|--|[+*=])/g
  let pos = 0
  for (const match of line.matchAll(pattern)) {
    const part = match[0],
      i = match.index!
    if (i > pos) painted.push(line.slice(pos, i))
    const name = part.startsWith('//')
      ? 'comment'
      : /^['"]/.test(part)
        ? 'str'
        : /^[0-9]/.test(part)
          ? 'num'
          : /[</]/.test(line[i - 1] ?? '')
            ? 'tag'
            : /^(on[A-Z]|bind:)/.test(part)
              ? 'attr'
              : line[i + part.length] === '('
                ? 'fn'
                : 'key'
    const span = document.createElement('span')
    span.className = 'tok-' + name
    span.textContent = part
    painted.push(span)
    pos = i + part.length
  }
  painted.push(line.slice(pos))
  return painted
}
export function Source(p: { text: string }) {
  return (
    <pre class="source" tabIndex={0}>
      {p.text
        .trimEnd()
        .split('\n')
        .map((line, i) => (
          <span class="line">
            <span class="ln" aria-hidden="true">
              {i + 1}
            </span>
            <code>{tokens(line)}</code>
          </span>
        ))}
    </pre>
  )
}
