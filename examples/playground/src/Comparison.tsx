import { derived } from '@bingo/core'
import data from '../../../benchmarks/results/summary.json'
import { Copy, Icon } from './ui'
import './comparison.css'

const { meta, summary } = data
type Case = keyof typeof summary
type Mode = 'commit' | 'total' | 'memory'
type RecordRow = (typeof summary)['10000']['bingo']
const ids = ['native', 'bingo', 'before', 'react', 'vue', 'solid'] as const
const titles = {
  native: 'Vanilla JS',
  bingo: 'Bingo',
  before: 'Bingo',
  react: 'React',
  vue: 'Vue',
  solid: 'Solid',
}
const cases: Record<Case, string> = {
  '1000': '1,000 rows · numeric keys',
  '10000': '10,000 rows · numeric keys',
  '10000-string': '10,000 rows · string keys',
}
const modes: Record<Mode, string> = { commit: 'DOM commit', total: 'With layout', memory: 'Memory' }
const timings = ['mount', 'update', 'swap', 'unmount'] as const
const timingLabels = ['Create list', 'Update 10%', 'Swap ends', 'Unmount', 'Rows moved']
const memoryLabels = [
  'JS after mount',
  'JS after update',
  'Browser heap',
  'JS after unmount',
  'Retained nodes',
]
const mb = (bytes: number) => (bytes / 1048576).toFixed(2)
const day = new Date(meta.date).toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai' })

function cells(row: RecordRow, mode: Mode) {
  if (mode === 'memory')
    return [
      mb(row.heap),
      mb(row.changedHeap),
      mb(row.embedder),
      (row.retained / 1024).toFixed(2),
      String(row.retainedNodes),
    ]
  return [...timings.map((key) => row[key][mode].toFixed(3)), row.moves.toLocaleString('en-US')]
}

function table(test: Case, mode: Mode) {
  const results = summary[test]
  const units =
    mode === 'memory' ? ['MiB', 'MiB', 'MiB', 'KiB', 'count'] : ['ms', 'ms', 'ms', 'ms', 'rows']
  const columns = mode === 'memory' ? memoryLabels : timingLabels
  return (
    <div class="report-scroll" tabIndex={0}>
      <table aria-label="Framework results">
        <thead>
          <tr>
            <th>Framework</th>
            {columns.map((name, i) => (
              <th>
                {name} <small>{units[i]}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => (
            <tr class={'impl-' + id}>
              <th scope="row">
                <i></i>
                {titles[id]}
                {id === 'before' ? (
                  <small>Before</small>
                ) : id === 'bingo' ? (
                  <small>After</small>
                ) : id === 'native' ? null : (
                  <small>{meta.versions[id]}</small>
                )}
              </th>
              {cells(results[id], mode).map((value) => (
                <td>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function improvements(test: Case) {
  const { before, bingo } = summary[test]
  const cards = [
    ['Mount time', before.mount.commit, bingo.mount.commit],
    ['Partial update', before.update.commit, bingo.update.commit],
    ['Swap ends', before.swap.commit, bingo.swap.commit],
    ['JS heap change', before.heap, bingo.heap],
  ] as const
  return (
    <div class="gain-grid">
      {cards.map(([title, start, end], i) => {
        const delta = (end / start - 1) * 100
        const unit = i === 3 ? ' MiB' : ' ms'
        const format = (n: number) => (i === 3 ? mb(n) : Number(n.toFixed(3)).toString())
        return (
          <div>
            <span>{title}</span>
            <strong class={delta > 0 ? 'regression' : ''}>
              {delta > 0 ? '↑' : '↓'} {Math.abs(delta).toFixed(1)}%
            </strong>
            <code>
              {format(start)} → {format(end)}
              {unit}
            </code>
          </div>
        )
      })}
    </div>
  )
}

export function Comparison() {
  let selected: Case = '10000'
  let mode = 'commit' as Mode
  const current = derived(() => summary[selected])
  return (
    <div class="comparison">
      <section class="panel report">
        <div class="report-tools">
          <h3>
            <Icon name="pulse" />
            Production builds
          </h3>
          <div class="bench-tools">
            <div class="report-tabs" aria-label="Comparison metric">
              {(Object.keys(modes) as Mode[]).map((key) => (
                <button aria-pressed={mode === key} onClick={() => (mode = key)}>
                  {modes[key]}
                </button>
              ))}
            </div>
            <select
              aria-label="Dataset"
              value={selected}
              onChange={(e) => (selected = e.currentTarget.value as Case)}
            >
              {(Object.keys(cases) as Case[]).map((id) => (
                <option value={id}>{cases[id]}</option>
              ))}
            </select>
          </div>
        </div>
        {table(selected, mode)}
        <div class="report-meta">
          <span>
            {day} · {meta.cpu} · Chrome {meta.browser.split('.')[0]}
          </span>
          <span>
            {mode === 'memory'
              ? 'Median of ' + meta.memoryRounds + ' runs after GC'
              : meta.warmups + ' warm-ups · median of ' + meta.rounds + ' timed runs'}
          </span>
        </div>
      </section>
      <section class="panel gain">
        <h3>
          Bingo before and after <small>DOM commit time and JS heap growth after mount</small>
        </h3>
        {improvements(selected)}
      </section>
      <div class="bench-note">
        <h3>Reading the results</h3>
        <p>
          This report preserves the versions and measurements from the original run. Open Browsers
          for the latest proxy and first-mount results.
        </p>
        {mode === 'memory' ? (
          <>
            <p>
              Each run starts with an empty page after warm-up. We measure heap growth after forcing
              garbage collection. The browser heap includes DOM objects and is reported separately.
              These figures cover only part of the process memory.
            </p>
            <p>
              The post-unmount figure measures the change from baseline after {meta.cycles} cycles
              of mounting, updating, swapping and unmounting. Small differences may be measurement
              noise.
            </p>
          </>
        ) : (
          <>
            <p>
              {mode === 'commit'
                ? 'Timing ends when the DOM update finishes, before layout and paint. '
                : 'Timing includes the DOM commit and forced layout, and ends before paint. '}
              Each run creates the full list, updates every tenth row and swaps the first and last
              rows. We check text, order and node reuse after every run.
            </p>
            <p>
              In this implementation, swapping the first and last rows moved{' '}
              {current.react.moves.toLocaleString('en-US')} rows in React and {current.bingo.moves}{' '}
              in Bingo. We count moves separately. This operation alone cannot predict performance
              on other interactions.
            </p>
          </>
        )}
        <div class="reproduce">
          Run from the project root{' '}
          <Copy text="npm run bench" label="npm run bench" title="Copy list benchmark command" />
        </div>
      </div>
    </div>
  )
}
