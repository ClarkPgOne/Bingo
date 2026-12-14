import {
  Cell,
  createRoot,
  effect,
  onCleanup,
  Reaction,
  untrack,
  type Signal,
} from '@bingo/reactivity'

import { append, Expression, fragment, type Child } from './children.js'
export { For, listBlock } from './list.js'
export { fragment, type Child } from './children.js'
export type { ForProps } from './list.js'
export type { DOMAttributes } from './jsx.js'

export type Component<Props = object> = (props: Props) => Child

const mounts = new WeakMap<Element, () => void>()
const svgNS = 'http://www.w3.org/2000/svg'

/** Mount owns the target's contents. Replacing a root disposes the old one first. */
export function mount(view: () => Child, target: string | Element) {
  const host = typeof target === 'string' ? document.querySelector(target) : target
  if (!host) throw new Error('Bingo: mount target not found: ' + target)
  mounts.get(host)?.()
  return createRoot((dispose) => {
    const result = view()
    const content = result instanceof Node ? result : fragment([result])
    // The hydration entry returns the existing host after claiming its children.
    if (content !== host) host.replaceChildren(content)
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
export function component<P extends object>(view: Component<P>, props: P): Child {
  return untrack(view, props)
}

function attribute(node: Element, key: string, value: unknown) {
  if (key === 'className') key = 'class'
  if (key === 'htmlFor') key = 'for'
  if (key === 'style' && value && typeof value === 'object') {
    const style = (node as HTMLElement).style
    style.cssText = ''
    for (const [name, v] of Object.entries(value)) {
      if (name.startsWith('--') || name.includes('-')) style.setProperty(name, String(v))
      else Object.assign(style, { [name]: v })
    }
    return
  }
  if ((key === 'value' || key === 'checked' || key === 'selected') && key in node) {
    const next = key === 'value' ? String(value ?? '') : Boolean(value)
    if (Reflect.get(node, key) !== next) Reflect.set(node, key, next)
    return
  }
  const literal =
    key.startsWith('aria-') ||
    key.startsWith('data-') ||
    key === 'contenteditable' ||
    key === 'draggable'
  if (value == null || (value === false && !literal)) node.removeAttribute(key)
  else node.setAttribute(key, value === true && !literal ? '' : String(value))
}

type Binding = Signal<unknown> | [() => unknown, (value: unknown) => void]
type Props = Record<string, string | boolean | (() => unknown) | Binding>

function listen(node: Element, name: string, handler: EventListener) {
  node.addEventListener(name, handler)
  onCleanup(() => node.removeEventListener(name, handler))
}

// One object owns observation, input dispatch and teardown. Member expressions can change
// their target, so the compiler keeps the getter/setter pair for those bindings.
class FieldBinding extends Reaction implements EventListenerObject {
  private readonly event: string
  constructor(
    private node: HTMLInputElement,
    private key: string,
    private source: Binding,
  ) {
    super()
    this.event = key === 'checked' || node.tagName === 'SELECT' ? 'change' : 'input'
    this.start()
    if (!this.stopped) node.addEventListener(this.event, this)
  }
  private read() {
    const src = this.source
    return Array.isArray(src) ? src[0]() : src.value
  }
  protected execute() {
    const node = this.node,
      value = this.read()
    if (this.key === 'checked') {
      if (node.checked !== Boolean(value)) node.checked = Boolean(value)
    } else {
      const next = String(value ?? '')
      if (node.value !== next) node.value = next
    }
  }
  handleEvent() {
    const src = this.source,
      node = this.node
    const checked = this.key === 'checked'
    const value = checked ? node.checked : node.value
    // Native checkbox and string changes already display the committed value.
    // Number normalization can change the text, so keep its normal notification.
    const numeric = !checked && typeof (src instanceof Cell ? src.peek() : this.read()) === 'number'
    if (!numeric && src instanceof Cell) return src.write(value, this)
    const next = numeric ? Number(value) : value
    if (Array.isArray(src)) src[1](next)
    else src.value = next
  }
  override stop() {
    this.node.removeEventListener(this.event, this)
    super.stop()
  }
}

/** A node argument fills a dynamic host in a cloned template. A null child list denotes one .value source. */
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
  data: Props | { readonly value: Child } | null,
  children: Child[] | (() => Child) | null,
  svg = false,
) {
  if (children === null) {
    const leaf = typeof tag === 'string' ? document.createElement(tag) : tag
    new Expression().insertSource(leaf, data as { readonly value: Child })
    return leaf
  }
  const node =
    typeof tag !== 'string'
      ? tag
      : svg
        ? document.createElementNS(svgNS, tag)
        : document.createElement(tag)
  if (typeof children === 'function') new Expression(children).insert(node, null, true)
  else for (const child of children) append(node, child)
  const props = data as Props | null
  if (props) bindProps(node, props)
  return node
}

function bindProps(node: Element, props: Props) {
  for (const key in props) {
    if (!Object.hasOwn(props, key)) continue
    const value = props[key]
    if (key.startsWith('bind:')) {
      new FieldBinding(node as HTMLInputElement, key.slice(5), value as Binding)
    } else if (/^on[A-Z]/.test(key)) {
      const event = key === 'onDoubleClick' ? 'dblclick' : key.slice(2).toLowerCase()
      listen(node, event, (e) => {
        const handler = (value as () => EventListener)()
        if (handler) handler.call(node, e)
      })
    } else if (key === 'ref') {
      const callback = (value as () => (el: Element) => void)()
      untrack(() => callback(node))
    } else if (typeof value === 'function') {
      effect(() => attribute(node, key, value()))
    } else {
      attribute(node, key, value)
    }
  }
}

/** Hoisted static subtrees are created lazily, then cloned without sharing DOM identity. */
export function template(make: () => Node): () => Node {
  let cached: Node | undefined
  return () => (cached ??= make()).cloneNode(true)
}
