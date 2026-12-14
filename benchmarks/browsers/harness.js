import { create } from 'virtual:driver'
import { mount, update, dispose, verify, fieldAt, inputAt } from '../complex/harness.js'
import { FIELD_COUNT, LEAF_COUNT, leafAt, validate } from '../complex/model.js'
export { verify, mount, dispose }

const host = document.getElementById('app')
const frame = () =>
  new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())))
function check(condition, message) {
  if (!condition) throw Error(message)
}
function checkMounted(scene) {
  check(
    host.querySelectorAll('span').length === (scene === 'tree' ? LEAF_COUNT : FIELD_COUNT),
    'wrong mounted count',
  )
}

export function cold(scene) {
  void host.offsetHeight
  const start = performance.now()
  mount(scene)
  const done = performance.now()
  void host.offsetHeight
  const measured = { cold: done - start, coldLayout: performance.now() - start }
  checkMounted(scene)
  dispose()
  return measured
}

export async function warm(scene, steps, layouts) {
  void host.offsetHeight
  const start = performance.now()
  mount(scene)
  const mounted = performance.now() - start
  void host.offsetHeight
  const t = performance.now()
  for (let i = 1; i <= steps; i++) await update(i)
  const commit = (performance.now() - t) / steps
  void host.offsetHeight
  const layoutStart = performance.now()
  for (let i = steps + 1; i <= steps + layouts; i++) {
    await update(i)
    void host.offsetHeight
  }
  const layout = (performance.now() - layoutStart) / layouts
  const stop = performance.now()
  dispose()
  const unmount = performance.now() - stop
  return { mount: mounted, update: commit, layout, unmount }
}

// Each operation in a frame uses the adapter's public flush/settlement path. Wait for
// the *following* frame too, so slow final work cannot disappear from the sample.
export async function frames(scene, work, count, idleCount) {
  check(document.visibilityState === 'visible', 'background document')
  const idle = [],
    times = [],
    workTimes = []
  for (let i = 0; i < 5; i++) await frame()
  let prev = await frame()
  for (let i = 0; i < idleCount; i++) {
    const now = await frame()
    idle.push(now - prev)
    prev = now
  }
  mount(scene)
  void host.offsetHeight
  let tick = 0
  async function apply() {
    for (let n = 0; n < work; n++) {
      ++tick
      // Write different fields within each frame. Flip valid/empty on the next sweep.
      const step =
        scene === 'form'
          ? ((tick - 1) % FIELD_COUNT) * 2 + 1 + (Math.floor((tick - 1) / FIELD_COUNT) % 2)
          : tick
      await update(step)
    }
  }
  for (let i = 0; i < 8; i++) {
    await frame()
    await apply()
  }
  prev = await frame()
  for (let i = 0; i < count; i++) {
    check(document.visibilityState === 'visible', 'document lost visibility during test')
    await apply()
    workTimes.push(performance.now() - prev)
    const now = await frame()
    times.push(now - prev)
    prev = now
  }
  checkMounted(scene)
  const values = host.querySelectorAll('span')
  const cycle = scene === 'tree' ? LEAF_COUNT : scene === 'deep' ? 20 : FIELD_COUNT
  for (let i = Math.max(1, tick - cycle + 1); i <= tick; i++) {
    if (scene === 'tree') check(values[leafAt(i)].textContent === String(i), 'stale tree')
    if (scene === 'deep')
      for (let j = i % 20; j < FIELD_COUNT; j += 20)
        check(values[j].textContent === String(i), 'stale deep field')
    if (scene === 'form') {
      const step = ((i - 1) % FIELD_COUNT) * 2 + 1 + (Math.floor((i - 1) / FIELD_COUNT) % 2)
      const field = values[fieldAt(step)]
      const text = inputAt(step)
      check(
        field.previousElementSibling.value === text && field.textContent === validate(text),
        'stale form',
      )
    }
  }
  dispose()
  return { idle, times, workTimes }
}

let copies = []
export function mountCopies(scene, n) {
  for (let i = 0; i < n; i++) {
    const root = document.createElement('section')
    host.appendChild(root)
    copies.push(create(root, scene))
  }
  return host.offsetHeight
}
export function releaseCopies(scene) {
  check(
    host.querySelectorAll('span').length ===
      copies.length * (scene === 'tree' ? LEAF_COUNT : FIELD_COUNT),
    'wrong memory fixture',
  )
  for (const driver of copies) driver.dispose()
  copies = []
  host.replaceChildren()
}
