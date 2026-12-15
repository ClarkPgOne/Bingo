import { expect, it } from 'vitest'
import { compile } from '@bingo/compiler'
import { element, mount, nextTick, signal, onCleanup, type Child } from '@bingo/core'
import { reactive } from '@bingo/store'

type Item = { value?: string; children?: Item[] }

function Tree(props: { node: Item }): JSX.Element {
  const node = props.node
  if (!node.children) return <span>{node.value}</span>
  return (
    <div>
      {node.children.map((child) => (
        <Tree node={child} />
      ))}
    </div>
  )
}

it('keeps setup getters untracked, map reads tracked and leaf subscriptions owned by the branch', async () => {
  const setup = signal(1)
  const text = signal('first')
  let reads = 0
  const leaf = {
    get children() {
      reads++
      void setup.value
      return undefined
    },
    get value() {
      return text.value
    },
  }
  const children = signal<Item[]>([leaf])
  const root = {
    get children() {
      return children.value
    },
  }
  const host = document.createElement('main')
  const dispose = mount(() => <Tree node={root} />, host)
  const first = host.querySelector('span')!
  expect(first.textContent).toBe('first')
  setup.value++
  text.value = 'updated'
  await nextTick()
  expect(reads).toBe(1)
  expect(host.querySelector('span')).toBe(first)
  expect(first.textContent).toBe('updated')
  children.value = [{ children: [{ value: 'new' }] }]
  await nextTick()
  expect(host.querySelector('div > div > span')!.textContent).toBe('new')
  text.value = 'detached'
  await nextTick()
  expect(first.textContent).toBe('updated')
  dispose()
  children.value = [leaf]
  await nextTick()
  expect(reads).toBe(1)
  expect(host.childNodes.length).toBe(0)
})

it('reads a custom map once per run and preserves its receiver and fresh callback identity', async () => {
  const items: Item[] = [{ value: 'one' }]
  const callbacks: Array<(child: Item) => Node> = []
  let reads = 0
  Object.defineProperty(items, 'map', {
    get() {
      reads++
      return function (this: Item[], render: (child: Item) => Node) {
        expect(this).toBe(items)
        callbacks.push(render)
        return [render(this[0])]
      }
    },
  })
  const refresh = signal(1)
  const root = {
    get children() {
      void refresh.value
      return items
    },
  }
  const host = document.createElement('main')
  const dispose = mount(() => <Tree node={root} />, host)
  refresh.value++
  await nextTick()
  expect(reads).toBe(2)
  expect(callbacks).toHaveLength(2)
  expect(callbacks[1]).not.toBe(callbacks[0])
  expect(host.textContent).toBe('one')
  dispose()
})

it('isolates the branch reader only for a forwarding self-map', () => {
  const source = `
    function Tree(props) {
      const node = props.node
      if (!node.children) return <span>{node.value}</span>
      return <div>{node.children.map(child => <Tree node={child}/>)}</div>
    }
    function Page(root) { return <Tree node={root}/> }
  `
  for (const prefix of ['', 'const Array = custom; ', 'const Reflect = custom; ']) {
    const { code } = compile(prefix + source)
    expect(code).toContain('function _renderBranch(node)')
    expect(code).toContain('("div", node, null, _renderBranch)')
    expect(code).toContain('node.children.map(child =>')
    expect(code).not.toContain('Array.prototype.map')
  }
  for (const altered of [
    source.replace('if (!node.children)', 'visit(node); if (!node.children)'),
    source.replace('!node.children', 'check(node)'),
    source.replace('node={child}', 'node={node}'),
    source.replace('child =>', '(child, index) =>'),
    source.replace('child =>', 'async child =>'),
    source.replace('node.children.map', 'node.children.flatMap'),
  ]) {
    expect(compile(altered).code, altered).not.toContain('renderBranch')
  }
})

it('releases old sparse and fragment-sized branches when a tracked parent changes', async () => {
  const rootText = signal('one')
  const leaf = {
    get value() {
      return rootText.value
    },
  }
  const many = Array.from({ length: 33 }, () => leaf)
  const sparse: Item[] = []
  sparse[3] = leaf
  const children = signal<Item[]>([{ children: many }, { children: sparse }])
  const root = {
    get children() {
      return children.value
    },
  }
  const host = document.createElement('section')
  const dispose = mount(() => <Tree node={root} />, host)
  const old = Array.from(host.querySelectorAll('span'))
  expect(old).toHaveLength(34)
  children.value = [{ children: [leaf] }]
  rootText.value = 'next'
  await nextTick()
  expect(host.textContent).toBe('next')
  expect(old.every((node) => node.textContent === 'one')).toBe(true)
  rootText.value = 'final'
  await nextTick()
  expect(host.textContent).toBe('final')
  dispose()
  expect(host.childNodes).toHaveLength(0)
})

