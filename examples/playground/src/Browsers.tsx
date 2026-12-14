import { Copy, Icon } from './ui'
import './browsers.css'

const scenes = { tree: 'Component tree', deep: 'Deep reactivity', form: 'Large form' }
const workloads = {
  tree: 'Update one of 1,024 leaves in a six-level tree with four children per branch.',
  deep: 'Update a field eight levels deep in 50 of 1,000 records.',
  form: 'Dispatch an input event to one of 1,000 fields and validate it.',
}
const names = {
  native: 'Vanilla JS',
  bingo: 'Bingo',
  before: 'Bingo',
  react: 'React',
  vue: 'Vue',
  solid: 'Solid',
}
const engines = ['chrome', 'firefox', 'webkit'] as const
const metrics = {
  cold: ['First mount', 'ms', 'Rendering'],
  coldLayout: ['First mount with layout', 'ms', 'Rendering'],
  mount: ['Warm mount', 'ms', 'Rendering'],
  update: ['Partial update', 'ms', 'Rendering'],
  layout: ['Update with layout', 'ms', 'Rendering'],
  unmount: ['Unmount', 'ms', 'Rendering'],
  fps: ['Measured FPS', 'FPS', 'Frames'],
  frameP95: ['P95 frame interval', 'ms', 'Frames'],
  slow: ['Slow frames', '%', 'Frames'],
  idle: ['Idle FPS', 'FPS', 'Frames'],
  rss: ['RSS change', 'MiB', 'Memory'],
  heap: ['JS heap change', 'MiB', 'Memory'],
} as const
const defaults = ['cold', 'fps', 'rss'] as const
type Engine = (typeof engines)[number]
type Scene = keyof typeof scenes
type Id = keyof typeof names
type Metric = keyof typeof metrics
type Row = Record<Exclude<Metric, 'rss' | 'heap'>, number> & Record<'rss' | 'heap', number | null>
type Snapshot = {
  meta: {
    date: string
    cpu: string
    versions: Record<'react' | 'vue' | 'solid', string>
    coldRounds: number
    rounds: number
    idleCount: number
    frameCount: number
    frameWork: Record<Scene, number>
    memoryCopies: number
  }
  browsers: Record<
    Engine,
    {
      name: string
      version: string
      scenes: Record<Scene, Record<Id, Row>>
      proxy: Record<'before' | 'bingo', Record<'wrap' | 'subscribe' | 'total', number>>
    }
  >
}
const ids = Object.keys(names) as Id[]
const [snapshot] = Object.values(
  import.meta.glob<Snapshot>('../../../benchmarks/results/browsers.json', {
    eager: true,
    import: 'default',
  }),
)

// An isolated long interval prompted a second run of every Firefox form adapter.
// Match the source snapshot by run time so a later full rerun never inherits this note.
type Repeat = {
  referenceDate: string
  longest: { id: Id; ms: number }
  browsers: Pick<Snapshot['browsers'], 'firefox'>
}
const [repeat] = Object.values(
  import.meta.glob<Repeat>('../../../benchmarks/results/firefox-form-repeat.json', {
    eager: true,
    import: 'default',
  }),
)

function version(id: Id) {
  if (id === 'bingo') return 'After'
  if (id === 'before') return 'Before'
  return id === 'native' ? '' : snapshot.meta.versions[id]
}

function format(value: number, metric: Metric) {
  const unit = metrics[metric][1]
  if (unit === 'MiB') return (value / 1048576).toFixed(2)
  if (unit === 'ms') return value.toFixed(value > 0 && value < 0.01 ? 4 : 3)
  return value.toFixed(2)
}

function description(scene: Scene, metric: Metric) {
  if (metric === 'idle')
    return 'Animation frame callbacks per second on an idle page provide a baseline.'
  if (metric === 'update' || metric === 'layout') return workloads[scene]
  if (metrics[metric][2] !== 'Frames') {
    if (scene === 'tree') return 'A six-level tree with four children per branch and 1,024 leaves.'
    if (scene === 'deep') return '1,000 records with fields nested eight levels deep.'
    return '1,000 form fields, each with its own validation.'
  }
  const amount = snapshot.meta.frameWork[scene]
  if (scene === 'tree') return 'Update ' + amount + ' of 1,024 leaves per frame.'
  if (scene === 'deep') return 'Update ' + amount + ' batches of 50 nested records per frame.'
  return 'Dispatch and validate ' + amount + ' input events per frame.'
}

