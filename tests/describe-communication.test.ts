import { describeComponents } from '@bingox/compiler'
import { expect, it } from 'vitest'

it('describes communication sites without evaluating the component or changing default metadata', () => {
  const source = `
    import { createContext as key, emit as fire, expose, Slot as Content } from 'bingox/components'
    import { Client } from './external'
    const Theme = key('dark')
    export function Field(props) {
      Theme.provide('light')
      const theme = Theme.use()
      const change = Theme.useSetter()
      Client.use()
      function update() { fire('change', theme); fire('change'); fire('update:value', 1) }
      function ignored(fire,Theme) { fire('not-event'); Theme.use() }
      function Child(){ fire('other');return <b/> }
      expose({ update, reset() {} })
      return <Content name="title" slots={props.slots}/>
    }
    throw Error('do not execute')
  `
  expect(describeComponents(source)[0]).not.toHaveProperty('communication')
  expect(describeComponents(source, { communication: true })[0].communication).toEqual({
    events: ['change', 'update:value'],
    models: ['value'],
    slots: ['title'],
    exposes: ['update', 'reset'],
    provides: ['Theme'],
    consumes: ['Theme'],
    setters: ['Theme'],
  })
})

it('does not infer dynamic names or attribute sibling sites to another component', () => {
  const source = `
    import { emit, Slot } from 'bingox/components'
    export const Send = () => <button onClick={()=>emit('done')}/>
    export default function Body({name, slots}) {
      function handle() {emit(name)}
      return <Slot name={name} slots={slots}/>
    }
  `
  const [send, body] = describeComponents(source, { communication: true })
  expect(send.communication?.events).toEqual(['done'])
  expect(body.communication?.events).toEqual([])
  expect(body.communication?.slots).toEqual([])
})

it('requires project evidence for imported tokens and ignores unrelated use methods', async () => {
  const ts = await import('typescript')
  const filename = '/App.tsx'
  const source = `import {Theme as Style, api} from './shared'
  export function Badge(){ const theme = Style.use(); api.use();return <span>{theme}</span> }`
  const files = new Map([
    [filename, source],
    [
      '/shared.ts',
      `
    interface Context<T> {use(): T;provide(value:T):void;useSetter(): (next:T)=>void}
    export declare const Theme: Context<string>
    export declare const api: { use(): number }
  `,
    ],
  ])
  const options = {
    noLib: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.Preserve,
  }
  const host = ts.createCompilerHost(options)
  host.getCurrentDirectory = () => '/'
  host.readFile = (file) => files.get(file)
  host.fileExists = (file) => files.has(file)
  host.getSourceFile = (file, level) => {
    const text = files.get(file)
    return text === undefined ? undefined : ts.createSourceFile(file, text, level)
  }
  const program = ts.createProgram([filename], options, host)
  const basic = { filename, communication: true }
  expect(describeComponents(source, basic)[0].communication?.consumes).toEqual([])
  expect(
    describeComponents(source, { ...basic, project: { ts, program } })[0].communication?.consumes,
  ).toEqual(['Style'])
})
