import { connectDevtools } from 'bingox/devtools'
import { trace, type TraceEvent } from 'bingox/debug'
import { derived, onCleanup, type Component } from 'bingox'
import { Copy, Icon, Source, type IconName } from './ui'
import Counter from './demos/Counter'
import Binding from './demos/Binding'
import Todos from './demos/Todos'
import counter from './demos/Counter.tsx?raw'
import binding from './demos/Binding.tsx?raw'
import todos from './demos/Todos.tsx?raw'
import compiledCounter from './demos/Counter.tsx?compiled'
import compiledBinding from './demos/Binding.tsx?compiled'
import compiledTodos from './demos/Todos.tsx?compiled'

import Cart from './demos/Cart'
import cart from './demos/Cart.tsx?raw'
import compiledCart from './demos/Cart.tsx?compiled'

// @preview-start
import { Remember } from 'bingox/memory'
import Quote from './demos/Quote'
import quote from './demos/Quote.tsx?raw'
import compiledQuote from './demos/Quote.tsx?compiled'
// @preview-end
import Props from './demos/Props'
import props from './demos/Props.tsx?raw'
import compiledProps from './demos/Props.tsx?compiled'

type Demo = {
  name: string
  icon: IconName
  title: string
  view: Component
  source: string
  compiled: string
}
const demos: Demo[] = [
  {
    name: 'Counter',
    icon: 'counter',
    title: 'Counter',
    view: Counter,
    source: counter,
    compiled: compiledCounter,
  },
  {
    name: 'Binding',
    icon: 'bind',
    title: 'Two-way binding',
    view: Binding,
    source: binding,
    compiled: compiledBinding,
  },
  {
    name: 'Todos',
    icon: 'list',
    title: 'To-do list',
    view: Todos,
    source: todos,
    compiled: compiledTodos,
  },
  { name: 'Cart', title: 'Cart', icon: 'cart', view: Cart, source: cart, compiled: compiledCart },
  {
    name: 'Props',
    title: 'Props',
    icon: 'pulse',
    view: Props,
    source: props,
    compiled: compiledProps,
  },
  // @preview-start
  {
    name: 'Quote',
    title: 'Quote',
    icon: 'file',
    view: Quote,
    source: quote,
    compiled: compiledQuote,
  },
  // @preview-end
]

function changes(records: MutationRecord[]) {
  const diffs: string[] = []
  for (const record of records) {
    if (record.type === 'characterData') {
      const text = record.target.textContent ?? ''
      diffs.push(
        (record.target.parentElement?.localName ?? 'text') +
          '  ' +
          (record.oldValue || '∅') +
          ' → ' +
          (text || '∅'),
      )
    } else if (record.type === 'attributes') {
      diffs.push((record.target as Element).localName + '.' + record.attributeName)
    } else {
      const added = Array.from(record.addedNodes).filter((n) => n.nodeType === 1).length
      const removed = Array.from(record.removedNodes).filter((n) => n.nodeType === 1).length
      if (added) diffs.push(added + (added === 1 ? ' node added' : ' nodes added'))
      if (removed) diffs.push(removed + (removed === 1 ? ' node removed' : ' nodes removed'))
    }
  }
  return diffs.join('   ·   ')
}

