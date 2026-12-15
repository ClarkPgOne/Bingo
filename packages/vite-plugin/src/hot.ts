export const hotId = 'virtual:bingo/hot'

// Pass ownership across a synchronous component call without touching props or globals.
// The callee consumes the handoff once. A keyed branch gets its own explicit enter.
// Calls from unkeyed branches, ambiguous rows or user code see no pending context.
export const hotSource = `
  let pending
  const inactive = {
    restore: (_, signal) => signal,
    control: (_, node) => node
  }
  export function enter(parent, key, view, render) {
    const prior = pending
    pending = parent === inactive || key === null ? undefined : { parent, key, view }
    try {
      return render()
    } finally {
      pending = prior
    }
  }
  export function claim(view, url) {
    if (!pending || pending.view !== view) return inactive
    const { parent, key } = pending
    pending = undefined
    // Vite adds a new timestamp query on each update.
    const prefix = JSON.stringify([key, new URL(url).pathname])
    return {
      restore: (field, signal) => parent.restore(prefix + field, signal),
      control: (field, node) => parent.control(prefix + field, node)
    }
  }
`
