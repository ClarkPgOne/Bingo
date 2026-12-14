import { expect, it } from 'vitest'
import { describeComponents, toDiagnostic } from '@bingo/compiler'

it('describes exported functions and arrows from source without loading or running the module', () => {
  const source = `throw new Error('must not execute')
export function Card({ title }: { title: string; onClick?: (id: number) => void }) {
  return <h1>{title}</h1>
}
export const Badge = (props: BadgeProps) => <span>{props.count}</span>
export interface BadgeProps {
  readonly count: 1 | 2
  'aria-label'?: string
  change?(value: number): void
}`
  const filename = 'ui/Example.tsx'
  const components = describeComponents(source, { filename })
  expect(JSON.parse(JSON.stringify(components))).toEqual([
    {
      name: 'Card',
      exportName: 'Card',
      filename,
      line: 2,
      column: 7,
      props: [
        { name: 'title', type: 'string', required: true },
        { name: 'onClick', type: '(id: number) => void', required: false },
      ],
    },
    {
      name: 'Badge',
      exportName: 'Badge',
      filename,
      line: 5,
      column: 13,
      props: [
        { name: 'count', type: '1 | 2', required: true },
        { name: 'aria-label', type: 'string', required: false },
        { name: 'change', type: '(value: number) => void', required: false },
      ],
    },
  ])
})

it('resolves local aliases, type literals and default exports in export order', () => {
  const result = describeComponents(`
    export { Item as Row }
    type Props = { label?: string }
    const Item = function (props: Props = {}) { return <>{props.label}</> }
    export default Item
  `)
  const props = [{ name: 'label', type: 'string', required: false }]
  expect(result).toMatchObject([
    { name: 'Item', exportName: 'Row', props },
    { name: 'Item', exportName: 'default', props },
  ])
  expect(describeComponents('export default function Page() { return <main /> }')).toMatchObject([
    { name: 'Page', exportName: 'default', props: [] },
  ])
  expect(
    describeComponents('export default () => <main />', { filename: 'Page.jsx' }),
  ).toMatchObject([{ name: 'default', exportName: 'default', filename: 'Page.jsx', props: [] }])
})

it('distinguishes unresolved props from an empty contract', () => {
  const result = describeComponents(`
    import type { Remote } from 'missing-module'
    interface Extended extends Remote { label: string }
    type Props = { value: number }
    export function Unknown(props) { return <div /> }
    export const External = (props: Remote) => <div />
    export const Child = (props: Extended) => <div />
    export const Open = (props: { [key: string]: string }) => <div />
    export function Generic<Props>(props: Props) { return <div /> }
    export const Empty = (props: {}) => <div />
  `)
  expect(result.map((item) => [item.name, item.props])).toEqual([
    ['Unknown', null],
    ['External', null],
    ['Child', null],
    ['Open', null],
    ['Generic', null],
    ['Empty', []],
  ])
})

it('keeps a named default expression separate from a module binding with the same name', () => {
  const result = describeComponents(`export const Page = () => <nav />
export default (function Page(props) { return <main /> })`)
  expect(result).toMatchObject([
    { name: 'Page', exportName: 'Page', line: 1, props: [] },
    { name: 'Page', exportName: 'default', line: 2, props: null },
  ])
})

it('limits discovery to local, synchronous exported JSX functions', () => {
  expect(
    describeComponents(`
    import { Other } from './Other'
    export { Other }
    export { Remote } from './Remote'
    export * from './library'
    function Private() { return <div /> }
    export type { Private }
    export const helper = () => <div />
    export function Factory() { return () => <div /> }
    export function Value() { class Inner { view() { return <div /> } } return 1 }
    export async function Async() { return <div /> }
    export function* Stream() { yield <div /> }
  `),
  ).toEqual([])
})

it('reports parse problems through the compiler diagnostics API', () => {
  const filename = 'broken.tsx'
  try {
    describeComponents('export const View = () => (\n  <div></span>\n)', { filename })
  } catch (error) {
    expect(toDiagnostic(error)).toMatchObject({ code: 'BINGO_SYNTAX', filename, line: 2 })
    return
  }
  throw new Error('Expected invalid JSX to fail')
})
