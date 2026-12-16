import { Reaction } from '@bingox/reactivity'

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

// Sequential scalar writes often share an edit format. After a same-width
// edit, check the live string first. The hint never caches a node or value,
// and either branch still verifies the current DOM contents.
let sameWidth = false

/** Share the same node/region update code between arbitrary expressions and compiled rows. */
export class Binding<Row extends object = never> extends Reaction<Child> {
  /** @internal A verified branch passes its model directly to a shared reader. */
  declare input?: unknown
  declare private text?: Text
  declare protected startNode?: Comment
  declare private endNode?: Comment
  declare protected reader?: ((input: unknown) => Child) | Row

  // A missing reader means a tracked .value access. Projected rows pass their list
  // descriptor here. They supply their own execute method and are owned by the list.
  constructor(
    read: ((input: unknown) => Child) | Row | undefined,
    input?: unknown,
    attached = true,
  ) {
    super(attached, false)
    // A shared branch that never updates needs no queue slot. Ordinary text
    // readers and projected rows reserve theirs for repeated updates.
    if (input !== undefined) this.input = input
    if (read) this.reader = read
    if (!read || input === undefined || !attached) this.slot = 0
  }

  insert(parent: Node, before: Node | null = null) {
    // Row descriptors live as long as their list, including rows with no reads.
    const content = this.start(typeof this.reader !== 'object')
    // Link initial text directly, including empty strings. A fragment limits
    // repeated form-owner work when a branch has many children.
    if (typeof content === 'string')
      // A form can have named controls shadowing both insertion methods.
      Node.prototype.insertBefore.call(
        parent,
        (this.text = document.createTextNode(content)),
        before,
      )
    else
      append(
        parent,
        Array.isArray(content) && content.length >= 32 ? fragment(content) : content,
        before,
      )
  }
  protected renderValue(value: Child): Child {
    const next =
      typeof value === 'string'
        ? value
        : typeof value === 'number' || typeof value === 'bigint'
          ? String(value)
          : undefined
    const text = this.text
    // A live text node and a region are mutually exclusive.
    if (next === undefined) return this.region(value, text)
    if (!text) return this.startNode ? this.region(value) : next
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

  protected execute() {
    const read = this.reader as ((input?: unknown) => Child) | undefined
    // Keep the actual receiver so proxies and getters participate in every read.
    const input = this.input
    const value = !read
      ? (input as { readonly value: Child }).value
      : input === undefined
        ? read()
        : read(input)
    if (this.text || this.startNode) return this.renderValue(value)
    if (this.firstDep) return typeof value === 'string' ? value : this.renderValue(value)
    // A nonreactive result only needs its nested cleanup tasks. Avoid keeping
    // the getter and its input tree alive after the initial insertion.
    if (this.tasks) this.input = this.reader = undefined
    return value
  }
}

export function append(parent: Node, child: Child, before: Node | null = null) {
  if (child instanceof Node) parent.insertBefore(child, before)
  else if (Array.isArray(child)) for (const item of child) append(parent, item, before)
  else if (child == null || typeof child === 'boolean') return
  else if (typeof child === 'function') new Binding(child).insert(parent, before)
  else if (child instanceof Block) child.insert(parent, before)
  else parent.insertBefore(document.createTextNode(String(child)), before)
}

export function fragment(children: Child[]) {
  const result = document.createDocumentFragment()
  append(result, children)
  return result
}
