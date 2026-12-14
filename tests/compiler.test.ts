import { expect, it } from 'vitest'
import { compile } from '@bingo/compiler'

it('leaves module and helper variables alone and generates usable source maps', () => {
  const input =
    'let moduleState=0; function helper(){let x=1;return x} export default function(){let n=1;return <b>{n}</b>}'
  const output = compile(input, { filename: 'Foo.jsx' })
  expect(output.code).toContain('let moduleState = 0')
  expect(output.code).toContain('let x = 1')
  expect(output.code).toContain('n.value')
  expect(output.map?.sources).toContain('Foo.jsx')
})

it('detects unsupported spread attributes and read-only bindings at compile time', () => {
  expect(() => compile('const View=()=> <p {...props}/>')).toThrow(/explicit JSX/)
  expect(() => compile('function App(){const a=0;return <input bind:value={a}/>}')).toThrow(
    /writable/,
  )
  expect(() =>
    compile("import {derived as calc} from '@bingo/core'; function App(){const a=calc(()=>1);a++}"),
  ).toThrow(/read-only/)
  expect(() => compile('function App(){let x=1; [x]=[2]}')).toThrow(/individually/)
})

it('does not interpret a user-defined derived function as the macro', () => {
  expect(
    compile('function A(){function derived(){return 3};const x=derived();return <p>{x}</p>}').code,
  ).not.toContain('computed')
})

it('rejects inline event strings and lowercase event attributes', () => {
  expect(() => compile('const App=()=> <button onClick="handler"/>')).toThrow(/camelCase event/)
  expect(() => compile('const App=()=> <button onclick={handler}/>')).toThrow(/camelCase event/)
})

it('only elides component getters for stable inputs and binds local signals directly', () => {
  const compiled = compile(
    'function App(rows){let text=""; return <div><input bind:value={text}/>{rows.map(item=><Row stable={item} mode="x" live={text} />)}</div>}',
  ).code
  expect(compiled).toContain('"stable": item')
  expect(compiled).toContain('"bind:value": text')
  expect(compiled).toContain('get "live"()')
  const late = compile(
    'function App(x){const view=<Row expr={x} next={later}/>;x++;const later=1;return view}',
  ).code
  expect(late).toContain('get "expr"()')
  expect(late).toContain('get "next"()')
  expect(compile('function App(m){return <input bind:value={m.data.value}/>}').code).toContain(
    'm.data.value =',
  )
})

it('specializes only single HTML reads with a stable .value receiver', () => {
  const { code } = compile(`
    function View(props) {
      const cell = props.current
      return <section>
        <b>{cell.value}</b>
        <i>{props.current.value}</i>
        <u title="live">{cell.value}</u>
        <p>{cell.value}!</p>
        <svg><text>{cell.value}</text></svg>
        <Child>{cell.value}</Child>
      </section>
    }
  `)
  expect(code).toContain('("b", cell, null)')
  expect(code).toContain('("i", null, () => props.current.value)')
  expect(code).toContain('("p", null, [() => cell.value, "!"])')
  expect(code).toContain('("text", null, [() => cell.value], true)')
  expect(code).toContain('get "children"()')
  expect(code).toContain('"title": "live"')
  expect(code.match(/, cell, null\)/g)).toHaveLength(1)
})
