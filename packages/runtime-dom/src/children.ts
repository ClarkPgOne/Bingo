import { type Cell, Reaction } from '@bingo/reactivity'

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

export function scalar(value: Child) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'bigint') return String(value)
}

// A shared reader preserves the receiver for accessors and callable sources.
export function reader(source: unknown): Child {
  return (source as { readonly value: Child }).value
}

// Sequential scalar writes often share an edit format. After a same-width
// edit, check the live string first. The hint never caches a node or value,
// and either branch still verifies the current DOM contents.
let sameWidth = false

/** Share the same node/region update code between arbitrary expressions and compiled rows. */
export class Binding extends Reaction<Child> {
  /** @internal A verified branch passes its model directly to a shared reader. */
  declare input?: unknown
  /** @internal The element helper creates this node directly for scalar signals. */
  declare text?: Text
  declare protected startNode?: Comment
  declare private endNode?: Comment
  declare private read?: ((input: unknown) => Child) | false

  // A projected row passes false and belongs to the list. A direct scalar
  // omits its reader and uses its first dependency as the only source.
  constructor(read?: ((input: unknown) => Child) | false, input?: unknown) {
    // Only expression readers need a parent link for detaching after setup.
    super(read !== false, !!read)
    if (read !== undefined) {
      // Compiled branches and shared property readers carry an input. Reserve a queue slot up front
      // for other expressions and projected rows, which often update in bulk.
      if (input !== undefined) this.input = input
      else this.slot = 0
      this.read = read
    }
  }

  insert(parent: Node, before: Node | null = null) {
    const content = this.start()
    // Link initial text directly, including empty strings. A fragment limits
    // repeated form-owner work when a branch has many children.
    if (typeof content === 'string')
      this.text = parent.insertBefore(document.createTextNode(content), before)
    else
      append(
        parent,
        Array.isArray(content) && content.length >= 32 ? fragment(content) : content,
        before,
      )
  }
  protected renderValue(value: Child): Child {
    const next = scalar(value)
    const text = this.text
    if (next === undefined || this.startNode) return this.region(value, text)
    if (!text) return next
    // Avoid two DOM reads during an equal-length run. A length mismatch
    // alone proves that a growing or shrinking string needs a write.
    if (sameWidth || text.length === next.length) {
      const old = text.data
      sameWidth = old.length === next.length
      if (old === next) return
    }
    text.data = next
  }
  // Keep comment creation and range replacement off the scalar update path.
  private region(value: Child, text?: Text) {
    let initial: DocumentFragment | undefined
    let start = this.startNode,
      end = this.endNode!
    if (!start) {
      start = this.startNode = document.createComment('')
      end = this.endNode = document.createComment('')
      if (text) {
        text.replaceWith(start, end)
        this.text = undefined
      } else initial = fragment([start, end])
    }
    while (start.nextSibling && start.nextSibling !== end) start.nextSibling.remove()
    append(end.parentNode!, value, end)
    return initial
  }

  override run() {
    // Keep the direct subscription for scalar edits. On the first structural
    // change, retain a reader before the general path unlinks the old source.
    if (this.read === undefined) {
      const source = this.firstDep as Cell<Child>
      const next = scalar(source.peek())
      if (next !== undefined) {
        this.renderValue(next)
        return
      }
      this.input = source
      this.read = reader
    }
    super.run()
  }
  protected execute() {
    const read = this.read as (input?: unknown) => Child
    const value = this.input !== undefined ? read(this.input) : read()
    if (this.firstDep || this.text || this.startNode) return this.renderValue(value)
    // A nonreactive result only needs its nested cleanup tasks. Avoid keeping
    // the getter and its input tree alive after the initial insertion.
    if (this.tasks) this.input = this.read = undefined
    else this.parent?.delete(this)
    return value
  }
}

export function append(parent: Node, child: Child, before: Node | null = null) {
  if (Array.isArray(child)) for (const item of child) append(parent, item, before)
  else if (child instanceof Node) {
    parent.insertBefore(child, before)
  } else if (child == null || typeof child === 'boolean') return
  else if (typeof child === 'function') new Binding(child).insert(parent, before)
  else if (child instanceof Block) child.insert(parent, before)
  else parent.insertBefore(document.createTextNode(String(child)), before)
}

export function fragment(children: Child[]) {
  const result = document.createDocumentFragment()
  append(result, children)
  return result
}
