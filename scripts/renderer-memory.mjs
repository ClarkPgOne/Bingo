import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'
import { median } from './bench-browser.mjs'

// macOS WebContent is launched by XPC and can have launchd as its parent. Do not sum
// browser process trees or assume that the largest renderer belongs to the measured tab.
export function renderers(engine) {
  const names = {
    // The pinned headless shell shares its executable name across processes.
    // locate() identifies the renderer by its page CPU pulse and checks it twice.
    chrome: /(?:\/headless_shell|(?:Chrome|Chromium) Helper .*Renderer\))$/,
    firefox: /\/plugin-container$/,
    webkit: /\/com\.apple\.WebKit\.WebContent\.Development$/,
  }
  const rows = new Map()
  if (process.platform !== 'darwin') return rows
  const list = execFileSync('/bin/ps', ['-axo', 'pid=,rss=,time=,comm='], {
    encoding: 'utf8',
    maxBuffer: 8e6,
  })
  for (const row of list.split('\n')) {
    if (!names[engine].test(row)) continue
    const match = row.match(/^\s*(\d+)\s+(\d+)\s+([\d:.]+)\s+/)
    if (!match) continue
    const seconds = match[3].split(':').reduce((total, value) => total * 60 + Number(value), 0)
    rows.set(Number(match[1]), { rss: Number(match[2]) * 1024, seconds })
  }
  return rows
}

// Outside all timings, mark the active renderer using a short CPU pulse. Exclude
// pre-existing renderers, reject ambiguous cases and verify the same PID after mounting.
async function locate(page, engine, exclude) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const before = renderers(engine)
    await page.evaluate(() => {
      const start = performance.now()
      while (performance.now() - start < 110) {
        /* renderer CPU attribution only */
      }
    })
    const after = renderers(engine)
    const active = []
    for (const [pid, record] of after) {
      if (exclude.has(pid) || !before.has(pid)) continue
      if (record.seconds - before.get(pid).seconds >= 0.075) active.push(pid)
    }
    if (active.length === 1) return active[0]
    await delay(60)
  }
  throw Error('Cannot attribute a unique renderer to ' + engine)
}

export async function resident(page, engine, exclude, scene, copies) {
  if (process.platform !== 'darwin') return null
  const pid = await locate(page, engine, exclude)
  const sample = async () => {
    const measurements = []
    await delay(65)
    for (let n = 0; n < 3; n++) {
      const record = renderers(engine).get(pid)
      if (!record) throw Error('Renderer exited during RSS sample')
      measurements.push(record.rss)
      if (n < 2) await delay(15)
    }
    return measurements
  }
  const base = await sample()
  await page.evaluate(([scene, n]) => suite.mountCopies(scene, n), [scene, copies])
  const mounted = await sample()
  const same = await locate(page, engine, exclude)
  await page.evaluate((scene) => suite.releaseCopies(scene), scene)
  if (same !== pid) throw Error('Renderer changed during RSS sample')
  return { base, mounted, delta: median(mounted) - median(base) }
}

export async function heap(page, scene) {
  const cdp = await page.context().newCDPSession(page)
  const sample = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return (await cdp.send('Runtime.getHeapUsage')).usedSize
  }
  try {
    await delay(45)
    await cdp.send('HeapProfiler.collectGarbage')
    const base = await sample()
    await page.evaluate((scene) => {
      suite.mount(scene)
      void document.body.offsetHeight
    }, scene)
    const mounted = await sample()
    await page.evaluate(() => suite.dispose())
    return { base, mounted, delta: mounted - base }
  } finally {
    await cdp.detach()
  }
}
