// Preserve only the composition phase of a control while its island loads.
// The weak keys never hold on to removed controls or copy user input.
export type Preedits = WeakMap<Element, 'explicit' | 'implicit' | 'abandoned'>

let active: Preedits | undefined

export function preedit(node: Element) {
  return active?.get(node)
}

export function claimPreedits<T>(fields: Preedits, mount: () => T): T {
  const previous = active
  active = fields
  try {
    return mount()
  } finally {
    active = previous
  }
}
