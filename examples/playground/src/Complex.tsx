import { Copy, Icon } from './ui'
import './complex.css'

const scenes = {
  tree: 'Component tree',
  deep: 'Deep reactivity',
  form: 'Large form',
  stability: 'Stability',
}
const cases = {
  tree: 'Update one of 1,024 leaves in a six-level tree with four children per branch.',
  deep: 'Update a field eight levels deep in 50 of 1,000 records.',
  form: 'Dispatch an input event to one of 1,000 fields and update its validation message.',
}
const names = {
  native: 'Vanilla JS',
  bingo: 'BingoX',
  before: 'BingoX',
  react: 'React',
  vue: 'Vue',
  solid: 'Solid',
}
type Scene = keyof typeof scenes
type Phase = 'stability' | 'live'
type Test = keyof typeof cases
type Id = keyof typeof names
type Mode = 'time' | 'memory'
type Sample = { cycle: number; heap: number; nodes: number; listeners: number }
type Metrics = Omit<Sample, 'cycle'> & {
  mount: number
  update: number
  p95: number
  layout: number
  unmount: number
  retained: number
}
type Stability = { points: Sample[]; slope: number }
type Report = {
  meta: {
    date: string
    cpu: string
    browser: string
    versions: Record<'react' | 'vue' | 'solid', string>
    rounds: number
    warmups: number
    memoryRounds: number
    cycles: number
    interval: number
    liveUpdates: number
    liveInterval: number
  }
  summary: Record<Test, Record<Id, Metrics>> & { deep: { record: Metrics } } & Record<
      Phase,
      Record<Id, Stability>
    >
}
const ids = Object.keys(names) as Id[]
// Allow a clean checkout to build before the first full benchmark has been run.
const [snapshot] = Object.values(
  import.meta.glob<Report>('../../../benchmarks/results/complex.json', {
    eager: true,
    import: 'default',
  }),
)
const mib = (n: number) => (n / 1048576).toFixed(2)
const kib = (n: number) => (n / 1024).toFixed(2)
const ms = (n: number) => n.toFixed(n > 0 && n < 0.01 ? 4 : 3)
const integer = (n: number) => n.toLocaleString('en-US')
const versions = (id: Id) =>
  id === 'bingo'
    ? 'After'
    : id === 'before'
      ? 'Before'
      : id === 'native'
        ? ''
        : snapshot.meta.versions[id]
const label = (id: Id) => names[id] + ' ' + versions(id)

function columns(scene: Scene, mode: Mode) {
  if (scene === 'stability')
    return [
      ['After final GC', 'KiB'],
      ['Heap trend', 'B/cycle'],
      ['Node change', 'count'],
      ['Listener change', 'count'],
    ]
  if (mode === 'memory')
    return [
      ['Mounted JS heap', 'MiB'],
      ['JS heap after unmount', 'KiB'],
      ['Node change', 'count'],
      ['Listener change', 'count'],
    ]
  return [
    ['Mount', 'ms'],
    ['Update', 'ms'],
    ['P95 update', 'ms'],
    ['Update with layout', 'ms'],
    ['Unmount', 'ms'],
  ]
}

function values(scene: Scene, mode: Mode, id: Id | 'record', phase: Phase) {
  const { summary } = snapshot
  if (scene === 'stability') {
    if (id === 'record') return []
    const { points, slope } = summary[phase][id]
    const last = points[points.length - 1]
    return [kib(last.heap), slope.toFixed(1), integer(last.nodes), integer(last.listeners)]
  }
  const row = id === 'record' ? summary.deep.record : summary[scene][id]
  if (mode === 'memory')
    return [mib(row.heap), kib(row.retained), integer(row.nodes), integer(row.listeners)]
  return [row.mount, row.update, row.p95, row.layout, row.unmount].map(ms)
}

