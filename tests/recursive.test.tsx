import { expect, it } from 'vitest'
import { compile } from '@bingo/compiler'
import { mount, nextTick, signal } from '@bingo/core'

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

it('preserves ordinary calls for shadowed builtins, extra work, and non-forwarding callbacks', () => {
  const source = `
    function Tree(props) {
      const node = props.node
      if (!node.children) return <span>{node.value}</span>
      return <div>{node.children.map(child => <Tree node={child}/>)}</div>
    }
    function Page(root) { return <Tree node={root}/> }
  `
  for (const altered of [
    'const Array = custom; ' + source,
    'const Reflect = custom; ' + source,
    source.replace('if (!node.children)', 'visit(node); if (!node.children)'),
    source.replace('!node.children', 'check(node)'),
    source.replace('node={child}', 'node={node}'),
    source.replace('child =>', '(child, index) =>'),
    source.replace('child =>', 'async child =>'),
    source.replace('node.children.map', 'node.children.flatMap'),
  ]) {
    expect(compile(altered).code, altered).not.toContain('mapChildren')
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
