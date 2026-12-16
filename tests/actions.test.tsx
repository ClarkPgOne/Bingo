import { expect, it, vi } from 'vitest'
import { createRoot, mount, nextTick } from 'bingox'
import { action } from 'bingox/async'
import { compile } from '@bingox/compiler'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((accept, fail) => {
    resolve = accept
    reject = fail
  })
  return { promise, resolve, reject }
}

it('renders button state, blocks duplicate starts, preserves disabled and releases listeners', async () => {
  const request = deferred<string>()
  const run = vi.fn(() => request.promise)
  function Editor() {
    const save = action(run)
    let locked = false
    return (
      <form>
        <button action={save} pending="Saving" disabled={locked}>
          Save
        </button>
        <button type="button" onClick={() => (locked = true)}>
          Lock
        </button>
        <output>{save.data}</output>
      </form>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  const [save, lock] = host.querySelectorAll('button')
  expect(save.type).toBe('button')
  save.click()
  save.click()
  await nextTick()
  expect(save.disabled).toBe(true)
  expect(save.getAttribute('aria-busy')).toBe('true')
  expect(save.textContent).toBe('Saving')
  expect(run).toHaveBeenCalledTimes(1)
  expect(run).toHaveBeenCalledWith()
  lock.click()
  request.resolve('OK')
  await request.promise
  await nextTick()
  expect(host.querySelector('output')!.textContent).toBe('OK')
  expect(save.textContent).toBe('Save')
  expect(save.disabled).toBe(true)
  expect(save.getAttribute('aria-busy')).toBe('false')
  stop()
  save.disabled = false
  save.click()
  expect(run).toHaveBeenCalledTimes(1)
  expect(() => compile('function A(){return <button onClick={run} action={run}/>}')).toThrow(
    /button action/,
  )
})

it('reports failures and retries with the original arguments', async () => {
  const { save, stop } = createRoot((stop) => {
    let attempts = 0
    return {
      stop,
      save: action((value: number) => {
        if (++attempts === 1) throw new Error('retry')
        return value
      }),
    }
  })
  const first = save(12)
  expect(save(99)).toBe(first)
  await first
  expect(save.error).toBeInstanceOf(Error)
  expect(save.pending).toBe(false)
  expect(await save.retry()).toBe(12)
  expect(save.success).toBe(true)
  save.reset()
  expect(save.data).toBeUndefined()
  expect(await save.retry()).toBeUndefined()
  stop()
})

it('aborts stale work immediately and ignores late failures even when the task ignores abort', async () => {
  const signals: AbortSignal[] = []
  const jobs = [deferred<number>(), deferred<number>(), deferred<number>()]
  const { stop, search } = createRoot((stop) => ({
    stop,
    search: action(
      function (i: number) {
        signals.push(this.signal)
        return jobs[i].promise
      },
      { mode: 'latest' },
    ),
  }))
  const first = search(0)
  const second = search(1)
  expect(await first).toBeUndefined()
  expect(signals[0].aborted).toBe(true)
  expect(search.pending).toBe(true)
  jobs[1].resolve(22)
  expect(await second).toBe(22)
  jobs[0].reject(new Error('stale'))
  await Promise.resolve()
  expect(search.data).toBe(22)
  expect(search.error).toBeUndefined()
  const last = search(2)
  stop()
  expect(await last).toBeUndefined()
  expect(signals[2].aborted).toBe(true)
  expect(await search(0)).toBeUndefined()
  expect(signals.length).toBe(3)
})

it('queues in order, continues after failures and drops waiting work on cancel', async () => {
  const jobs = [deferred<number>(), deferred<number>()]
  const run = vi.fn((i: number) => jobs[i].promise)
  const { save, stop } = createRoot((stop) => ({ stop, save: action(run, { mode: 'queue' }) }))
  const calls = [save(0), save(1), save(2)]
  expect(run).toHaveBeenCalledTimes(1)
  jobs[0].reject(new Error('failed'))
  await calls[0]
  expect(save.pending).toBe(true)
  expect(run).toHaveBeenLastCalledWith(1)
  save.cancel()
  expect(await Promise.all(calls)).toEqual([undefined, undefined, undefined])
  expect(run).toHaveBeenCalledTimes(2)
  expect(save.pending).toBe(false)
  stop()
})

it('parallel jobs resolve separately and publish the newest invocation', async () => {
  const jobs = [deferred<number>(), deferred<number>()]
  const { load, stop } = createRoot((stop) => ({
    stop,
    load: action((n: number) => jobs[n].promise, { mode: 'parallel' }),
  }))
  const a = load(0)
  const b = load(1)
  jobs[1].resolve(2)
  expect(await b).toBe(2)
  expect(load.pending).toBe(true)
  jobs[0].resolve(1)
  expect(await a).toBe(1)
  expect(load.data).toBe(2)
  expect(load.pending).toBe(false)
  stop()
})
it('aborts before starting the latest callback and respects synchronous replacements during abort', async () => {
  const events: string[] = []
  const { search, stop } = createRoot((stop) => {
    const search = action(
      function (name: string) {
        events.push('start ' + name)
        this.signal.addEventListener('abort', () => {
          events.push('abort ' + name)
          if (name === 'one') void search('three')
        })
        return name
      },
      { mode: 'latest' },
    )
    return { search, stop }
  })
  const first = search('one')
  const second = search('two')
  expect(await Promise.all([first, second])).toEqual([undefined, undefined])
  expect(events).toEqual(['start one', 'abort one', 'start three'])
  expect(search.data).toBe('three')
  expect(search.pending).toBe(false)
  stop()
})
it('rejects unknown concurrency policies instead of allowing duplicate starts', () => {
  expect(() => action(() => 1, { mode: 'typo' as never })).toThrow(/action mode/)
})

it('settles every queued caller even when an abort listener immediately starts another job', async () => {
  const { save, stop } = createRoot((stop) => {
    const save = action(
      function (id: number) {
        if (!id)
          this.signal.addEventListener('abort', () => {
            void save(42)
          })
        return id
      },
      { mode: 'queue' },
    )
    return { save, stop }
  })
  const requests = Array.from({ length: 1000 }, (_, id) => save(id))
  save.cancel()
  expect((await Promise.all(requests)).every((value) => value === undefined)).toBe(true)
  expect(save.pending).toBe(false)
  expect(save.data).toBe(42)
  stop()
})