function Session(p: { demo: Demo }) {
  let seq = 0
  let logs = [{ id: 0, label: 'Mount', detail: p.demo.name + '.tsx' }]
  const DemoView = p.demo.view
  const debug = import.meta.env.DEV && (p.demo.name === 'Counter' || p.demo.name === 'Cart')
  const record =
    import.meta.env.DEV && debug ? connectDevtools(p.demo.name, { values: true }) : undefined
  function log(label: string, detail: string) {
    seq++
    logs = [{ id: seq, label, detail }, ...logs.slice(0, 29)]
  }
  function onValue(event: TraceEvent) {
    record?.(event)
    const names = event.inputs.slice(0, 3).join(', ')
    const more = event.inputs.length > 3 ? ' +' + (event.inputs.length - 3) : ''
    const from = names ? names + more + ' → ' : ''
    log(
      event.kind === 'state' ? 'State' : 'Derived',
      from + event.name + '  ' + event.before + ' → ' + event.after,
    )
  }
  const render = () => (
    <div class="canvas">
      <DemoView />
    </div>
  )
  const canvas = import.meta.env.DEV && debug ? trace(render, onValue) : render()
  const observer = new MutationObserver((records) => {
    const detail = changes(records)
    if (!detail) return
    record?.({
      kind: 'dom',
      name: 'DOM × ' + records.length,
      before: '',
      after: detail,
      inputs: [],
    })
    log(debug ? 'DOM × ' + records.length : 'Update', detail)
  })
  observer.observe(canvas, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
    characterDataOldValue: true,
  })
  onCleanup(() => observer.disconnect())
  return (
    <>
      {canvas}
      <div class="log-heading">
        <h3>
          <Icon name="pulse" /> {debug ? 'Update trace' : 'DOM updates'}
        </h3>
        <button class="light-button" disabled={!logs.length} onClick={() => (logs = [])}>
          <Icon name="trash" size={15} />
          Clear
        </button>
      </div>
      <div class="logs" aria-live="polite">
        {logs.length ? (
          logs.map((row) => (
            <div class="log">
              <span class="log-no">#{String(row.id).padStart(2, '0')}</span>
              <span class={row.id ? 'update-pill' : 'mount-pill'}>{row.label}</span>
              <code>{row.detail}</code>
            </div>
          ))
        ) : (
          <div class="log-hint">Try the example above to see DOM changes.</div>
        )}
      </div>
    </>
  )
}

function Editor(p: { demo: Demo }) {
  let compiled = false
  const text = derived(() => (compiled ? p.demo.compiled : p.demo.source))
  return (
    <section class="editor panel">
      <div class="panel-heading">
        <h3>
          <Icon name="code" size={18} />
          {p.demo.name}.tsx
        </h3>
        <div class="editor-tools">
          <div class="modes">
            <button aria-pressed={!compiled} onClick={() => (compiled = false)}>
              Source
            </button>
            <button aria-pressed={compiled} onClick={() => (compiled = true)}>
              Compiled
            </button>
          </div>
          <Copy text={text} />
        </div>
      </div>
      <Source text={text} />
      <div class="statusbar">
        <span>{compiled ? 'BingoX Compiler' : 'TypeScript JSX'}</span>
        <span>{text.trimEnd().split('\n').length} lines</span>
      </div>
    </section>
  )
}
export function Examples() {
  let index = 0
  let reset = 0
  const demo = derived(() => demos[index])
  return (
    <main class="container">
      <div class="intro">
        <div>
          <h1>
            BingoX Playground<span class="period">.</span>
          </h1>
          <p>Try an example and watch the DOM change as you update state.</p>
        </div>
        <div class="tabs" aria-label="Choose an example">
          {demos.map((item, i) => (
            <button aria-pressed={index === i} onClick={() => (index = i)}>
              <Icon name={item.icon} size={17} />
              {item.title}
            </button>
          ))}
        </div>
      </div>
      <div class="workspace">
        <Editor demo={demo} />
        <section class="panel preview">
          <div class="panel-heading">
            <h3>
              <span class="live"></span>Live preview
            </h3>
            <button class="light-button" onClick={() => reset++}>
              <Icon name="reset" size={16} />
              Reset
            </button>
          </div>
          {renderSession(demo, reset)}
        </section>
      </div>
      <div class="footnote">
        <span>
          <Icon name="folder" size={16} />
          examples/playground/src/demos/{demo.name}.tsx
        </span>
        <a href={demo.name === 'Binding' ? './grid.html' : '#/guide'}>
          {demo.name === 'Binding' ? 'Try 1,000 fields' : 'How reactivity works'}{' '}
          <Icon name="right" size={15} />
        </a>
      </div>
    </main>
  )
}

// Evaluate these two dependencies at the boundary. Each switch gets a fresh, disposable scope.
function renderSession(demo: Demo, _key: number) {
  // @preview-start
  if (demo.name === 'Quote')
    return (
      <Remember id={'quote-' + _key} include={[]}>
        <Session demo={demo} />
      </Remember>
    )
  // @preview-end
  return <Session demo={demo} />
}
