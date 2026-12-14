import { Cell, Reaction } from '@bingo/reactivity'

export type Child =
  | Node
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | readonly Child[]
  | (() => Child)
  | Block

/** Compiler-only mount instruction for children that can write straight into their parent. */
export class Block {
  constructor(readonly insert: (parent: Node, before: Node | null) => void) {}
}

/** Share the same node/region update code between arbitrary expressions and compiled rows. */
export abstract class Binding extends Reaction {
  declare protected text?: Text
  declare private startNode?: Comment
  declare private endNode?: Comment
  declare private initial?: Child

  protected abstract read(): Child
  insert(parent: Node, before: Node | null = null, sole = false) {
    this.start()
    // Only a new element with one child can use textContent without disturbing siblings.
    if (typeof this.initial === 'string') {
      if (sole && this.initial) {
        parent.textContent = this.initial
        // Capture our node now. User code can insert other children before the first update.
        if (this.firstDep) this.text = parent.firstChild as Text
        this.initial = undefined
        return
      }
      this.initial = this.text = document.createTextNode(this.initial)
    }
    // Insert large sibling groups as a unit to avoid repeating form owner bookkeeping.
    const content = this.initial
    if (Array.isArray(content)) {
      if (content.length >= 32) append(parent, fragment(content), before)
      else
        for (const child of content) {
          if (!before && child instanceof Node) parent.appendChild(child)
          else append(parent, child, before)
        }
    } else append(parent, content, before)
    this.initial = undefined
  }
  protected execute() {
    const value = this.read()
    // A first read without any subscriptions cannot change on its own. Insert its result
    // once, retaining only child cleanup tasks. Projected rows also update by explicit key.
    if (!this.firstDep && !this.text && !this.startNode && this instanceof Expression) {
      this.initial = value
      this.release()
      return
    }
    const simple =
      typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint'
    if (simple && !this.startNode) {
      const next = String(value)
      if (!this.text) this.initial = next
      else if (this.text.data !== next) this.text.data = next
      return
    }
    if (!this.startNode || !this.endNode) {
      this.startNode = document.createComment('')
      this.endNode = document.createComment('')
      if (this.text) {
        this.text.replaceWith(this.startNode, this.endNode)
        this.text = undefined
      } else this.initial = fragment([this.startNode, this.endNode])
    }
    const start = this.startNode,
      end = this.endNode
    while (start.nextSibling && start.nextSibling !== end) start.nextSibling.remove()
    append(end.parentNode!, value, end)
  }
}

export class Expression extends Binding {
  declare private getter?: () => Child
  declare private source?: { readonly value: Child }
  constructor(getter?: () => Child) {
    super()
    if (getter) this.getter = getter
  }
  // Keep the first signal text read off the general tracking path.
  insertSource(parent: Node, source: { readonly value: Child }) {
    this.source = source
    if (source instanceof Cell) {
      const value = source.peek()
      if (typeof value === 'string' || typeof value === 'number') {
        source.track(this)
        this.text = parent.appendChild(document.createTextNode(String(value)))
        return
      }
    }
    this.insert(parent, null, true)
  }
  override run() {
    // A direct string binding cannot change its dependencies. Other
    // values still need the ordinary region transition, tracking and cleanup.
    if (this.text && this.source instanceof Cell) {
      const value = this.source.peek()
      if (typeof value === 'string') {
        if (this.text.data !== value) this.text.data = value
        return
      }
    }
    super.run()
  }
  protected read() {
    const read = this.getter
    return read ? read() : this.source!.value
  }
  release() {
    this.getter = undefined
    this.source = undefined
    if (!this.tasks) this.stop()
  }
}

export function append(parent: Node, child: Child, before: Node | null = null) {
  if (child == null || typeof child === 'boolean') return
  if (typeof child === 'function') new Expression(child).insert(parent, before)
  else if (child instanceof Block) child.insert(parent, before)
  else if (Array.isArray(child)) for (const item of child) append(parent, item, before)
  else {
    const node = child instanceof Node ? child : document.createTextNode(String(child))
    if (before) parent.insertBefore(node, before)
    else parent.appendChild(node)
  }
}

export function fragment(children: Child[]) {
  const result = document.createDocumentFragment()
  for (const child of children) append(result, child)
  return result
}
