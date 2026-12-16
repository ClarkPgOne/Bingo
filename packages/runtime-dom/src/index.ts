import {
  Cell,
  createRoot,
  effect,
  onCleanup,
  Reaction,
  untrack,
  type Signal,
} from '@bingo/reactivity'

import { append, Binding, fragment, reader, scalar, type Child } from './children.js'
export { For, listBlock } from './list.js'
export { fragment, type Child } from './children.js'
export type { ForProps } from './list.js'
export type { DOMAttributes } from './jsx.js'

export type Component<Props = object> = (props: Props) => Child

const mounts = new WeakMap<Element, () => void>()

/** Mount owns the target's contents. Replacing a root disposes the old one first. */
export function mount(view: () => Child, target: string | Element) {
  const host = typeof target === 'string' ? document.querySelector(target) : target
  if (!host) throw new Error('Bingo: missing mount target ' + target)
  mounts.get(host)?.()
  return createRoot((dispose) => {
    const result = view()
    // The hydration entry returns the existing host after claiming its children.
    if (result !== host) host.replaceChildren(result instanceof Node ? result : fragment([result]))
    mounts.set(host, dispose)
    onCleanup(() => {
      if (mounts.get(host) === dispose) {
        mounts.delete(host)
        host.replaceChildren()
      }
    })
    return dispose
  })
}

/** Component setup is isolated from the surrounding dynamic expression. */
export const component: <P extends object>(view: Component<P>, props: P) => Child = untrack

function attribute(node: Element, key: string, value: unknown) {
  if (key === 'className') key = 'class'
  if (key === 'htmlFor') key = 'for'
  if (key === 'style' && value && typeof value === 'object') {
    const style = (node as HTMLElement).style
    style.cssText = ''
    for (const [name, v] of Object.entries(value)) {
      if (/-/.test(name)) style.setProperty(name, String(v))
      else (style as unknown as Record<string, unknown>)[name] = v
    }
    return
  }
  if ((key === 'value' || key === 'checked' || key === 'selected') && key in node) {
    return setControl(node, key, value)
  }
  if (typeof value === 'boolean' && !/^(aria-|data-|contenteditable$|draggable$)/.test(key))
    value = value ? '' : null
  if (value == null) node.removeAttribute(key)
  else node.setAttribute(key, String(value))
}

function setControl(node: Element, key: string, value: unknown) {
  const next = key === 'value' ? String(value ?? '') : Boolean(value)
  if (Reflect.get(node, key) !== next) Reflect.set(node, key, next)
}

type FieldSource = Signal<unknown> | [() => unknown, (value: unknown) => void]
type Props = Record<string, string | boolean | (() => unknown) | FieldSource>

// One object owns observation, input dispatch and teardown. Member expressions can change
// their target, so the compiler keeps the getter/setter pair for those bindings.
class FieldBinding extends Reaction implements EventListenerObject {
  get #event() {
    return this.#key === 'checked' || this.#node.localName === 'select' ? 'change' : 'input'
  }
  readonly #node: HTMLInputElement
  readonly #key: 'value' | 'checked'
  readonly #source: FieldSource
  constructor(node: HTMLInputElement, key: 'value' | 'checked', source: FieldSource) {
    super()
    this.#node = node
    this.#key = key
    this.#source = source
    this.start()
    if (!this.stopped) node.addEventListener(this.#event, this)
  }
  #read() {
    const src = this.#source
    return Array.isArray(src) ? src[0]() : src.value
  }
  protected execute() {
    setControl(this.#node, this.#key, this.#read())
  }
  handleEvent() {
    const src = this.#source
    let value: string | boolean | number = this.#node[this.#key]
    // Native checkbox and string changes already display the committed value.
    // Number normalization can change the text, so keep its normal notification.
    const cell = src instanceof Cell
    if (this.#key === 'value' && typeof (cell ? src.peek() : this.#read()) === 'number')
      value = Number(value)
    else if (cell) return src.write(value, this)
    if (Array.isArray(src)) src[1](value)
    else src.value = value
  }
  override stop() {
    this.#node.removeEventListener(this.#event, this)
    super.stop()
  }
}

/** @internal The guard already read a property on this non-null branch input. */
export function element<T extends NonNullable<unknown>>(
  tag: string | HTMLElement,
  input: T,
  children: null,
  readBranch: (input: T) => Child,
): HTMLElement
/** A node argument fills a dynamic host in a cloned template. Three arguments with null children read .value. */
export function element(
  tag: string | HTMLElement,
  source: { readonly value: Child },
  children: null,
): HTMLElement
export function element(
  tag: string | HTMLElement,
  props: Props | null,
  children: Child[] | (() => Child),
  svg?: boolean,
): Element
export function element(
  tag: string | HTMLElement,
  data: unknown,
  children: Child[] | (() => Child) | null,
  mode?: boolean | ((input: unknown) => Child),
) {
  const node =
    typeof tag !== 'string'
      ? tag
      : mode === true
        ? document.createElementNS('http://www.w3.org/2000/svg', tag)
        : document.createElement(tag)
  if (children === null) {
    if (typeof mode === 'function') new Binding(mode, data).insert(node)
    else {
      // A direct scalar source owns the only child of its host. Subscribe once and keep
      // the exact text node so later writes leave manually inserted siblings intact.
      if (data && typeof data === 'object' && Cell.plain(data)) {
        const value = scalar(data.peek() as Child)
        if (value !== undefined) {
          const binding = new Binding()
          data.track(binding)
          binding.text = node.appendChild(document.createTextNode(value))
          return node
        }
      }
      // Keep the fallback property read separate from compiled branch readers.
      // Accessors must run with their original receiver on every tracked read.
      new Binding(() => reader(data)).insert(node)
    }
    return node
  }
  append(node, children)
  if (data) bindProps(node, data as Props)
  return node
}

function bindProps(node: Element, props: Props) {
  for (const key in props) {
    if (Object.hasOwn(props, key)) {
      const value = props[key]
      if (/^bind:/.test(key)) {
        new FieldBinding(
          node as HTMLInputElement,
          key.slice(5) as 'checked' | 'value',
          value as FieldSource,
        )
      } else if (/^on[A-Z]/.test(key)) {
        const event = key === 'onDoubleClick' ? 'dblclick' : key.slice(2).toLowerCase()
        const dispatch = (e: Event) => {
          const handler = (value as () => EventListener)()
          if (handler) handler.call(node, e)
        }
        node.addEventListener(event, dispatch)
        onCleanup(() => node.removeEventListener(event, dispatch))
      } else if (key === 'ref') {
        untrack((value as () => (el: Element) => void)(), node)
      } else if (typeof value === 'function') {
        effect(() => attribute(node, key, value()))
      } else {
        attribute(node, key, value)
      }
    }
  }
}

/** Hoisted static subtrees are created lazily, then cloned without sharing DOM identity. */
export function template(make: () => Node): () => Node {
  let cached: Node | undefined
  return () => (cached ??= make()).cloneNode(true)
}
