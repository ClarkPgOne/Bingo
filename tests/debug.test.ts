import bingo from '@bingox/vite-plugin'
import { compile } from '@bingox/compiler'
import { expect, it, vi } from 'vitest'
import { createRoot, effect, flushSync, nextTick, untrack } from 'bingox'
import { computed, signal, trace, type TraceEvent } from 'bingox/debug'

it('reports changed writes immediately and previews lazy results only on demand', async () => {
  const events: TraceEvent[] = []
  const { count, double, total, read, dispose } = trace(
    () =>
      createRoot((dispose) => {
        const count = signal(1, 'count')
        const read = vi.fn(() => count.value + count.value)
        const double = computed(read, 'double')
        const total = computed(() => double.value + count.value, 'total')
        return { count, double, total, read, dispose }
      }),
    (event) => events.push(event),
  )

  expect(read).not.toHaveBeenCalled()
  const values: number[] = []
  const stop = effect(() => {
    values.push(total.value)
  })
  expect(double.value).toBe(2)
  expect(read).toHaveBeenCalledOnce()
  expect(events).toEqual([])
  count.value = 1
  count.value = 2
  count.value = 3
  expect(events).toEqual([
    { kind: 'state', name: 'count', before: '1', after: '2', inputs: [] },
    { kind: 'state', name: 'count', before: '2', after: '3', inputs: [] },
  ])
  await nextTick()
  expect(values).toEqual([3, 9])
  expect(read).toHaveBeenCalledTimes(2)
  expect(events.slice(2)).toEqual([
    { kind: 'computed', name: 'double', before: '2', after: '6', inputs: ['count'] },
    { kind: 'computed', name: 'total', before: '3', after: '9', inputs: ['double', 'count'] },
  ])
  stop()
  count.value++
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  dispose()
})

it('rebuilds named inputs on branch changes and ignores unchanged results and untracked reads', () => {
  const events: TraceEvent[] = []
  const dispose = createRoot((stop) =>
    trace(
      () => {
        const first = signal(true, 'first')
        const a = signal(2, 'a')
        const b = signal(2, 'b')
        const offset = signal(10, 'offset')
        const chosen = computed(
          () => (first.value ? a.value : b.value) + untrack(() => offset.value),
          'chosen',
        )
        expect(chosen.value).toBe(12)
        first.value = false
        expect(chosen.value).toBe(12)
        offset.value = 20
        a.value++
        expect(chosen.value).toBe(12)
        b.value++
        expect(chosen.value).toBe(23)
        return stop
      },
      (event) => events.push(event),
    ),
  )
  expect(events.filter((event) => event.kind === 'computed')).toEqual([
    { kind: 'computed', name: 'chosen', before: '12', after: '23', inputs: ['first', 'b'] },
  ])
  dispose()
})

it('never subscribes writers to old values or observers to listener reads', () => {
  const read = vi.fn()
  const writer = vi.fn()
  const dispose = createRoot((stop) => {
    const noise = signal(0, 'noise')
    return trace(
      () => {
        const source = signal(0, 'source')
        const copy = signal(0, 'copy')
        const result = computed(() => {
          read()
          return source.value * 2
        }, 'result')
        effect(() => {
          writer()
          copy.value = source.value
        })
        effect(() => {
          void result.value
        })
        source.value++
        flushSync()
        noise.value++
        copy.value = 42
        flushSync()
        expect(writer).toHaveBeenCalledTimes(2)
        expect(read).toHaveBeenCalledTimes(2)
        return stop
      },
      () => {
        void noise.value
      },
    )
  })
  dispose()
})

it('restores nested sinks after exceptions and stops reporting escaped handles on disposal', () => {
  const outer = vi.fn()
  const inner = vi.fn()
  const { x, twice, dispose } = createRoot((dispose) =>
    trace(() => {
      expect(() =>
        trace(() => {
          const nested = signal('a', 'nested')
          nested.value = 'b'
          throw new Error('setup failed')
        }, inner),
      ).toThrow('setup failed')
      const x = signal(1, 'x')
      const twice = computed(() => x.value * 2, 'twice')
      expect(twice.value).toBe(2)
      return { x, twice, dispose }
    }, outer),
  )
  const late = signal(0, 'late')
  late.value++
  x.value++
  expect(twice.value).toBe(4)
  dispose()
  x.value++
  expect(twice.value).toBe(6)
  expect(outer.mock.calls.map(([event]) => event.name)).toEqual(['x', 'twice'])
  expect(inner).toHaveBeenCalledExactlyOnceWith({
    kind: 'state',
    name: 'nested',
    before: 'a',
    after: 'b',
    inputs: [],
  })
})

it('restores the parent input collector after a failing calculation', () => {
  const events: TraceEvent[] = []
  const dispose = createRoot((stop) =>
    trace(
      () => {
        const text = signal('A', 'text')
        const failure = computed(() => {
          throw new Error('missing')
        }, 'failure')
        const value = computed(() => {
          try {
            return failure.value
          } catch {
            return text.value
          }
        }, 'value')
        expect(value.value).toBe('A')
        text.value = 'B'
        expect(value.value).toBe('B')
        return stop
      },
      (event) => events.push(event),
    ),
  )
  expect(events.at(-1)).toEqual({
    kind: 'computed',
    name: 'value',
    before: 'A',
    after: 'B',
    inputs: ['failure', 'text'],
  })
  dispose()
})

