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
  protected text?: Text
  private startNode?: Comment
  private endNode?: Comment
  private initial?: Child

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
    if (Array.isArray(this.initial) && this.initial.length >= 32)
      this.initial = fragment(this.initial)
    if (this.initial instanceof Node && !before) parent.appendChild(this.initial)
    else append(parent, this.initial, before)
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
  constructor(
    private getter?: () => Child,
    private source?: { readonly value: Child },
  ) {
    super()
  }
  // An ordinary signal read has a single, known dependency. Bypass temporary tracker
  // installation for the first text node. Later changes still use the full binding.
  insertSource(parent: Node) {
    const source = this.source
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
  protected read() {
    const read = this.getter
    return read ? read() : this.source!.value
  }
  release() {
    this.getter = undefined
    this.source = undefined
    if (!this.hasTasks) this.stop()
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
