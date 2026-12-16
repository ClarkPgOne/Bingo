import { effect, element, onCleanup, untrack, type Child, type Signal } from './index.js'

type Binding = Signal<unknown> | [() => unknown, (value: unknown) => void]
type Props = Record<string, string | boolean | (() => unknown) | Binding>

function read(binding: Binding) {
  return Array.isArray(binding) ? binding[0]() : binding.value
}

function write(binding: Binding, value: string | string[]) {
  if (Array.isArray(binding)) binding[1](value)
  else binding.value = value
}

function listen(node: Element, event: string, callback: EventListener) {
  // Let handlers on this control observe the new model during the same event.
  onCleanup(() => node.removeEventListener(event, callback, true))
  node.addEventListener(event, callback, true)
}

function committed(node: HTMLInputElement | HTMLTextAreaElement, binding: Binding) {
  let composing = false
  function commit() {
    if (read(binding) !== node.value) write(binding, node.value)
  }
  listen(node, 'compositionstart', () => {
    composing = true
  })
  listen(node, 'compositionend', () => {
    composing = false
    commit()
  })
  listen(node, 'input', (event) => {
    if (!composing && !(event as InputEvent).isComposing) commit()
  })
  effect(() => {
    const value = read(binding)
    if (typeof value !== 'string') throw new TypeError('BingoX: bind:committed expects a string')
    if (!composing && node.value !== value) node.value = value
  })
}

function values(binding: Binding) {
  const current = read(binding)
  if (!Array.isArray(current) || current.some((v) => typeof v !== 'string'))
    throw new TypeError('BingoX: bind:values expects an array of strings')
  return new Set<string>(current)
}

function multiple(node: HTMLSelectElement, binding: Binding, draft?: Set<string>) {
  if (!node.multiple) throw new TypeError('BingoX: bind:values requires a multiple select')
  function commit(selected?: Set<string>) {
    const previous = values(binding)
    const next = new Set<string>()
    for (const option of node.options) {
      const fixed =
        option.disabled ||
        (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled)
      const include = fixed
        ? previous.has(option.value)
        : selected
          ? selected.has(option.value)
          : option.selected
      if (include) next.add(option.value)
    }
    write(binding, [...next])
  }
  if (draft) untrack(() => commit(draft))
  listen(node, 'change', () => commit())
  function update() {
    const model = values(binding)
    for (const option of node.options) {
      const selected = model.has(option.value)
      if (option.selected !== selected) option.selected = selected
    }
  }
  effect(update)
  // Sync newly created or renamed options even if the selection did not change.
  const observer = new MutationObserver(update)
  observer.observe(node, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ['value'],
  })
  onCleanup(() => observer.disconnect())
}

/** Compiler entry for controls that need more than a scalar property binding. */
export function formElement(
  tag: string | HTMLElement,
  props: Props,
  children: Child[],
  draft?: Set<string>,
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const { 'bind:values': choices, 'bind:committed': text, ref, ...ordinary } = props
  const node = element(tag, ordinary, children)
  if (choices && node instanceof HTMLSelectElement) multiple(node, choices as Binding, draft)
  else if (text && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement))
    committed(node, text as Binding)
  else throw new TypeError('BingoX: incompatible form control')
  if (ref) {
    const callback = (ref as () => (element: Element) => void)()
    untrack(callback, node)
  }
  return node
}