function measure(metric: Metric) {
  const { meta } = snapshot
  if (metric === 'cold' || metric === 'coldLayout') return meta.coldRounds + ' fresh pages'
  if (metric === 'rss') return 'Total RSS change for ' + meta.memoryCopies + ' mounted copies'
  if (metric === 'heap') return 'One copy · after GC · Chrome only'
  if (metrics[metric][2] === 'Frames') {
    const count = metric === 'idle' ? meta.idleCount : meta.frameCount
    return 'Headless browser · foreground tab · ' + count + ' frame intervals'
  }
  return meta.rounds + ' timed runs after warm-up'
}

function matrix(scene: Scene, metric: Metric) {
  const { browsers } = snapshot
  const [title, unit] = metrics[metric]
  const value = (engine: Engine, id: Id) => browsers[engine].scenes[scene][id][metric]
  // Keep the same zero-based scale in every browser column, without inventing values for nulls.
  const samples = engines.flatMap((engine) => ids.map((id) => value(engine, id) ?? 0))
  const max = Math.min(...samples) < 0 ? 0 : Math.max(...samples)
  return (
    <div class="report-scroll" tabIndex={0} role="region" aria-label="Cross-browser results">
      <table aria-label={scenes[scene] + ' · ' + title + ' (' + unit + ')'}>
        <thead>
          <tr>
            <th scope="col">
              Framework <small>{unit}</small>
            </th>
            {engines.map((key) => (
              <th scope="col">
                {browsers[key].name}
                <small>{browsers[key].version}</small>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ids.map((id) => (
            <tr class={'impl-' + id}>
              <th scope="row">
                <i />
                {names[id]}
                <small>{version(id)}</small>
              </th>
              {engines.map((key) => {
                const n = value(key, id)
                return (
                  <td>
                    {n === null ? (
                      <span class="unavailable" aria-label="No data">
                        —
                      </span>
                    ) : (
                      <div class="browser-reading">
                        {max > 0 && (
                          <span aria-hidden="true">
                            <i style={{ width: (n / max) * 100 + '%' }} />
                          </span>
                        )}
                        {format(n, metric)}
                      </div>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function comparison(scene: Scene, metric: Metric) {
  const [title, unit] = metrics[metric]
  return (
    <section class="panel gain">
      <h3>
        Bingo before and after{' '}
        <small>
          {title} ·{' '}
          {metric === 'idle'
            ? 'Idle baseline'
            : metric === 'fps'
              ? 'Higher is better'
              : 'Lower is better'}
        </small>
      </h3>
      <div class="gain-grid">
        {engines.map((key) => {
          const browser = snapshot.browsers[key]
          const rows = browser.scenes[scene]
          const prev = rows.before[metric]
          const next = rows.bingo[metric]
          if (prev === null || next === null)
            return (
              <div>
                <span>{browser.name}</span>
                <strong class="unchanged">No data</strong>
              </div>
            )
          const diff = next - prev
          const relative = metric !== 'slow' && prev > 0 && next >= 0
          const delta = relative ? (100 * diff) / prev : diff
          const equal = relative
            ? Math.abs(delta) < 0.05
            : format(prev, metric) === format(next, metric)
          const lower = diff < 0
          const better = metric === 'fps' ? !lower : lower
          const amount = relative
            ? Math.abs(delta).toFixed(1) + '%'
            : format(Math.abs(delta), metric) + (metric === 'slow' ? ' pp' : ' ' + unit)
          return (
            <div>
              <span>{browser.name}</span>
              <strong class={equal || metric === 'idle' ? 'unchanged' : better ? '' : 'regression'}>
                {equal ? 'Unchanged' : (lower ? '↓ ' : '↑ ') + amount}
              </strong>
              <code>
                {format(prev, metric)} → {format(next, metric)} {unit}
              </code>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function explanation(metric: Metric) {
  if (metric === 'rss')
    return 'Resident set size (RSS) measures physical memory used by the page process. The table shows the total increase after mounting several copies on one page, including DOM and runtime costs. Memory reuse can affect the result.'
  if (metric === 'heap')
    return 'We measure JS heap growth in Chrome after mounting one copy and forcing garbage collection. The JS heap accounts for only part of the process memory.'
  if (metrics[metric][2] === 'Frames')
    return 'FPS counts requestAnimationFrame callbacks on the active page. Actual display rates may differ. About 95% of frame intervals fall at or below P95. A slow frame takes more than 1.5 times the median idle interval.'
  return 'First mount starts when data and component creation begin in a fresh document, after downloads and script loading. Other operations run after warm-up. Timing ends at DOM commit or, for metrics that include layout, when layout finishes. Both exclude paint.'
}

function ProxyDetails() {
  const phases = [
    ['wrap', 'Create root proxies'],
    ['subscribe', 'Read and track'],
    ['total', 'Total'],
  ] as const
  return (
    <section class="panel report proxy-report">
      <div class="report-tools">
        <h3>Reactive proxy setup</h3>
        <p>Per 1,000 records · before → after · ms</p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label="Reactive proxy setup time">
          <thead>
            <tr>
              <th scope="col">Stage</th>
              {engines.map((key) => (
                <th scope="col">{snapshot.browsers[key].name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {phases.map(([id, label]) => (
              <tr class={id === 'total' ? 'impl-bingo' : ''}>
                <th scope="row">{label}</th>
                {engines.map((key) => {
                  const { before, bingo } = snapshot.browsers[key].proxy
                  return (
                    <td>
                      <span>{before[id].toFixed(3)} → </span>
                      {bingo[id].toFixed(3)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="report-meta">
        These measurements cover reactive proxies and subscriptions. They exclude data generation
        and DOM work. Each median is calculated separately, so the two stages may not add up to the
        total.
      </div>
    </section>
  )
}

function formRepeat(metric: Metric) {
  if (repeat?.referenceDate !== snapshot.meta.date) return null
  const [title, unit] = metrics[metric]
  const first = snapshot.browsers.firefox.scenes.form
  const rerun = repeat.browsers.firefox.scenes.form
  return (
    <section class="panel report proxy-report">
      <div class="report-tools">
        <h3>Firefox form retest</h3>
        <p>
          {title} · {unit}
        </p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label={'Firefox form retest · ' + title}>
          <thead>
            <tr>
              <th scope="col">Framework</th>
              <th scope="col">Full run</th>
              <th scope="col">Isolated retest</th>
            </tr>
          </thead>
          <tbody>
            {ids.map((id) => (
              <tr class={'impl-' + id}>
                <th scope="row">
                  {names[id]}
                  <small>{version(id)}</small>
                </th>
                <td>{format(first[id][metric]!, metric)}</td>
                <td>{format(rerun[id][metric]!, metric)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="report-meta">
        The longest callback interval in the first run occurred with {names[repeat.longest.id]} at
        about {repeat.longest.ms.toFixed(0)} ms. We retested all implementations under the same
        load. The main table keeps the original results. One slow frame cannot establish the cause.
      </div>
    </section>
  )
}

function Command() {
  return (
    <div class="reproduce">
      Run from the project root
      <Copy
        text="npm run bench:browsers"
        label="npm run bench:browsers"
        title="Copy cross-browser benchmark command"
      />
    </div>
  )
}

export function Browsers() {
  let scene = 'tree' as Scene
  let metric = 'cold' as Metric
  if (!snapshot)
    return (
      <section class="panel gain">
        <h3>No browser results yet</h3>
        <Command />
      </section>
    )
  const { meta } = snapshot
  const day = new Date(meta.date).toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai' })
  return (
    <div class="comparison browsers">
      <section class="panel report browser-report">
        <div class="browser-switches">
          <div class="complex-tabs" role="group" aria-label="Browser workload">
            {(Object.keys(scenes) as Scene[]).map((key) => (
              <button aria-pressed={scene === key} onClick={() => (scene = key)}>
                {scenes[key]}
              </button>
            ))}
          </div>
          <div class="report-tabs" role="group" aria-label="Metric group">
            {defaults.map((key) => (
              <button
                aria-pressed={metrics[metric][2] === metrics[key][2]}
                onClick={() => (metric = key)}
              >
                {metrics[key][2]}
              </button>
            ))}
          </div>
        </div>
        <div class="report-tools">
          <p>
            <Icon name="pulse" />
            {description(scene, metric)}
          </p>
          <select
            aria-label="Browser metric"
            value={metric}
            onChange={(e) => (metric = e.currentTarget.value as Metric)}
          >
            {defaults.map((key) => (
              <optgroup label={metrics[key][2]}>
                {(Object.keys(metrics) as Metric[])
                  .filter((name) => metrics[name][2] === metrics[key][2])
                  .map((name) => (
                    <option value={name}>
                      {metrics[name][0]} · {metrics[name][1]}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </div>
        {matrix(scene, metric)}
        <div class="report-meta">
          <span>
            {day} · {meta.cpu}
          </span>
          <span>{measure(metric)}</span>
        </div>
      </section>
      {comparison(scene, metric)}
      {scene === 'deep' && metrics[metric][2] === 'Rendering' && <ProxyDetails />}
      {scene === 'form' && metrics[metric][2] === 'Frames' && formRepeat(metric)}
      <div class="bench-note">
        <h3>Reading the results</h3>
        <p>{explanation(metric)}</p>
        {scene === 'deep' && (
          <p>Both versions of Bingo use the reactive API to track nested changes.</p>
        )}
        <p>
          All bars within a table share one scale. A dash marks missing data. Idle frame rates and
          timer precision vary by browser. These WebKit results come from an automation build and
          may differ from Safari.
        </p>
        <Command />
      </div>
    </div>
  )
}