it('retains only the current recursive branch when one signal owns several leaf bindings', async () => {
  const shared = signal('A')
  const branch = { children: [shared, shared] }
  const groups = signal([branch, branch])
  const root = {
    get children() {
      return groups.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(() => <Tree node={root} />, host)
  const leaves = [...host.querySelectorAll('span')]
  expect(leaves).toHaveLength(4)
  groups.value = [{ children: [shared] }]
  shared.value = 'B'
  await nextTick()
  expect(host.textContent).toBe('B')
  expect(leaves.every((node) => node.textContent === 'A')).toBe(true)
  const last = host.querySelector('span')!
  const text = last.firstChild
  last.prepend('prefix')
  shared.value = 'C'
  await nextTick()
  expect(last.lastChild).toBe(text)
  expect(last.textContent).toBe('prefixC')
  shared.value = 'D'
  stop()
  await nextTick()
  expect(last.textContent).toBe('prefixC')
  expect(host.childNodes).toHaveLength(0)
})

it('reads callable sources without invoking them and keeps direct scalar transitions live', async () => {
  const value = signal<bigint | string | HTMLElement>(1n)
  const callable = Object.defineProperty(
    () => {
      throw new Error('unexpected call')
    },
    'value',
    { get: () => value.value },
  ) as unknown as typeof value
  const host = document.createElement('main')
  const stop = mount(() => [element('b', callable, null), element('i', value, null)], host)
  try {
    expect(host.textContent).toBe('11')
    const first = host.querySelector('i')!.firstChild
    value.value = ''
    await nextTick()
    expect(host.textContent).toBe('')
    expect(host.querySelector('i')!.firstChild).toBe(first)
    value.value = 42n
    await nextTick()
    expect(host.textContent).toBe('4242')
    value.value = document.createElement('u')
    await nextTick()
    expect(host.querySelector('u')).toBe(value.value)
    value.value = 'done'
    await nextTick()
    expect(host.textContent).toBe('donedone')
  } finally {
    stop()
  }
})

it('reads the value of falsy primitive sources without detaching the binding', () => {
  const host = document.createElement('main')
  for (const model of [false, '', NaN, 0, 0n]) {
    const data = model as unknown as { value?: string }
    const stop = mount(() => <span>{data.value}</span>, host)
    expect(host.firstElementChild?.textContent).toBe('')
    stop()
  }
})

it('preserves read-only control properties when applying ordinary attributes', () => {
  const field = document.createElement('custom-field')
  Object.defineProperty(field, 'value', { get: () => 'read-only' })
  expect(element(field, { value: 'different' }, [])).toBe(field)
  expect(Reflect.get(field, 'value')).toBe('read-only')
})

it('inserts mixed branch results before a live boundary at the fragment threshold', async () => {
  const host = document.createElement('main')
  const size = signal(31)
  const label = signal('A')
  const tail = document.createElement('footer')
  tail.textContent = 'tail'
  const stop = mount(
    () => [
      () => {
        const count = size.value
        if (!count) return null
        return () => [
          element('b', label, null),
          0,
          false,
          [document.createTextNode('end')],
          ...Array.from({ length: count - 4 }, () => document.createElement('i')),
        ]
      },
      tail,
    ],
    host,
  )
  try {
    const first = host.querySelector('b')!
    expect(host.querySelectorAll('i')).toHaveLength(27)
    expect(host.textContent).toBe('A0endtail')
    size.value = 32
    label.value = 'B'
    await nextTick()
    expect(host.lastChild).toBe(tail)
    expect(first.textContent).toBe('A')
    expect(host.querySelectorAll('i')).toHaveLength(28)
    expect(host.textContent).toBe('B0endtail')
    size.value = 0
    await nextTick()
    expect(host.textContent).toBe('tail')
  } finally {
    stop()
  }
})

it('detaches the first scalar binding while its shared source still has a queued update', async () => {
  const label = signal('')
  const first = document.createElement('main')
  const second = document.createElement('main')
  const stopFirst = mount(() => <b>{label.value}</b>, first)
  const stopSecond = mount(() => <i>{label.value}</i>, second)
  const original = first.firstChild!.firstChild!
  const live = second.firstChild!.firstChild!
  try {
    label.value = 'changed'
    stopFirst()
    await nextTick()
    expect(original.textContent).toBe('')
    expect(live.textContent).toBe('changed')
    label.value = 'again'
    await nextTick()
    expect(second.firstChild!.firstChild).toBe(live)
    expect(live.textContent).toBe('again')
  } finally {
    stopFirst()
    stopSecond()
  }
})

it('projects private recursive declarations and arrows with either conditional direction', () => {
  const branch = '<section>{item.children.map(child => <Branch node={child}/>)}</section>'
  const leaf = '<b>{item.value}</b>'
  for (const source of [
    `function Branch({node: item}) { return item.children ? ${branch} : ${leaf} }`,
    `const Branch = ({node: item}) => !item.children ? ${leaf} : ${branch}`,
    `function Branch(p) { const item=p.node; return item.children ? ${branch} : ${leaf} }`,
    `function Branch(p) { const {node:item}=p; return item.children ? ${branch} : ${leaf} }`,
    `const Branch = p => { const {node:item}=p; if (!item.children) return ${leaf}; return ${branch} }`,
    `const Branch = ({node: item}) => { if (!item.children) return ${leaf}; return ${branch} }`,
  ]) {
    const { code } = compile(source + ';function Page(root) {return <Branch node={root}/>}')
    expect(code).toContain('function _renderBranch(item)')
    expect(code).toContain('("b", item, null)')
    expect(code).toContain('item.children.map(child => _bg_component(Branch, child))')
    expect(code).toContain('(Branch, root)')
    expect(code).not.toContain('"node"')
  }
})

it('retains destructuring for unproven recursion and other runtime targets', () => {
  const source = `
    const Branch = ({node}) => node.children
      ? <div>{node.children.map(child => <Branch node={child}/>)}</div>
      : <b>{node.value}</b>
    function Page(root) {return <Branch node={root}/>}
  `
  for (const altered of [
    source.replace('const Branch', 'let Branch'),
    source.replace('const Branch', 'export const Branch'),
    source.replace('({node})', 'async ({node})'),
    source.replace('child =>', 'async child =>'),
    source.replace('({node})', '({[key]: node})'),
    source.replace('({node})', '({node, extra})'),
    source + ';function hidden(){ return eval("Branch") }',
    source.replace('({node})', '({node = getDefault()})'),
    source.replace('({node})', '({node, ...rest})'),
    source.replace('node={root}', 'node={root.current}'),
    source.replace('node={child}', 'node={node}'),
    source.replace('node.children.map', 'node.children.flatMap'),
    source + ';export {Branch}',
    source + ';expose(Branch)',
  ]) {
    const { code } = compile(altered)
    expect(code, altered).not.toContain('_renderBranch')
    expect(code, altered).toContain('"node"')
  }
  for (const mode of [
    { hot: true },
    { server: true },
    { hydrate: true },
    { debug: true },
    { runtime: 'custom' },
  ]) {
    const { code } = compile(source, mode)
    expect(code).not.toContain('_renderBranch')
    expect(code).toContain('"node"')
  }
})

it('tracks live recursive arrays without subscribing setup reads in a destructured arrow', async () => {
  const Branch = ({ node }: { node: Item }): JSX.Element =>
    node.children ? (
      <section>
        {node.children.map((child) => (
          <Branch node={child} />
        ))}
      </section>
    ) : (
      <b>{node.value}</b>
    )
  const initial = signal('a')
  const extra = signal('b')
  const reads = signal(0)
  let checks = 0
  const guarded: Item = {
    get children() {
      checks++
      void reads.value
      return undefined
    },
    get value() {
      return extra.value
    },
  }
  const rows = signal<Item[]>([initial, guarded, initial])
  const root = {
    get children() {
      return rows.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(() => <Branch node={root} />, host)
  try {
    expect(host.textContent).toBe('aba')
    reads.value++
    initial.value = 'z'
    await nextTick()
    expect(checks).toBe(1)
    expect(host.textContent).toBe('zbz')
    const removed = host.querySelectorAll('b')[1]
    rows.value = [{ children: [initial] }]
    await nextTick()
    extra.value = 'gone'
    initial.value = 'new'
    await nextTick()
    expect(removed.textContent).toBe('b')
    expect(host.textContent).toBe('new')
  } finally {
    stop()
  }
  expect(host.childNodes.length).toBe(0)
})

it('keeps arrow initialization order, nested shadows and generated helper names separate', () => {
  const { code } = compile(`
    const early = () => <Branch node={data}/>
    const data = {}
    const Branch = ({node:_renderBranch}) => _renderBranch.children
      ? <div>{_renderBranch.children.map(child => <Branch node={child}/>)}</div>
      : <b>{_renderBranch.value}</b>
    function Inner(Branch, child) { return <Branch node={child} /> }
  `)
  expect(code.indexOf('const early =')).toBeLessThan(code.indexOf('const Branch ='))
  expect(code).toContain('const Branch = _renderBranch =>')
  expect(code).toContain('return _bg_element("div", _renderBranch, null, _renderBranch2)')
  expect(code).toContain('function _renderBranch2(_renderBranch)')
  expect(code).toContain('"node": child')
})

it('promotes a shared scalar to a tracked child region only while mounted', async () => {
  const source = signal<Child>('start')
  const inner = signal(1)
  const first = document.createElement('main')
  const second = document.createElement('main')
  const stopFirst = mount(() => element('b', source, null), first)
  const stopSecond = mount(() => element('i', source, null), second)
  const initial = first.firstElementChild!.firstChild!
  first.firstElementChild!.prepend('prefix')
  let disposed = 0
  try {
    source.value = 2n
    await nextTick()
    expect(first.firstElementChild!.lastChild).toBe(initial)
    expect(initial.textContent).toBe('2')
    source.value = () => {
      onCleanup(() => disposed++)
      return ['value ', inner.value]
    }
    await nextTick()
    expect(first.textContent).toBe('prefixvalue 1')
    expect(second.textContent).toBe('value 1')

    inner.value++
    stopSecond()
    await nextTick()
    expect(disposed).toBe(2)
    expect(first.textContent).toBe('prefixvalue 2')
    source.value = 'final'
    await nextTick()
    expect(disposed).toBe(3)
    expect(first.textContent).toBe('prefixfinal')
    inner.value++
    await nextTick()
    expect(first.textContent).toBe('prefixfinal')
    expect(second.textContent).toBe('')
  } finally {
    stopFirst()
    stopSecond()
  }
})

it('keeps cleanup order for static branches with independently stopped children', async () => {
  const host = document.createElement('main')
  const current = signal('first')
  const log: string[] = []
  let stopChild: () => void
  const stop = mount(
    () =>
      element('section', null, () => {
        onCleanup(() => log.push('first'))
        const inner = document.createElement('aside')
        stopChild = mount(() => {
          onCleanup(() => log.push('inner'))
          return element('span', current, null)
        }, inner)
        const last = () => log.push('last')
        onCleanup(last)
        onCleanup(last)
        return [inner, element('i', current, null)]
      }),
    host,
  )
  const removed = host.querySelector('span')!
  try {
    expect(host.textContent).toBe('firstfirst')
    current.value = 'next'
    stopChild!()
    await nextTick()
    expect(host.textContent).toBe('next')
    expect(removed.textContent).toBe('first')
    expect(log).toEqual(['inner'])
  } finally {
    stop()
  }
  expect(log).toEqual(['inner', 'last', 'last', 'first'])
  expect(host.childNodes.length).toBe(0)
})

it('uses the actual result of a custom map even when it changes shape', async () => {
  const show = signal(false)
  const item = signal('A')
  const items: Item[] = [item]
  Object.defineProperty(items, 'map', {
    value(render: (child: Item) => Node) {
      return show.value ? ['[', [render(item)], false, ']'] : 'empty'
    },
  })
  const root = { children: items }
  const host = document.createElement('main')
  const stop = mount(() => <Tree node={root} />, host)
  try {
    expect(host.textContent).toBe('empty')
    show.value = true
    await nextTick()
    const old = host.querySelector('span')!
    expect(host.textContent).toBe('[A]')
    show.value = false
    item.value = 'B'
    await nextTick()
    expect(host.textContent).toBe('empty')
    expect(old.textContent).toBe('A')
  } finally {
    stop()
  }
})

it('preserves array species, inherited items and the initial map length across setup mutations', () => {
  const items = new Array<Item>(4)
  const sizes: number[] = []
  class Mapped extends Array<Node> {
    constructor(size: number) {
      super(size)
      sizes.push(size)
    }
  }
  Object.defineProperty(items, 'constructor', { value: { [Symbol.species]: Mapped } })
  const proto = Object.create(Array.prototype)
  proto[1] = { value: 'inherited' }
  Object.setPrototypeOf(items, proto)
  items[0] = {
    get children() {
      delete items[2]
      items[3] = { value: 'added' }
      items.push({ value: 'outside' })
      return undefined
    },
    value: 'first',
  }
  items[2] = { value: 'deleted' }
  const root = { children: items }
  const host = document.createElement('main')
  const stop = mount(() => <Tree node={root} />, host)
  try {
    expect(sizes).toEqual([4])
    expect([...host.querySelectorAll('span')].map((el) => el.textContent)).toEqual([
      'first',
      'inherited',
      'added',
    ])
  } finally {
    stop()
  }
})

it('tracks missing array positions and length while preserving leaf-only updates', async () => {
  const items = reactive<Item[]>(new Array(2))
  items[1] = { value: 'B' }
  const root = { children: items }
  const host = document.createElement('main')
  const stop = mount(() => <Tree node={root} />, host)
  try {
    expect(host.textContent).toBe('B')
    items[0] = { value: 'A' }
    await nextTick()
    expect(host.textContent).toBe('AB')
    const last = host.querySelectorAll('span')[1]
    const removed = items[1]
    removed.value = 'C'
    await nextTick()
    expect(host.querySelectorAll('span')[1]).toBe(last)
    expect(host.textContent).toBe('AC')
    items.length = 1
    await nextTick()
    removed.value = 'gone'
    await nextTick()
    expect(last.textContent).toBe('C')
    expect(host.textContent).toBe('A')
  } finally {
    stop()
  }
})

it('cleans up completed and failing children if recursive setup throws during a map', async () => {
  const log: string[] = []
  const label = signal('first')
  let reads = 0
  const root: Item = {
    children: [
      {
        get children() {
          onCleanup(() => log.push('first'))
          return undefined
        },
        get value() {
          reads++
          return label.value
        },
      },
      {
        get children(): never {
          onCleanup(() => log.push('failed'))
          label.value = 'queued'
          throw new Error('invalid branch')
        },
      },
    ],
  }
  const host = document.createElement('main')
  expect(() => mount(() => <Tree node={root} />, host)).toThrow('invalid branch')
  await nextTick()
  expect(log).toEqual(['failed', 'first'])
  expect(reads).toBe(1)
  expect(host.childNodes.length).toBe(0)
})

it('shares a branch reader for repeated, stable prop access and a single-return callback', () => {
  const source = `
    function Branch(props) {
      if (props.node.children) {
        return <div>{props.node.children.map(child => { return <Branch node={child}/> })}</div>
      } else {
        return <span>{props.node.value}</span>
      }
    }
    function Page(root) { return <Branch node={root} /> }
  `
  const { code } = compile(source)
  expect(code).toContain('("div", props, null, _renderBranch)')
  expect(code).toContain('("span", props, null)')
  expect(code).toContain('props.children.map(child =>')
  expect(code).toContain('(Branch, child)')
  expect(code).not.toContain('props.node')
  const arrow = source.replace('function Branch(props)', 'const Branch = (props) =>')
  expect(compile(arrow).code).toContain('("div", props, null, _renderBranch)')
  const short = `
    const Branch = props => props.node.children
      ? <div>{props.node.children.map(child => <Branch node={child}/>)}</div>
      : <span>{props.node.value}</span>
    function Page(root) {return <Branch node={root}/>}
  `
  expect(compile(short).code).toContain('("div", props, null, _renderBranch)')
  expect(compile(short.replace('props.node.value', 'props.label.value')).code).not.toContain(
    '_renderBranch',
  )
  expect(code).not.toContain('"node":')
  for (const altered of [
    source.replace('props.node.value', 'props.other.value'),
    source.replace('props.node.value', 'props.node'),
    source.replace('props.node.value', 'props["node"].value'),
    source.replace('props.node.children.map', 'props.other.children.map'),
    source.replace('return <Branch node={child}', 'visit(child); return <Branch node={child}'),
    source.replace('return <span>', 'log(props); return <span>'),
    source.replace('node={root}', 'node={root.value}'),
    source + ';export { Branch }',
  ]) {
    const { code } = compile(altered)
    expect(code, altered).not.toContain('_renderBranch')
    expect(code, altered).toContain('"node"')
  }
  for (const mode of [
    { hot: true },
    { debug: true },
    { hydrate: true },
    { server: true },
    { runtime: 'custom' },
  ]) {
    expect(compile(source, mode).code).not.toContain('_renderBranch')
  }
})

it('keeps independent models for sibling branches using the same compiled reader', async () => {
  const Branch = (props: { item: Item }): JSX.Element =>
    props.item.children ? (
      <section>
        {props.item.children.map((child) => (
          <Branch item={child} />
        ))}
      </section>
    ) : (
      <b>{props.item.value}</b>
    )
  const leftText = signal('left')
  const rightText = signal('right')
  const leftChildren = signal<Item[]>([leftText])
  const rightChildren = signal<Item[]>([rightText])
  const left = {
    get children() {
      return leftChildren.value
    },
  }
  const right = {
    get children() {
      return rightChildren.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <div>
        <Branch item={left} />
        <Branch item={right} />
      </div>
    ),
    host,
  )
  const [a, b] = host.querySelectorAll('b')
  try {
    expect(host.textContent).toBe('leftright')
    leftChildren.value = [{ children: [rightText] }]
    leftText.value = 'gone'
    await nextTick()
    expect(a.textContent).toBe('left')
    expect(host.textContent).toBe('rightright')
    expect(host.lastElementChild!.lastElementChild!.firstElementChild).toBe(b)
    rightText.value = 'new'
    await nextTick()
    expect(host.textContent).toBe('newnew')
    rightChildren.value = []
    await nextTick()
    expect(host.textContent).toBe('new')
  } finally {
    stop()
  }
  expect(host.childNodes.length).toBe(0)
})

it('keeps zero arguments for ordinary readers and one input for branch readers', async () => {
  const host = document.createElement('main')
  const tick = signal(0)
  const input = { prefix: 'b' }
  const counts: number[] = []
  const stop = mount(
    () => [
      element('span', null, function (this: void) {
        expect(this).toBeUndefined()
        counts.push(arguments.length)
        return tick.value
      }),
      element('div', input, null, function (this: void, model) {
        expect(this).toBeUndefined()
        expect(model).toBe(input)
        counts.push(arguments.length)
        return model.prefix + tick.value
      }),
    ],
    host,
  )
  try {
    expect(host.textContent).toBe('0b0')
    tick.value = 1
    await nextTick()
    expect(host.textContent).toBe('1b1')
    expect(counts).toEqual([0, 1, 0, 1])
  } finally {
    stop()
  }
})

it('cancels a direct leaf on its first queued edit without cancelling a sibling root', async () => {
  const first = signal<string | Node>('old')
  const second = signal('untouched')
  const host = document.createElement('main')
  const other = document.createElement('section')
  const stop = mount(() => element('span', first, null), host)
  const done = mount(() => element('span', second, null), other)
  const detached = host.firstElementChild!
  try {
    first.value = 'pending'
    second.value = 'once'
    first.value = document.createElement('em')
    stop()
    second.value = 'settled'
    await nextTick()
    expect(detached.textContent).toBe('old')
    expect(detached.childElementCount).toBe(0)
    expect(other.textContent).toBe('settled')
    expect(host.childNodes).toHaveLength(0)
    const fresh = mount(() => element('span', first, null), host)
    try {
      expect(host.querySelector('em')).toBe(first.value)
      first.value = 'restored'
      await nextTick()
      expect(host.textContent).toBe('restored')
      expect(detached.textContent).toBe('old')
    } finally {
      fresh()
    }
  } finally {
    stop()
    done()
  }
})

it('only elides a local destructuring declaration for a proven single-prop recursion', () => {
  const source = `
    function NodeView(props) {
      const {node} = props
      if (!node.children) return <span>{node.value}</span>
      return <div>{node.children.map(child => <NodeView node={child}/>)}</div>
    }
    function Page(root) { return <NodeView node={root}/> }
  `
  const code = compile(source).code
  expect(code).toContain('function NodeView(node)')
  expect(code).toContain('function _renderBranch(node)')
  expect(code).not.toContain('props')
  for (const altered of [
    source.replace('{node}', '{node = fallback()}'),
    source.replace('{node}', '{node, ...rest}'),
    source.replace('{node}', '{node, extra}'),
    source.replace('{node}', '{[key]:node}'),
    source.replace('{node}', '{__proto__:node}').replaceAll('node={', '__proto__={'),
    source.replace('const {node}', 'let {node}'),
    source.replace('= props', '= props, alias = node'),
    source.replace('= props', '= props.node'),
    source.replace('= props', '= props; log(props)'),
    source.replace('node={child}', 'node={node}'),
    source + ';export { NodeView }',
  ]) {
    const code = compile(altered).code
    expect(code, altered).not.toContain('_renderBranch')
    expect(code, altered).toContain('function NodeView(props)')
  }
  for (const mode of [
    { server: true },
    { hydrate: true },
    { hot: true },
    { debug: true },
    { runtime: 'custom' },
  ])
    expect(compile(source, mode).code).not.toContain('_renderBranch')
})

it('drops queued direct leaves when a later sibling aborts setup', async () => {
  const host = document.createElement('main')
  const other = document.createElement('aside')
  const source = signal('one')
  const dispose = mount(() => element('b', source, null), other)
  let failed!: HTMLElement
  try {
    expect(() =>
      mount(() => {
        failed = element('i', source, null)
        source.value = 'two'
        throw new Error('aborted setup')
      }, host),
    ).toThrow('aborted setup')
    await nextTick()
    expect(other.textContent).toBe('two')
    expect(failed.textContent).toBe('one')
    source.value = 'three'
    await nextTick()
    expect(failed.textContent).toBe('one')
    expect(other.textContent).toBe('three')
  } finally {
    dispose()
  }
})

it('keeps local prop aliases live across branch replacement and scalar updates', async () => {
  function View(props: { row: Item }): JSX.Element {
    const { row: current } = props
    if (!current.children) return <i>{current.value}</i>
    return (
      <section>
        {current.children.map((entry) => (
          <View row={entry} />
        ))}
      </section>
    )
  }
  const first = signal('first')
  const second = signal('second')
  const children = signal<Item[]>([first])
  const root = {
    get children() {
      return children.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(() => <View row={root} />, host)
  try {
    const parent = host.firstElementChild
    const old = host.querySelector('i')!
    expect(old.textContent).toBe('first')
    children.value = [second]
    await nextTick()
    expect(host.firstElementChild).toBe(parent)
    expect(host.textContent).toBe('second')
    first.value = 'detached'
    second.value = 'updated'
    await nextTick()
    expect(old.textContent).toBe('first')
    expect(host.textContent).toBe('updated')
  } finally {
    stop()
  }
  expect(host.childNodes).toHaveLength(0)
})

it('binds a verified recursive host directly to its own literal template clone', () => {
  const source = `
    const Tree = ({node: item}) => item.children
      ? <section class="group">{item.children.map(child => <Tree node={child}/>)}</section>
      : <span data-kind="leaf">{item.value}</span>
    function Page(root) { return <Tree node={root}/> }
  `
  const { code } = compile(source)
  expect(code).toContain('"class": "group"')
  expect(code).toContain('"data-kind": "leaf"')
  expect(code).toMatch(/_bg_element\(_view\d*\(\), item, null, _renderBranch\)/)
  expect(code).toMatch(/_bg_element\(_view\d*\(\), item, null\)/)
  expect(code).toContain('item.children.map(child => _bg_component(Tree, child))')
  expect(code).not.toContain('=> item.value')
  for (const attribute of [
    'class={theme}',
    'ref={capture}',
    'onClick={click}',
    'value="current"',
    'is="custom-element"',
  ]) {
    for (const original of ['class="group"', 'data-kind="leaf"']) {
      const altered = source.replace(original, attribute)
      expect(compile(altered).code, altered).not.toContain('renderBranch')
    }
  }
  for (const mode of [
    { server: true },
    { hydrate: true },
    { hot: true },
    { debug: true },
    { runtime: 'custom' },
  ])
    expect(compile(source, mode).code).not.toContain('renderBranch')
})

it('keeps cloned hosts, text and subscriptions independent across attributed branches', async () => {
  function Decorated(props: { node: Item }): JSX.Element {
    const node = props.node
    if (!node.children) return <span class="leaf">{node.value}</span>
    return (
      <div data-kind="group">
        {node.children.map((child) => (
          <Decorated node={child} />
        ))}
      </div>
    )
  }

  const first = signal('first')
  const second = signal('other')
  const items = signal<Item[]>([first, second])
  const root = {
    get children() {
      return items.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(() => <Decorated node={root} />, host)
  try {
    const parent = host.querySelector('[data-kind="group"]')!
    const [left, right] = parent.querySelectorAll('.leaf')
    expect(left).not.toBe(right)
    const text = left.firstChild
    left.setAttribute('class', 'custom')
    first.value = 'edited'
    await nextTick()
    expect(left.firstChild).toBe(text)
    expect(left.textContent).toBe('edited')
    expect(right.className).toBe('leaf')
    expect(right.textContent).toBe('other')
    items.value = [second]
    await nextTick()
    expect(host.firstElementChild).toBe(parent)
    expect(parent.childElementCount).toBe(1)
    expect(parent.firstElementChild!.className).toBe('leaf')
    second.value = 'updated'
    first.value = 'detached'
    await nextTick()
    expect(left.textContent).toBe('edited')
    expect(right.textContent).toBe('other')
    expect(parent.textContent).toBe('updated')
  } finally {
    stop()
  }
  expect(host.childNodes).toHaveLength(0)
})

it('specializes empty-list and discriminated recursive branches without changing the guard', () => {
  const source = `
    const Tree=({node})=>node.children?.length
      ? <section>{node.children.map(function (child) { return <Tree node={child}/> })}</section>
      : <span>{node.value}</span>
    function Page(model){return <Tree node={model}/>}
  `
  for (const condition of [
    'node.children?.length',
    'node.children.length > 0',
    'node.kind === "folder"',
  ]) {
    const code = compile(source.replace('node.children?.length', condition)).code
    expect(code).toContain('_renderBranch')
    expect(code).toContain(condition)
    expect(code).toContain('_bg_element("span", node, null)')
    expect(code).not.toContain('"node":')
  }
  for (const bad of [
    'test(node)',
    'node.kind === getKind()',
    'external.children?.length',
    'node[computed]',
  ]) {
    expect(compile(source.replace('node.children?.length', bad)).code).not.toContain(
      '_renderBranch',
    )
  }
  for (const mode of [
    { hot: true },
    { debug: true },
    { server: true },
    { hydrate: true },
    { runtime: 'alternate' },
  ])
    expect(compile(source, mode).code).not.toContain('_renderBranch')
  expect(compile(source.replace('function (child)', 'function* (child)')).code).not.toContain(
    '_renderBranch',
  )
})

it('keeps empty arrays as leaves and tracks a later replacement of an active branch', async () => {
  const NodeView = ({ node }: { node: Item }): JSX.Element =>
    node.children?.length ? (
      <div>
        {node.children.map((child) => (
          <NodeView node={child} />
        ))}
      </div>
    ) : (
      <span>{node.value}</span>
    )
  const initial = signal('ready')
  const rows = signal<Item[]>([{ children: [], value: 'empty' }, initial])
  const data = {
    get children() {
      return rows.value
    },
  }
  const host = document.createElement('main')
  const dispose = mount(() => <NodeView node={data} />, host)
  try {
    expect(host.textContent).toBe('emptyready')
    const detached = host.querySelectorAll('span')[1]
    rows.value = [{ children: [{ value: 'new' }] }]
    await nextTick()
    initial.value = 'old'
    await nextTick()
    expect(host.textContent).toBe('new')
    expect(detached.textContent).toBe('ready')
  } finally {
    dispose()
  }
})

it('shares ordinary leaf field readers only for verified client trees', () => {
  const source = `
    const Folder = ({item}) => item.children
      ? <div>{item.children.map(child => <Folder item={child} />)}</div>
      : <span class="name">{item.title}</span>
    function Page(item){ return <Folder item={item}/> }
  `
  const { code } = compile(source)
  expect(code).toContain('function _readLeaf(item)')
  expect(code).toContain('return item.title')
  expect(code).toContain('(_view(), item, null, _readLeaf)')
  expect(code).not.toContain('=> item.title')
  expect(compile(source.replace(' class="name"', '')).code).toContain('item, null, _readLeaf)')
  for (const expression of ['item.value', 'item[title]', 'display(item)', 'other.title']) {
    expect(compile(source.replace('item.title', expression)).code).not.toContain('_readLeaf')
  }
  for (const mode of [
    { server: true },
    { hydrate: true },
    { debug: true },
    { hot: true },
    { runtime: 'custom' },
  ])
    expect(compile(source, mode).code).not.toContain('_readLeaf')
})

it('isolates each shared leaf reader and stops detached getters after branch replacement', async () => {
  type Entry = { children?: Entry[]; title?: Child }
  const Folder = ({ item }: { item: Entry }): JSX.Element =>
    item.children ? (
      <div>
        {item.children.map((child) => (
          <Folder item={child} />
        ))}
      </div>
    ) : (
      <span class="name">{item.title}</span>
    )
  const title = signal<Child>('A')
  let reads = 0
  const named: Entry = {
    get title() {
      expect(this).toBe(named)
      reads++
      return title.value
    },
  }
  const rows = signal<Entry[]>([named, { title: 'B' }, named])
  const root = {
    get children() {
      return rows.value
    },
  }
  const host = document.createElement('main')
  const stop = mount(() => <Folder item={root} />, host)
  try {
    expect(reads).toBe(2)
    expect(host.textContent).toBe('ABA')
    title.value = ['C', 'D']
    await nextTick()
    expect(host.textContent).toBe('CDBCD')
    const old = host.querySelector('.name')!
    rows.value = [{ title: 'next' }]
    await nextTick()
    title.value = 'detached'
    await nextTick()
    expect(reads).toBe(4)
    expect(old.textContent).toBe('CD')
    expect(host.textContent).toBe('next')
  } finally {
    stop()
  }
})

it('shares a direct leaf across three independent roots and recycles the empty source', async () => {
  const value = signal('0')
  const hosts = Array.from({ length: 3 }, () => document.createElement('div'))
  const connect = (host: Element) => mount(() => <Tree node={value} />, host)
  const stops = hosts.map(connect)
  const nodes = hosts.map((host) => host.querySelector('span')!)
  try {
    value.value = '1'
    stops[1]()
    await nextTick()
    expect(nodes.map((node) => node.textContent)).toEqual(['1', '0', '1'])
    stops[0]()
    stops[2]()
    stops[0] = connect(hosts[0])
    value.value = '2'
    await nextTick()
    expect(hosts.map((host) => host.textContent)).toEqual(['2', '', ''])
    expect(nodes.map((node) => node.textContent)).toEqual(['1', '0', '1'])
  } finally {
    for (const stop of stops) stop()
  }
})