function matrix(scene: Scene, mode: Mode, phase: Phase) {
  const rows: (Id | 'record')[] = [...ids]
  if (scene === 'deep') rows.splice(2, 0, 'record')
  return (
    <div
      class="report-scroll"
      tabIndex={0}
      role="region"
      aria-label="Scroll horizontally to see all metrics"
    >
      <table aria-label={scenes[scene] + ' results'}>
        <thead>
          <tr>
            <th scope="col">Framework</th>
            {columns(scene, mode).map(([title, unit]) => (
              <th scope="col">
                {title} <small>{unit}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((id) => (
            <tr class={'impl-' + id}>
              <th scope="row">
                <i />
                {id === 'record' ? 'BingoX' : names[id]}
                <small>
                  {id === 'record'
                    ? 'Per record'
                    : scene === 'deep' && id === 'bingo'
                      ? 'Per field'
                      : versions(id)}
                </small>
              </th>
              {values(scene, mode, id, phase).map((value) => (
                <td>{value}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function deltas(scene: Test, record = false) {
  const before = snapshot.summary[scene].before
  const bingo = record ? snapshot.summary.deep.record : snapshot.summary[scene].bingo
  const metrics = [
    ['Mount time', 'mount'],
    ['Update time', 'update'],
    ['P95 update', 'p95'],
    ['Mounted JS heap', 'heap'],
  ] as const
  return (
    <section class="panel gain">
      <h3>
        BingoX before and after{' '}
        <small>
          {scenes[scene]}
          {scene === 'deep' ? (record ? ' (per record)' : ' (per field)') : ''} · A decrease means
          less time or memory used
        </small>
      </h3>
      <div class="gain-grid">
        {metrics.map(([title, key]) => {
          const a = before[key],
            b = bingo[key]
          const change = a > 0 ? (b / a - 1) * 100 : null
          const format = key === 'heap' ? mib : ms
          return (
            <div>
              <span>{title}</span>
              <strong
                class={
                  change === null || Math.abs(change) < 0.05
                    ? 'unchanged'
                    : change > 0
                      ? 'regression'
                      : ''
                }
              >
                {change === null
                  ? '—'
                  : Math.abs(change) < 0.05
                    ? 'Unchanged'
                    : (change > 0 ? '↑ ' : '↓ ') + Math.abs(change).toFixed(1) + '%'}
              </strong>
              <code>
                {format(a)} → {format(b)}
                {key === 'heap' ? ' MiB' : ' ms'}
              </code>
            </div>
          )
        })}
      </div>
    </section>
  )
}

// The chart uses an actual cycle scale. Both lines share the same vertical range, including zero.
function plot(other: Id, phase: Phase) {
  const stability = snapshot.summary[phase]
  const a = stability.bingo.points,
    b = stability[other].points
  const samples = [...a, ...b]
  const max = Math.max(0, ...samples.map((p) => p.heap))
  const min = Math.min(0, ...samples.map((p) => p.heap))
  const range = Math.max(1024, max - min)
  const lo = min - range * 0.08,
    hi = max + range * 0.08
  const cycles = Math.max(1, a[a.length - 1].cycle)
  const y = (heap: number) => ((hi - heap) / (hi - lo)) * 100
  const path = (points: Sample[]) =>
    points.map((p) => (p.cycle / cycles) * 1000 + ',' + y(p.heap)).join(' ')
  return (
    <>
      <div class="stability-key">
        <span>BingoX after</span>
        <span>{label(other)}</span>
      </div>
      <div class="stability-plot">
        {[hi, (hi + lo) / 2, lo].map((n) => (
          <div class="stability-guide" style={{ top: y(n) + '%' }}>
            <span>{kib(n)}</span>
          </div>
        ))}
        <svg
          viewBox="0 0 1000 100"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            'BingoX and ' + label(other) + ' JS heap change after each garbage collection, in KiB'
          }
        >
          <line
            x1="0"
            x2="1000"
            y1={y(0)}
            y2={y(0)}
            stroke="var(--subtle)"
            vector-effect="non-scaling-stroke"
            stroke-dasharray="4 4"
          />
          <polyline
            points={path(b)}
            fill="none"
            stroke="var(--other)"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
          />
          <polyline
            points={path(a)}
            fill="none"
            stroke="var(--violet)"
            stroke-width="2.5"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <div class="stability-axis">
          {[0, 1, 2, 3, 4].map((i) => (
            <span>{integer(Math.round((i * cycles) / 4))}</span>
          ))}
        </div>
      </div>
      <div class="stability-caption">{phase === 'live' ? 'Updates' : 'Cycles'}</div>
    </>
  )
}

function StabilityChart(props: { phase: Phase }) {
  let other = 'before' as Id
  const series = () => snapshot.summary[props.phase]
  return (
    <section class="panel report stability">
      <div class="report-tools">
        <h3>
          JS heap change after GC <small>KiB</small>
        </h3>
        <label>
          Compare with
          <select
            aria-label="Compare stability with"
            value={other}
            onChange={(e) => (other = e.currentTarget.value as Id)}
          >
            {ids
              .filter((id) => id !== 'bingo')
              .map((id) => (
                <option value={id}>{label(id)}</option>
              ))}
          </select>
        </label>
      </div>
      {plot(other, props.phase)}
      <details>
        <summary>View samples</summary>
        <div class="report-scroll" tabIndex={0}>
          <table aria-label="JS heap change after each garbage collection, in KiB">
            <thead>
              <tr>
                <th scope="col">Sample</th>
                {ids.map((id) => (
                  <th scope="col">{label(id)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {series().bingo.points.map(({ cycle }, i) => (
                <tr>
                  <th scope="row">{integer(cycle)}</th>
                  {ids.map((id) => (
                    <td>{kib(series()[id].points[i].heap)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  )
}

function Command() {
  return (
    <div class="reproduce">
      Run from the project root
      <Copy
        text="npm run bench:complex"
        label="npm run bench:complex"
        title="Copy workload benchmark command"
      />
    </div>
  )
}

export function Complex() {
  let scene = 'tree' as Scene
  let mode = 'time' as Mode
  let phase = 'stability' as Phase
  if (!snapshot)
    return (
      <section class="panel gain">
        <h3>No workload data yet</h3>
        <Command />
      </section>
    )
  const { meta } = snapshot
  const day = new Date(meta.date).toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai' })
  return (
    <div class="comparison complex">
      <section class="panel report complex-report">
        <div class="complex-tabs" role="group" aria-label="Choose a workload">
          {(Object.keys(scenes) as Scene[]).map((key) => (
            <button aria-pressed={scene === key} onClick={() => (scene = key)}>
              {scenes[key]}
            </button>
          ))}
        </div>
        <div class="report-tools">
          <p>
            <Icon name="pulse" />
            {scene === 'stability'
              ? phase === 'live'
                ? 'Keep the page mounted for ' +
                  integer(meta.liveUpdates) +
                  ' updates to nested records.'
                : 'Mount, update and unmount all three workloads for ' +
                  integer(meta.cycles) +
                  ' cycles.'
              : cases[scene]}
          </p>
          {scene === 'stability' ? (
            <div class="report-tabs" role="group" aria-label="Stability test mode">
              <button aria-pressed={phase === 'stability'} onClick={() => (phase = 'stability')}>
                Mount cycles
              </button>
              <button aria-pressed={phase === 'live'} onClick={() => (phase = 'live')}>
                Continuous updates
              </button>
            </div>
          ) : (
            <div class="report-tabs" role="group" aria-label="Measurement type">
              <button aria-pressed={mode === 'time'} onClick={() => (mode = 'time')}>
                Rendering
              </button>
              <button aria-pressed={mode === 'memory'} onClick={() => (mode = 'memory')}>
                Memory
              </button>
            </div>
          )}
        </div>
        {matrix(scene, mode, phase)}
        <div class="report-meta">
          <span>
            {day} · {meta.cpu} · Chrome {meta.browser.split('.')[0]}
          </span>
          <span>
            {scene === 'stability'
              ? 'Collect garbage and sample every ' +
                integer(phase === 'live' ? meta.liveInterval : meta.interval) +
                ' iterations'
              : mode === 'time'
                ? meta.warmups + ' warm-ups · ' + meta.rounds + ' timed runs'
                : meta.memoryRounds + ' samples after GC'}
          </span>
        </div>
      </section>
      {scene === 'stability' ? <StabilityChart phase={phase} /> : deltas(scene)}
      {scene === 'deep' && deltas('deep', true)}
      <div class="bench-note">
        <h3>Reading the results</h3>
        <p>
          This report preserves the versions and measurements from the original run. Open Browsers
          for the latest proxy and first-mount results.
        </p>
        {scene === 'stability' ? (
          <p>
            {phase === 'live'
              ? 'The baseline is the mounted page after warm-up. Each update changes 50 records. '
              : 'The baseline is the empty page after warm-up and unmount. '}
            The heap trend fits a straight line to all samples. Caching and runtime optimizations
            can cause short-term fluctuations. One run cannot rule out a long-term leak.
          </p>
        ) : mode === 'time' ? (
          <p>
            Mount, update and unmount timings end at DOM commit. Update time is the median of the
            per-run averages. About 95% of updates finish within the P95 time. The layout
            measurement starts at the same point and ends after layout, before paint.
          </p>
        ) : (
          <p>
            After mounting and unmounting, we collect garbage and measure the change from an empty
            page. The JS heap accounts for only part of the browser process. Node and listener
            counts show the change after unmount.
          </p>
        )}
        {scene === 'deep' && (
          <p>
            The earlier version of BingoX copied the changed path. The reactive API tracks
            individual fields, while mutable tracks whole records. All three update the same 50
            leaves.
          </p>
        )}
        <Command />
      </div>
    </div>
  )
}
