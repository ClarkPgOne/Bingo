import { expect, it, vi } from 'vitest'
import { createRoot, mount, nextTick } from 'bingox'
import { createContext } from 'bingox/components'
import { reactive } from '@bingox/store'

it('keeps parent edits live after a consumer replaces a record with a shallow copy', async () => {
  const Profile = createContext({ count: 0, nested: { label: '' } })
  const host = document.createElement('main')
  let rename!: () => void
  let read!: () => ReturnType<typeof Profile.use>
  let proposal!: ReturnType<typeof Profile.use>
  function Editor() {
    const data = Profile.use()
    const change = Profile.useSetter()
    read = () => data
    return (
      <button
        onClick={() => {
          proposal = { ...data, count: data.count + 1 }
          change(proposal)
        }}
      >
        {data.count} {data.nested.label}
      </button>
    )
  }
  function Parent() {
    let data = { count: 1, nested: { label: 'one' } }
    Profile.provide(data, (next) => {
      data = next
    })
    rename = () => {
      data.nested.label = 'two'
    }
    return <Editor />
  }
  const dispose = mount(Parent, host)
  try {
    const childView = read().nested
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('2 one')
    rename()
    await nextTick()
    expect(host.textContent).toBe('2 two')
    expect(read().nested).toBe(childView)
    expect(proposal.nested).toBe(childView)
    expect(() => Reflect.set(proposal.nested, 'label', 'oops')).toThrow(/read-only/)
  } finally {
    dispose()
  }
})

it('restores provider references inside new cyclic records and arrays without editing consumer data', () => {
  type Node = { name: string; rows: Node[]; parent?: Node }
  const Tree = createContext<Node>({ name: '', rows: [] })
  const source = reactive<Node>({ name: 'root', rows: [{ name: 'old', rows: [] }] })
  const update = vi.fn<(value: Node) => void>()
  createRoot((dispose) => {
    Tree.provide(source, update)
    const tree = Tree.use()
    const setter = Tree.useSetter()
    setter(tree as Node)
    const next: Node = { name: 'new', rows: [tree.rows[0] as Node, tree.rows[0] as Node] }
    next.parent = next
    next.rows.push(next)
    setter(next)
    const accepted = update.mock.calls[1][0]
    expect(update.mock.calls[0][0]).toBe(source)
    expect(accepted.rows[0]).toBe(source.rows[0])
    expect(accepted.rows[1]).toBe(accepted.rows[0])
    expect(accepted.rows[2]).toBe(accepted)
    expect(accepted.parent).toBe(accepted)
    expect(next.rows[0]).toBe(tree.rows[0])
    expect(() => Reflect.set(next.rows[0], 'name', 'oops')).toThrow(/read-only/)
    dispose()
  })
})

it('preserves unrelated provider and default read-only views even through a nested writer', () => {
  const token = createContext({ nested: { value: 'default' } })
  const fallback = token.use()
  const model = { nested: { value: 'one' } }
  type State = typeof model
  const seen: State[] = []
  createRoot((dispose) => {
    token.provide(model, () => {})
    const outer = token.use()
    token.provide({ nested: { value: 'two' } }, (value) => seen.push(value))
    const local = token.use()
    const request = token.useSetter()
    for (const other of [outer, fallback, local]) request({ ...other })
    expect(seen[0].nested).toBe(outer.nested)
    expect(seen[1].nested).toBe(fallback.nested)
    for (const item of seen.slice(0, 2))
      expect(() => {
        item.nested.value = 'no'
      }).toThrow(/read-only/)
    seen[2].nested.value = 'ok'
    expect(local.nested.value).toBe('ok')
    expect(outer.nested.value).toBe('one')
    dispose()
  })
})

it('preserves array roots, non-enumerable and symbol fields without running getters', () => {
  type Item = { label: string }
  const List = createContext<Item[]>([])
  const source = [{ label: 'one' }]
  const get = vi.fn()
  const extra = Symbol('alias')
  createRoot((dispose) => {
    let next!: Item[]
    List.provide(source, (value) => {
      next = value
    })
    const rows = List.use()
    const item = rows[0]
    const list = Object.defineProperties([item], {
      alias: { value: item },
      [extra]: { value: item },
      custom: { get },
    })
    Object.freeze(list)
    List.useSetter()(list)
    expect(get).not.toHaveBeenCalled()
    expect(next[0]).toBe(source[0])
    expect(Reflect.get(next, 'alias')).toBe(source[0])
    expect(Reflect.get(next, extra)).toBe(source[0])
    expect(Object.getOwnPropertyDescriptor(next, 'custom')?.get).toBe(get)
    expect(Object.isFrozen(next)).toBe(true)
    expect(list[0]).toBe(item)
    dispose()
  })
})

it('never converts a view from an independent root into a mutable source', () => {
  const Shared = createContext({ nested: { value: 0 } })
  const source = { nested: { value: 1 } }
  const foreign = createRoot((dispose) => {
    Shared.provide(source, () => {})
    const state = Shared.use()
    dispose()
    return state
  })
  createRoot((dispose) => {
    const change = vi.fn<(value: typeof source) => void>()
    Shared.provide(source, change)
    const local = Shared.use()
    expect(local.nested).not.toBe(foreign.nested)
    const set = Shared.useSetter()
    set({ ...foreign })
    set({ ...local })
    expect(() => {
      change.mock.calls[0][0].nested.value++
    }).toThrow(/read-only/)
    expect(change.mock.calls[1][0].nested).toBe(source.nested)
    Shared.provide(foreign, change)
    Shared.useSetter()(Shared.use())
    expect(() => {
      change.mock.calls[2][0].nested.value++
    }).toThrow(/read-only/)
    expect(source.nested.value).toBe(1)
    dispose()
  })
})
