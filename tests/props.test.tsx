import { expect, it } from 'vitest'
import { compile } from '@bingo/compiler'
import { mount, signal, nextTick } from '@bingo/core'

it('passes a stable input through a private component without materializing props', () => {
  const { code } = compile(`
    function Branch(attrs) {
      const item = attrs.data
      if (item.end) return <strong>{item.value}</strong>
      return <section>{item.items.map(other => <Branch data={other} />)}</section>
    }
    function Page(root){return <Branch data={root} />}
  `)
  expect(code).toContain('function Branch(item)')
  expect(code).toContain('("strong", item, null)')
  expect(code).toContain('return _bg_element("section", item, null, _renderBranch)')
  expect(code).toContain('function _renderBranch(item)')
  expect(code).toContain('item.items.map(other =>')
  expect(code).not.toContain('mapChildren')
  expect(code).toContain('(Branch, other)')
  expect(code).toContain('(Branch, root)')
  expect(code).not.toContain('"data"')
})

it('retains the props object when callers or effects can observe it', () => {
  for (const usage of [
    'export {Card}',
    'Card({data:1})',
    'const escape = Card',
    'function Hidden(){ return eval("Card({data:42})") }',
    'function Other(value){ return <Card data={value.n}/> }',
    'function Other(value){ return <Card data={value} other="x"/> }',
    'function Other(value){ return <Card {...value}/> }',
  ]) {
    const snippet = `function Card(p){const v=p.data;return <b>{v}</b>}
      function Page(x){return <Card data={x}/>} ${usage}`
    if (usage.includes('...')) expect(() => compile(snippet)).toThrow(/explicit JSX/)
    else expect(compile(snippet).code).toContain('const v = p.data')
  }
  for (const extra of ['p.other', 'arguments[0]', 'eval("p")']) {
    const code = compile(`function Card(p){const v=p.data;use(${extra});return <b>{v}</b>}
      function Page(x){return <Card data={x}/>}`).code
    expect(code).toContain('const v = p.data')
  }
})

it('preserves untracked setup, dynamic child tracking and cleanup through projected calls', async () => {
  const first = signal('a'),
    second = signal('b')
  const setup = signal(1)
  const items = signal([first, second])
  const log: number[] = []
  function Row(props: { model: typeof first }) {
    const model = props.model
    log.push(setup.value)
    return <b>{model.value}</b>
  }
  const container = document.createElement('main')
  const dispose = mount(
    () => (
      <section>
        {items.value.map((model) => (
          <Row model={model} />
        ))}
      </section>
    ),
    container,
  )
  const old = container.querySelector('b')!
  setup.value++
  first.value = 'x'
  await nextTick()
  expect(log).toEqual([1, 1])
  expect(old.textContent).toBe('x')
  items.value = [second]
  await nextTick()
  first.value = 'late'
  second.value = 'y'
  await nextTick()
  expect(old.textContent).toBe('x')
  expect(log).toEqual([1, 1, 2])
  expect(container.textContent).toBe('y')
  dispose()
})

it('skips only unobservable empty props and retains the setup boundary', () => {
  const build = (setup: string) =>
    compile(`
    function Input() { ${setup}; return <input/> }
    function Form() { return <form><Input/><Input data={run()}/></form> }
  `).code
  expect(build('prepare()')).toContain('(Input, void 0)')
  expect(build('prepare()')).toContain('get "data"()')
  for (const setup of ['use(arguments[0])', 'eval("arguments")']) {
    expect(build(setup)).toContain('(Input, {})')
    expect(build(setup)).not.toContain('(Input, void 0)')
  }
})
