import { Copy, Icon } from './ui'
import subscriptions from '../../../benchmarks/results/subscriptions.json'
import rotated from '../../../benchmarks/results/tree.json'
import inputs from '../../../benchmarks/results/inputs.json'
import templates from '../../../benchmarks/results/templates.json'
import updates from '../../../benchmarks/results/deep-updates.json'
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
  update: ['Partial update', 'µs', 'Rendering'],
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

// Match the source snapshot by run time so a later full rerun never inherits this note.
type Repeat = {
  referenceDate: string
  longest: { id: Id; ms: number }
  browsers: Pick<Snapshot['browsers'], 'firefox'>
}
const repeats = Object.values(
  import.meta.glob<Repeat>('../../../benchmarks/results/firefox-{form,tree}-repeat.json', {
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
  if (unit === 'µs') return (value * 1000).toFixed(2)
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

const treeMountTarget = 1.5

function updateChange(diff: number) {
  const microseconds = Math.abs(diff) * 1000
  if (microseconds < 0.01) return 'Change under 0.01 µs'
  return microseconds.toFixed(2) + (diff < 0 ? ' µs saved' : ' µs added')
}

function mountComparison(rows: Record<Id, Row>) {
  const baseline = rows.native.cold
  if (baseline <= 0) return <span class="mount-target">No measurable Vanilla JS baseline</span>
  const ratio = (time: number) => (time / baseline).toFixed(2) + '×'
  const gap = rows.bingo.cold - treeMountTarget * baseline
  const distance = Math.abs(gap) < 0.001 ? '<0.001' : Math.abs(gap).toFixed(3)
  return (
    <div class="mount-target">
      <code>
        {ratio(rows.before.cold)} → {ratio(rows.bingo.cold)}
      </code>
      <span class={gap > 0 ? 'target-missed' : 'target-met'}>
        {gap === 0 ? 'At target' : distance + ' ms ' + (gap > 0 ? 'over' : 'under') + ' target'}
      </span>
    </div>
  )
}

function comparison(scene: Scene, metric: Metric) {
  const [title, unit] = metrics[metric]
  const showTarget = scene === 'tree' && metric === 'cold'
  const deepUpdate = scene === 'deep' && metric === 'update'
  const direction =
    metric === 'idle' ? 'Idle baseline' : metric === 'fps' ? 'Higher is better' : 'Lower is better'
  return (
    <section class="panel gain">
      <h3>
        Bingo before and after{' '}
        <small>
          {title} · {showTarget ? 'Target ≤ ' + treeMountTarget + '× Vanilla JS time' : direction}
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
              {showTarget && mountComparison(rows)}
              {showTarget && (
                <small class="mount-retest">
                  {rotated.meta.rounds} alternating rounds ·{' '}
                  {rotated.browsers[key].ratio.toFixed(2)}× native
                </small>
              )}
              {deepUpdate && <span class="update-delta">{updateChange(diff)}</span>}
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

function Supplemental(props: { cards: boolean }) {
  const cards = props.cards
  const data = cards ? templates : updates
  const heading = cards ? 'Template cloning' : 'Deep update regression'
  const date = new Date(data.meta.date).toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai' })
  const rows = cards ? ['First mount', 'Warm mount'] : ['Pre-regression', 'Before', 'After']
  function value(engine: Engine, i: number) {
    if (!cards) {
      const key = (['legacy', 'before', 'bingo'] as const)[i]
      return updates.browsers[engine].medianUs[key].toFixed(2)
    }
    const summary = templates.browsers[engine].summary[i === 0 ? 'cold' : 'hot']
    return (
      <>
        <span>{summary.before.toFixed(2)} → </span>
        {summary.bingo.toFixed(2)}
      </>
    )
  }
  return (
    <section class="panel report proxy-report supplementary">
      <div class="report-tools">
        <h3>{heading}</h3>
        <p>{cards ? '1,000 inventory cards · before → after · ms' : '50 writes per batch · µs'}</p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label={heading}>
          <thead>
            <tr>
              <th scope="col">{cards ? 'Stage' : 'Bingo build'}</th>
              {engines.map((engine) => (
                <th scope="col">{snapshot.browsers[engine].name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((label, i) => (
              <tr class={!cards && i === 2 ? 'impl-bingo' : ''}>
                <th scope="row">{label}</th>
                {engines.map((engine) => (
                  <td>{value(engine, i)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div class="report-meta">
        <span>
          {date} ·{' '}
          {cards
            ? templates.meta.rounds + ' fresh documents per build'
            : updates.meta.rounds + ' rounds of ' + updates.meta.steps + ' batches'}
        </span>
        <code>{cards ? 'npm run bench:templates' : 'npm run bench:deep-updates'}</code>
      </div>
      <p class="suite-context">
        {cards
          ? 'Each card contains three local components and two live fields. It measures a different workload from the recursive tree above.'
          : 'This longer test rotates three builds through the same eight-level writes. Pre-regression is the older build from before deep updates slowed down. Before is the build at c1d7eca. Each value is the median time per batch across rounds.'}
      </p>
    </section>
  )
}

function PairedStudy(props: { form: boolean }) {
  const form = props.form
  const { meta, browsers } = inputs
  const { steps, rounds, baseline } = meta
  const title = form ? 'Single input retest' : 'Proxy setup retest'
  const unit = form ? 'µs per input' : 'ms per 1,000 records'
  const metric = form ? 'inputUs' : 'totalMs'
  const digits = form ? 2 : 3
  const date = new Date(meta.date).toLocaleDateString('en-US', { timeZone: 'Asia/Shanghai' })
  return (
    <section class="panel report proxy-report supplementary">
      <div class="report-tools">
        <h3>{title}</h3>
        <p>Paired medians · {unit}</p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">Browser</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
              <th scope="col">Time saved</th>
            </tr>
          </thead>
          <tbody>
            {engines.map((engine) => {
              const build = browsers[engine]
              const { before, bingo, improvementPct } = build.summary[metric]
              return (
                <tr>
                  <th scope="row">{build.name}</th>
                  <td>{before.toFixed(digits)}</td>
                  <td>{bingo.toFixed(digits)}</td>
                  <td>
                    {improvementPct == null
                      ? '—'
                      : (Math.abs(improvementPct) < 0.05 ? 0 : improvementPct).toFixed(1) + '%'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div class="report-meta">
        <span>
          {date} · {rounds} paired rounds · baseline {baseline}
        </span>
        <code>npm run bench:inputs</code>
      </div>
      <p class="suite-context">
        {form
          ? 'Each round measures ' +
            steps.toLocaleString('en-US') +
            ' input events including validation. All 1,000 field values, messages and identities are checked after each round.'
          : 'Every round uses fresh records and includes the first read and subscription at depth eight. Data creation and DOM work are excluded.'}{' '}
        The builds alternate order. Negative savings indicate a slowdown. This separate run keeps
        the original measurements above.
      </p>
    </section>
  )
}

function SubscriptionStudy() {
  const { workloads, meta } = subscriptions
  const labels = {
    pair: 'Two fields',
    membership: 'Two fields + in',
    three: 'Three fields',
    deep: 'Depth eight',
  }
  const mib = (bytes: number) => (bytes / 1048576).toFixed(2)
  return (
    <section class="panel report proxy-report supplementary subscription-study">
      <div class="report-tools">
        <h3>Retained subscriptions</h3>
        <p>Node.js · JS heap after collection · MiB</p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label="Retained subscriptions">
          <thead>
            <tr>
              <th scope="col">Reads per row</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
              <th scope="col">Saved</th>
            </tr>
          </thead>
          <tbody>
            {(Object.keys(labels) as (keyof typeof labels)[]).map((key) => {
              const { before, bingo } = workloads[key].medianBytes
              return (
                <tr>
                  <th scope="row">{labels[key]}</th>
                  <td>{mib(before)}</td>
                  <td>{mib(bingo)}</td>
                  <td>{before > 0 ? ((100 * (before - bingo)) / before).toFixed(1) + '%' : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div class="report-meta">
        <span>
          Node {meta.node} · Median of {meta.rounds} rounds
        </span>
        <code>npm run bench:subscriptions</code>
      </div>
      <p class="suite-context">
        This separate test measures live proxies, subscriptions and one effect per row for{' '}
        {meta.rows.toLocaleString('en-US')} records. It excludes the raw records and DOM. The second
        row also checks whether a key exists with the <code>in</code> operator.
      </p>
    </section>
  )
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

function firefoxRepeat(scene: Scene, metric: Metric) {
  const repeat = repeats.find((sample) => sample.browsers.firefox.scenes[scene])
  const heading = 'Firefox ' + scene + ' retest'
  if (repeat?.referenceDate !== snapshot.meta.date) return null
  const [title, unit] = metrics[metric]
  const first = snapshot.browsers.firefox.scenes[scene]
  const rerun = repeat.browsers.firefox.scenes[scene]
  return (
    <section class="panel report proxy-report">
      <div class="report-tools">
        <h3>{heading}</h3>
        <p>
          {title} · {unit}
        </p>
      </div>
      <div class="report-scroll" tabIndex={0}>
        <table aria-label={heading + ' · ' + title}>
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
        {metrics[metric][2] === 'Frames'
          ? 'The longest callback interval in the first run was ' +
            repeat.longest.ms.toFixed(1) +
            ' ms for ' +
            names[repeat.longest.id] +
            '. One slow frame cannot establish the cause.'
          : 'The isolated retest repeats the full run’s workload for all six implementations in Firefox. The paired test uses longer sweeps across the entire form.'}{' '}
        The main table keeps the original measurements.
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
      {scene === 'tree' && metric === 'cold' && <Supplemental cards={true} />}
      {scene === 'deep' && metric === 'update' && <Supplemental cards={false} />}
      {scene === 'deep' && metrics[metric][2] === 'Rendering' && <ProxyDetails />}
      {scene === 'deep' && metric === 'cold' && <PairedStudy form={false} />}
      {scene === 'form' && metric === 'update' && <PairedStudy form={true} />}
      {scene === 'deep' && metrics[metric][2] === 'Memory' && <SubscriptionStudy />}
      {(metrics[metric][2] === 'Frames' || (scene === 'form' && metric === 'update')) &&
        firefoxRepeat(scene, metric)}
      <div class="bench-note">
        <h3>Reading the results</h3>
        {scene === 'tree' && metric === 'cold' && (
          <p>
            The separate mount retest rotates all six orders of Vanilla JS and the two Bingo builds.
            It compares median times in fresh documents. Run <code>npm run bench:tree</code> to
            reproduce it.
          </p>
        )}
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
