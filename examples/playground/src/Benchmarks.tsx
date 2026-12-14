import { onCleanup } from '@bingo/core'
import { runSuite, scenarios, type Result } from '../../../benchmarks/list'
import { Icon } from './ui'
import { Comparison } from './Comparison'
import { Complex } from './Complex'
import { Browsers } from './Browsers'

function format(n: number) {
  return n < 0.1 ? '< 0.10 ms' : n.toFixed(2) + ' ms'
}

function Quick() {
  let size = 1000
  let busy = false
  let progress = 0
  let error = ''
  let results: Result[] = []
  const controller = new AbortController()
  onCleanup(() => controller.abort())

  async function run() {
    if (busy) return
    busy = true
    results = []
    error = ''
    try {
      results = await runSuite(size, (n) => (progress = n), controller.signal)
    } catch (e) {
      if (!controller.signal.aborted) error = String(e)
    } finally {
      busy = false
    }
  }
  return (
    <>
      <div class="quick-tools">
        <p>Compare Bingo and vanilla JS on a detached DOM tree in this browser.</p>
        <div class="bench-tools">
          <select
            aria-label="Row count"
            disabled={busy}
            value={size}
            onChange={(e) => {
              size = Number(e.currentTarget.value)
              results = []
            }}
          >
            <option value="1000">1,000 rows</option>
            <option value="10000">10,000 rows</option>
          </select>
          <button class="primary" disabled={busy} onClick={run}>
            <Icon name="play" size={15} />
            {busy
              ? progress
                ? 'Round ' + progress + '/5'
                : 'Warming up'
              : results.length
                ? 'Run again'
                : 'Run test'}
          </button>
        </div>
      </div>
      <section class="panel results">
        <div class="panel-heading">
          <h3>
            <Icon name="pulse" />
            Duration
          </h3>
          <span aria-live="polite">
            {busy ? 'Running' : results.length ? 'Median of 5 runs' : 'Ready'}
          </span>
        </div>
        <div class="result labels">
          <span>Operation</span>
          <span>
            <i></i>Bingo
          </span>
          <span>
            <i></i>Vanilla JS
          </span>
        </div>
        {scenarios.map((title, i) => (
          <div class="result">
            <strong>{title}</strong>
            {results.length ? (
              ['bingo', 'native'].map((id) => {
                const row = results[i]
                const value = id === 'bingo' ? row.bingo : row.native
                const ratio = value / Math.max(row.native, row.bingo, 0.1)
                return (
                  <div class="measurement">
                    <code>{format(value)}</code>
                    <div>
                      <span style={{ width: 100 * ratio + '%' }} />
                    </div>
                  </div>
                )
              })
            ) : (
              <>
                <span>—</span>
                <span>—</span>
              </>
            )}
          </div>
        ))}
      </section>
      {error && <p role="alert">{error}</p>}
      <div class="bench-note">
        <h3>Reading the results</h3>
        <p>
          After one warm-up, the two implementations alternate for five timed runs. Each value is
          the median time for that operation. Lower is faster. Both implementations create the full
          list and verify the updated content and row reuse. Bingo’s times include setting up and
          cleaning up reactive dependencies.
        </p>
        <p>
          The detached tree skips style calculation, layout and paint. Hardware, timer precision and
          background activity can affect the results. Use this test for local tuning.
        </p>
      </div>
    </>
  )
}

export function Benchmarks() {
  let view = 'browsers'
  return (
    <main class="container benchmark">
      <div class="intro">
        <div>
          <h1>
            Benchmarks<span class="period">.</span>
          </h1>
          <p>Compare rendering time, frame rate and memory use across browsers.</p>
        </div>
        <div class="tabs" role="group" aria-label="Benchmark suite">
          <button aria-pressed={view === 'browsers'} onClick={() => (view = 'browsers')}>
            <Icon name="preview" />
            Browsers
          </button>
          <button aria-pressed={view === 'complex'} onClick={() => (view = 'complex')}>
            <Icon name="pulse" />
            Workloads
          </button>
          <button aria-pressed={view === 'list'} onClick={() => (view = 'list')}>
            <Icon name="list" />
            Lists
          </button>
          <button aria-pressed={view === 'quick'} onClick={() => (view = 'quick')}>
            <Icon name="play" size={15} />
            Quick test
          </button>
        </div>
      </div>
      {view === 'browsers' ? (
        <Browsers />
      ) : view === 'complex' ? (
        <Complex />
      ) : view === 'list' ? (
        <Comparison />
      ) : (
        <Quick />
      )}
    </main>
  )
}
