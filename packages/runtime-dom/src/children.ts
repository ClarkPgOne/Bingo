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

// Preserve normal .value access on callable objects and short-circuited expressions.
export function reader(source: { readonly value: Child }) {
  return () => source.value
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
      // Only compiled branches carry a model. Reserve a queue slot up front
      // for other expressions and projected rows, which often update in bulk.
      if (input !== undefined) this.input = input
      else this.slot = undefined
      this.read = read
    }
  }

  insert(parent: Node, before: Node | null = null) {
    const content = this.start()
    // Small branches can write straight into the host. Keep the fragment path
    // for large sibling groups to avoid repeated form-owner work.
    if (Array.isArray(content)) {
      if (content.length >= 32) parent.insertBefore(fragment(content), before)
      else {
        for (const item of content) {
          if (!before && item instanceof Node) parent.appendChild(item)
          else append(parent, item, before)
        }
      }
    } else if (typeof content === 'string') {
      parent.insertBefore((this.text = document.createTextNode(content)), before)
    } else append(parent, content, before)
  }
  protected renderValue(value: Child): Child {
    const next = scalar(value)
    const text = this.text
    if (next !== undefined && (text || !this.startNode)) {
      if (!text) return next
      // Avoid two DOM reads during an equal-length run. A length mismatch
      // alone proves that a growing or shrinking string needs a write.
      if (sameWidth || text.length === next.length) {
        const old = text.data
        sameWidth = old.length === next.length
        if (old === next) return
      }
      text.data = next
      return
    }
    return this.region(value, text)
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
      this.read = reader(source)
    }
    super.run()
  }
  protected execute() {
    const read = this.read as (input?: unknown) => Child
    const value = this.input === undefined ? read() : read(this.input)
    if (this.firstDep || this.text || this.startNode) return this.renderValue(value)
    // A nonreactive result only needs its nested cleanup tasks. Avoid keeping
    // the getter and its input tree alive after the initial insertion.
    this.input = this.read = undefined
    if (!this.tasks) this.stop()
    // Static branches never rerun. Drop spare capacity in small cleanup lists
    // while avoiding an extra full copy for wide sibling groups.
    else if (Array.isArray(this.tasks) && this.tasks.length < 16) this.tasks = this.tasks.slice()
    return value
  }
}

export function append(parent: Node, child: Child, before: Node | null = null) {
  if (child instanceof Node) {
    parent.insertBefore(child, before)
  } else if (child == null || typeof child === 'boolean') return
  else if (typeof child === 'function') new Binding(child).insert(parent, before)
  else if (child instanceof Block) child.insert(parent, before)
  else if (Array.isArray(child)) for (const item of child) append(parent, item, before)
  else parent.insertBefore(document.createTextNode(String(child)), before)
}

export function fragment(children: Child[]) {
  const result = document.createDocumentFragment()
  append(result, children)
  return result
}
