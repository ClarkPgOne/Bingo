import { derived, onCleanup, type Component } from '@bingo/core'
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
  const canvas = (
    <div class="canvas">
      <DemoView />
    </div>
  )
  const observer = new MutationObserver((records) => {
    const detail = changes(records)
    if (!detail) return
    seq++
    logs = [{ id: seq, label: 'Update', detail }, ...logs.slice(0, 29)]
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
          <Icon name="pulse" /> DOM updates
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
        <span>{compiled ? 'Bingo Compiler' : 'TypeScript JSX'}</span>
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
            Bingo Playground<span class="period">.</span>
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
        <a href="#/guide">
          How reactivity works <Icon name="right" size={15} />
        </a>
      </div>
    </main>
  )
}

// Evaluate these two dependencies at the boundary. Each switch gets a fresh, disposable scope.
function renderSession(demo: Demo, _key: number) {
  return <Session demo={demo} />
}
