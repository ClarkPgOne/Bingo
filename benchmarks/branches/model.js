export const BRANCH_COUNT = 64
export const LEAVES_PER_BRANCH = 16
const original = [4, 4, 4, 4]
const narrow = [3, 5, 8]
const wide = [2, 5, 1, 5, 3]

// The stride covers each of the 64 branches once per sweep. Reverse the phase
// at each sweep boundary so the same branch never receives the same shape twice.
export const branchAt = (step) => ((step - 1) * 37 + 17) % BRANCH_COUNT
export function widths(step) {
  if (!step) return original
  const phase = step - 1 + Math.floor((step - 1) / BRANCH_COUNT)
  return phase % 2 ? wide : narrow
}

// Every edit gets fresh groups and leaf objects, including positions a renderer
// can reconcile in place. Only the list at the edited branch is observable.
export function replacement(step) {
  let slot = 0
  return widths(step).map((length) => ({
    children: Array.from({ length }, () => ({
      value: step ? String(step * LEAVES_PER_BRANCH + slot++) : '0',
    })),
  }))
}

export function tree(editable) {
  const branches = []
  function build(depth) {
    if (depth) return { children: Array.from({ length: 4 }, () => build(depth - 1)) }
    const branch = editable(replacement(0), branches.length)
    branches.push(branch)
    return branch
  }
  return { root: build(3), branches }
}
