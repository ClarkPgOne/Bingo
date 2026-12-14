export const FIELD_COUNT = 1000
const TREE_DEPTH = 5
export const LEAF_COUNT = 4 ** TREE_DEPTH

export function tree(makeLeaf) {
  const leaves = []
  function branch(depth) {
    if (!depth) {
      const leaf = makeLeaf('0')
      leaves.push(leaf)
      return leaf
    }
    return { children: Array.from({ length: 4 }, () => branch(depth - 1)) }
  }
  return { root: branch(TREE_DEPTH), leaves }
}

export const leafAt = (step) => (step * 37) % LEAF_COUNT

// Only the branch on the route to the changed leaf needs a new identity.
export function replaceLeaf(node, index, value, width = LEAF_COUNT) {
  if (width === 1) return { value }
  const children = node.children.slice()
  const subWidth = width / 4
  const direction = Math.floor(index / subWidth)
  children[direction] = replaceLeaf(children[direction], index % subWidth, value, subWidth)
  return { children }
}

export const path = [
  'account',
  'profile',
  'preferences',
  'display',
  'metrics',
  'daily',
  'total',
  'value',
]
export function records(make = (value) => value) {
  return Array.from({ length: FIELD_COUNT }, () =>
    make({
      account: {
        profile: { preferences: { display: { metrics: { daily: { total: { value: '0' } } } } } },
      },
    }),
  )
}

export function readRecord(row) {
  return row.account.profile.preferences.display.metrics.daily.total.value
}
export function writeRecord(row, value) {
  row.account.profile.preferences.display.metrics.daily.total.value = value
}
export function replaceRecord(row, value, depth = 0) {
  if (depth === path.length) return value
  const key = path[depth]
  return { ...row, [key]: replaceRecord(row[key], value, depth + 1) }
}

export function changeRecords(step, set) {
  const text = String(step)
  for (let i = step % 20; i < FIELD_COUNT; i += 20) set(i, text)
}

export const validate = (text) => (text === '' ? 'Empty' : 'Valid')