it('compares opaque results by identity without traversing objects or coercing functions', () => {
  const events: TraceEvent[] = []
  const dispose = createRoot((stop) =>
    trace(
      () => {
        const a = new Proxy(
          {},
          {
            get() {
              throw new Error('unexpected read')
            },
          },
        )
        const b = {}
        const tick = signal(0, 'tick')
        const result = computed(() => (tick.value < 2 ? a : b), 'result')
        expect(result.value).toBe(a)
        tick.value++
        expect(result.value).toBe(a)
        tick.value++
        expect(result.value).toBe(b)
        const item = signal<unknown>(a, 'item')
        item.value = () => 'private'
        return stop
      },
      (event) => events.push(event),
    ),
  )
  expect(events.slice(2)).toEqual([
    { kind: 'computed', name: 'result', before: '[object]', after: '[object]', inputs: ['tick'] },
    { kind: 'state', name: 'item', before: '[object]', after: '[function]', inputs: [] },
  ])
  dispose()
})

it('instruments scalar and deep state only in opted-in development modules', () => {
  const source = `function Counter(){
   'use bingox'
   let count=0
   let rows=[]
   const record={n:1}
   const twice=count*2
   return <div>{twice}</div>
 }`
  const run = compile(source, { debug: true }).code
  expect(run).toContain('bingox/debug')
  expect(run).toContain('_bg_signal(0, "count", "Counter:count")')
  expect(run).toContain('@bingox/store/debug')
  expect(run).toContain('_bg_deepSignal([], "rows")')
  expect(run).toMatch(/_bg_reactive\(\{[^}]*\}, "record"\)/)
  expect(run).toContain('2, "twice"')
  const plugin = bingo({ debug: (file) => file.endsWith('Counter.tsx') })
  const configure = plugin.configResolved as (cfg: object) => void
  const transform = plugin.transform as (
    data: string,
    file: string,
    ctx?: { ssr: boolean },
  ) => { code: string }
  const mod = '/Counter.tsx'
  configure({ command: 'serve', server: {} })
  expect(transform(source, mod).code).toContain('bingox/debug')
  for (const code of [
    transform(source, '/Other.tsx').code,
    transform(source, mod + '?compiled').code,
    transform(source, mod, { ssr: true }).code,
    compile(source, { server: true, debug: true }).code,
  ])
    expect(code).not.toContain('/debug')
  configure({ command: 'build', server: {} })
  const production = transform(source, mod).code
  expect(production).not.toContain('/debug')
  expect(production).toContain('_bg_deepSignal([])')
  const custom = compile(source, { debug: true, store: 'custom-store' }).code
  expect(custom).toContain('custom-store')
  expect(custom).toContain('_bg_deepSignal([])')
})

it('separates drafts in sibling packages without changing Vite source maps', () => {
  const plugin = bingo()
  const configure = plugin.configResolved as (cfg: object) => void
  const transform = plugin.transform as (
    source: string,
    id: string,
  ) => {
    code: string
    map: { sources: string[] }
  }
  const source = "function Edit(){ let note=''; return <input bind:value={note}/> }"
  function build(root: string, area: string) {
    configure({ command: 'build', root, server: {} })
    const id = root + '/packages/' + area + '/src/shared/Edit.tsx'
    const { code, map } = transform(source, id)
    expect(map.sources).toContain(id)
    expect(code).not.toContain(root)
    return code
  }
  const inventory = build('/tmp/work', 'inventory')
  expect(inventory).not.toBe(build('/tmp/work', 'orders'))
  expect(inventory).toBe(build('/opt/app', 'inventory'))
})

it('keeps external draft fields separate from siblings and local files across checkouts', () => {
  const debug = vi.fn((file: string) => file.endsWith('Edit.tsx'))
  const plugin = bingo({ debug })
  const configure = plugin.configResolved as (cfg: object) => void
  const transform = plugin.transform as (
    source: string,
    id: string,
  ) => { code: string; map: { sources: string[] } }
  const source = `import { remember } from 'bingox/memory'
    function Edit(){
      let note = ''
      let qty = remember(1)
      return <input bind:value={note} data-qty={qty} />
    }`
  function fields(root: string, id: string) {
    configure({ command: 'serve', root, server: {} })
    const { code, map } = transform(source, id + '?v=1')
    expect(debug).toHaveBeenLastCalledWith(id)
    expect(map.sources).toContain(id)
    expect(code).not.toContain('private-user')
    const keys = [...code.matchAll(/"([^"]*Edit:(?:note|qty))"/g)].map((hit) => hit[1])
    expect(keys).toHaveLength(2)
    return keys
  }
  const root = '/home/private-user/project/app'
  const local = fields(root, root + '/src/shared/Edit.tsx')
  expect(local).toEqual(['src/shared/Edit.tsx:Edit:note', 'src/shared/Edit.tsx:Edit:qty'])
  const orders = fields(root, '/home/private-user/project/orders/src/shared/Edit.tsx')
  const sales = fields(root, '/home/private-user/project/sales/src/shared/Edit.tsx')
  expect(new Set([...local, ...orders, ...sales]).size).toBe(6)
  expect(fields('/checkout/app/', '/checkout/orders/src/shared/Edit.tsx')).toEqual(orders)
  expect(fields('/checkout/app', '/checkout/app/../orders/src/shared/Edit.tsx')).toEqual(orders)
  expect(fields('C:\\repo\\app', 'c:/repo/orders/src/shared/Edit.tsx')).toEqual(orders)
  expect(fields('//host/share/app', '//host/share/orders/src/shared/Edit.tsx')).toEqual(orders)
  const other = fields('C:/repo/app', 'D:/private-user/orders/src/shared/Edit.tsx')
  expect(other).not.toEqual(fields('C:/repo/app', 'E:/private-user/orders/src/shared/Edit.tsx'))
  expect(fields(root, 'virtual:Edit.tsx')).toEqual([
    'virtual:Edit.tsx:Edit:note',
    'virtual:Edit.tsx:Edit:qty',
  ])
})
