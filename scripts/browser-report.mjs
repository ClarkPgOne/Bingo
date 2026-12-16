const mib = (bytes) => (bytes === null ? '—' : (bytes / 1048576).toFixed(2))
const ms = (n) => n.toFixed(3)
const rate = (n) => n.toFixed(1)

const workloads = {
  tree: [
    'Recursive tree',
    'The tree has 1,024 leaves across six levels. One update changes one leaf.',
  ],
  deep: ['Deep state', 'Each update changes 50 of 1,000 records at a depth of eight properties.'],
  form: [
    'Large form',
    'One update dispatches a bubbling input event and settles validation in a form with 1,000 fields.',
  ],
}

// Only invoked once all summaries have been independently checked against the raw trials.
export function browserReport(meta, browsers, ids, brand = 'BingoX') {
  const labels = {
    native: 'Native JS',
    bingo: '**' + brand + '**',
    react: 'React',
    vue: 'Vue',
    solid: 'Solid',
  }
  const engines = [browsers.chrome, browsers.firefox, browsers.webkit]
  const v = meta.versions
  const runtime = ids.length === 2
  const command = runtime ? 'runtime' : 'current'
  const lines = [
    `# ${brand} browser comparison`,
    '',
    meta.date +
      ' · ' +
      meta.cpu +
      ' · ' +
      meta.platform +
      ' ' +
      meta.arch +
      ' · Playwright ' +
      v.playwright,
    '',
    engines.map((b) => b.name + ' ' + b.version).join(' · '),
    '',
    runtime
      ? 'Production bundles · 1,280 × 800'
      : 'React ' +
        v.react +
        ' · Vue ' +
        v.vue +
        ' · Solid ' +
        v.solid +
        ' · Production bundles · 1,280 × 800',
    '',
    '## First mount target',
    '',
    'This target covers a fresh document through DOM commit. Bundle loading, layout and paint are outside the timer. Ratios use the stored measurements before rounding for display.',
    '',
    `| Browser | Native ms | ${brand} ms | ${brand} / native | 1.5× limit ms | Within limit |`,
    '| --- | ---: | ---: | ---: | ---: | --- |',
  ]
  const row = (...values) => lines.push('| ' + values.join(' | ') + ' |')
  for (const b of engines) {
    const { native, bingo } = b.scenes.tree
    const limit = native.cold * 1.5
    row(
      b.name,
      ms(native.cold),
      ms(bingo.cold),
      limit ? (bingo.cold / native.cold).toFixed(2) + '×' : '—',
      ms(limit),
      !limit ? 'Unresolved' : bingo.cold <= limit ? 'Yes' : 'No',
    )
  }
  lines.push(
    '',
    '## Reading the measurements',
    '',
    '- Cold mounts use ' +
      meta.coldRounds +
      ' fresh documents. Warm mounts and commits use ' +
      meta.rounds +
      ' trials after ' +
      meta.warmups +
      ' warmups. Each mean drops the lowest and highest fifth, rounded down to whole trials.',
    '- RSS is the change in resident renderer memory for ' +
      meta.memoryCopies +
      ' mounted copies on macOS. Heap covers one copy after forced collection in Chrome or Chromium. Memory columns show medians across ' +
      meta.memoryRounds +
      ' trials in MiB. A dash marks unavailable data.',
    '- Loaded and idle FPS use ' +
      meta.frameCount +
      ' and ' +
      meta.idleCount +
      ' foreground animation callback intervals. P95 is the loaded frame interval in ms. A slow frame exceeds 1.5× the median idle interval.',
    '- Headless callback rates can differ from displayed frames on a device. The WebKit automation build can differ from Safari. Timer granularity and machine load affect these samples.',
  )
  for (const [scene, [name, detail]] of Object.entries(workloads)) {
    lines.push(
      '',
      '## ' + name,
      '',
      detail +
        ' The timing loop uses ' +
        meta.steps[scene] +
        ' updates per trial. The frame loop uses ' +
        meta.frameWork[scene] +
        ' updates per frame.',
    )
    for (const b of engines) {
      lines.push(
        '',
        '### ' + b.name,
        '',
        '| Framework | Cold ms | Warm ms | Update µs | RSS MiB | Heap MiB | FPS | Idle FPS | P95 ms | Slow % |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      )
      for (const id of ids) {
        const x = b.scenes[scene][id]
        row(
          labels[id],
          ms(x.cold),
          ms(x.mount),
          (x.update * 1000).toFixed(3),
          mib(x.rss),
          mib(x.heap),
          rate(x.fps),
          rate(x.idle),
          ms(x.frameP95),
          rate(x.slow),
        )
      }
    }
  }
  lines.push(
    '',
    '## Reproduction',
    '',
    'Run `npm run bench:' +
      command +
      '` for a new comparison or `npm run report:' +
      command +
      '` to recheck the [summary](browsers.json) and [raw samples](browsers-samples.json).',
    '',
    'Run fingerprint `' + meta.fingerprint + '`',
    '',
  )
  return lines.join('\n')
}
