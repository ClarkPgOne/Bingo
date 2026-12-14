import { create } from 'virtual:driver'
import { BRANCH_COUNT, LEAVES_PER_BRANCH, branchAt, replacement, widths } from './model.js'

const host = document.getElementById('app')

function assert(ok, message) {
  if (!ok) throw Error(message)
}

// Check element shape, order and text without counting framework marker comments.
// The top four levels (including all editable hosts) must survive every edit.
function inspect(versions) {
  assert(host.childElementCount === 1, 'Expected a single tree')
  const fixed = []
  const contents = []
  function visit(node, depth) {
    assert(node.localName === 'div', 'Expected a branch')
    fixed.push(node)
    if (depth > 0) {
      assert(node.childElementCount === 4, 'Unexpected branch width')
      for (const child of node.children) visit(child, depth - 1)
      return
    }
    const index = contents.length
    const version = versions[index]
    const sizes = widths(version)
    assert(node.childElementCount === sizes.length, 'Stale group count at branch ' + index)
    const elements = []
    let slot = 0
    let text = ''
    for (let i = 0; i < sizes.length; i++) {
      const group = node.children[i]
      assert(group.localName === 'div' && group.childElementCount === sizes[i], 'Wrong group shape')
      elements.push(group)
      for (const leaf of group.children) {
        const value = version ? String(version * LEAVES_PER_BRANCH + slot) : '0'
        assert(leaf.localName === 'span' && !leaf.childElementCount, 'Expected a leaf')
        assert(leaf.textContent === value, 'Stale leaf at ' + index + '/' + slot)
        text += value
        elements.push(leaf)
        slot++
      }
    }
    assert(slot === LEAVES_PER_BRANCH && node.textContent === text, 'Extra or missing leaf text')
    contents.push(elements)
  }
  visit(host.firstElementChild, 3)
  assert(contents.length === BRANCH_COUNT, 'Wrong number of editable hosts')
  return { fixed, contents }
}

function same(a, b) {
  return a.length === b.length && a.every((el, i) => el === b[i])
}

function checkIdentity(previous, current) {
  assert(same(previous.fixed, current.fixed), 'Replaced an ancestor or branch host')
  previous.contents.forEach((elements, i) => {
    if (elements) assert(same(elements, current.contents[i]), 'Replaced untouched branch ' + i)
  })
}

/** Return mean microseconds per committed edit. Timing includes fresh input generation. */
export async function run(steps) {
  if (!Number.isSafeInteger(steps) || steps < 1) throw RangeError('Expected a positive step count')
  assert(!host.hasChildNodes(), 'Previous tree is still mounted')
  const driver = create(host)
  try {
    const versions = new Array(BRANCH_COUNT).fill(0)
    const initial = inspect(versions)
    // Drop references to the subtrees about to change. They are free to be
    // reconciled in place or discarded, and are not retained by the test.
    for (let step = 1; step <= Math.min(steps, BRANCH_COUNT); step++)
      initial.contents[branchAt(step)] = null

    void host.offsetHeight
    const start = performance.now()
    for (let step = 1; step <= steps; step++) await driver.update(branchAt(step), replacement(step))
    const elapsed = performance.now() - start

    for (let step = 1; step <= steps; step++) versions[branchAt(step)] = step
    let current = inspect(versions)
    checkIdentity(initial, current)

    // A full sweep touches every list. Two isolated, untimed edits also prove
    // that all 63 peers keep their original nodes and the same host reacts again.
    for (const step of [steps + 1, steps + 1 + BRANCH_COUNT]) {
      const index = branchAt(step)
      const previous = current
      previous.contents[index] = null
      await driver.update(index, replacement(step))
      versions[index] = step
      current = inspect(versions)
      checkIdentity(previous, current)
    }
    return (elapsed * 1000) / steps
  } finally {
    driver.dispose()
    assert(!host.hasChildNodes(), 'Unmount left a tree behind')
  }
}
