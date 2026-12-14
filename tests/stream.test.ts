// @vitest-environment node
import { getEventListeners } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { effect, flushSync, onCleanup } from '@bingo/core'
import {
  defer,
  element,
  listBlock,
  renderToStream,
  renderToString,
  signal,
} from '@bingo/core/server'

describe('ordered server streaming', () => {
  it('escapes each synchronous view and never treats strings as HTML', async () => {
    const stream = renderToStream([
      () => '<script>bad()</script>',
      () => element('strong', { title: '"&', onClick: vi.fn() }, ['A&B']),
      () => null,
    ])
    const chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    expect(chunks).toEqual([
      '&lt;script&gt;bad()&lt;/script&gt;',
      '<strong title="&quot;&amp;">A&amp;B</strong>',
      '',
    ])
    expect((await renderToStream([]).next()).done).toBe(true)
  })

  it('waits for demand and releases each reactive root before requesting more data', async () => {
    const source = signal(1)
    const observed = vi.fn()
    const events: string[] = []
    const view = () => {
      effect(() => {
        observed(source.value)
      })
      onCleanup(() => events.push('dispose'))
      return source.value
    }
    async function* sections() {
      events.push('first')
      yield view
      events.push('load')
      source.value = await Promise.resolve(2)
      flushSync()
      yield view
      events.push('done')
    }
    const { signal: abort } = new AbortController()
    const stream = renderToStream(sections(), abort)
    expect(events).toEqual([])
    expect(await stream.next()).toEqual({ done: false, value: '1' })
    expect(events).toEqual(['first', 'dispose'])
    expect(getEventListeners(abort, 'abort')).toHaveLength(0)
    expect(await stream.next()).toEqual({ done: false, value: '2' })
    expect(events).toEqual(['first', 'dispose', 'load', 'dispose'])
    expect((await stream.next()).done).toBe(true)
    expect(events.at(-1)).toBe('done')
    expect(observed.mock.calls).toEqual([[1], [2]])
    expect(getEventListeners(abort, 'abort')).toHaveLength(0)
  })

  it('awaits producer cleanup on an early break without pulling another section', async () => {
    const events: string[] = []
    async function* sections() {
      try {
        yield () => 'first'
        events.push('second')
        yield () => 'second'
      } finally {
        events.push(await Promise.resolve('closed'))
      }
    }
    for await (const chunk of renderToStream(sections())) {
      events.push(chunk)
      break
    }
    expect(events).toEqual(['first', 'closed'])
  })

  it('releases a failed snapshot and closes the source without losing earlier chunks', async () => {
    const release = vi.fn()
    const close = vi.fn()
    function* sections() {
      try {
        yield () => 'header'
        yield () => {
          onCleanup(release)
          return element('script', null, ['bad()'])
        }
      } finally {
        close()
      }
    }
    const stream = renderToStream(sections())
    expect((await stream.next()).value).toBe('header')
    await expect(stream.next()).rejects.toThrow(/unsafe server tag/)
    expect(release).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    expect((await stream.next()).done).toBe(true)
  })

  it('distinguishes a failed data load from unsupported promise children', async () => {
    const failure = new Error('offline')
    async function* sections() {
      yield () => 'loaded'
      throw failure
    }
    const stream = renderToStream(sections())
    await stream.next()
    await expect(stream.next()).rejects.toBe(failure)
    const invalid = renderToStream([() => [Promise.reject(failure)]])
    await expect(invalid.next()).rejects.toThrow(/synchronous/)
  })

  it('does not open an already aborted source or pull again after cancellation', async () => {
    const controller = new AbortController()
    const open = vi.fn()
    const load = vi.fn()
    const close = vi.fn()
    function* sections() {
      open()
      try {
        yield () => 'first'
        load()
        yield () => 'second'
      } finally {
        close()
      }
    }
    const stream = renderToStream(sections(), controller.signal)
    await stream.next()
    controller.abort(new Error('disconnected'))
    await expect(stream.next()).rejects.toBe(controller.signal.reason)
    const stopped = renderToStream(sections(), controller.signal)
    await expect(stopped.next()).rejects.toBe(controller.signal.reason)
    expect(open).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
    expect(load).not.toHaveBeenCalled()
  })

  it('stops waiting on a blocked producer and skips the late view', async () => {
    const controller = new AbortController()
    const view = vi.fn()
    let finish!: () => void
    const loading = new Promise<void>((resolve) => {
      finish = resolve
    })
    let closed!: () => void
    const closing = new Promise<void>((resolve) => {
      closed = resolve
    })
    async function* sections() {
      try {
        await loading
        yield view
      } finally {
        closed()
      }
    }
    const stream = renderToStream(sections(), controller.signal)
    const pending = stream.next()
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1)
    controller.abort()
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    finish()
    await closing
    expect(view).not.toHaveBeenCalled()
    expect((await stream.next()).done).toBe(true)
  })

  it('discards a chunk cancelled during rendering and still disposes it', async () => {
    const controller = new AbortController()
    const release = vi.fn()
    const stream = renderToStream(
      [
        () => {
          onCleanup(release)
          controller.abort()
          return 'late'
        },
      ],
      controller.signal,
    )
    await expect(stream.next()).rejects.toMatchObject({ name: 'AbortError' })
    expect(release).toHaveBeenCalledOnce()
  })
})

describe('asynchronous stream sections', () => {
  it('loads on demand, escapes content and disposes the view before the next pull', async () => {
    const controller = new AbortController()
    const load = vi.fn(async (_signal?: AbortSignal) => '<draft>&')
    const dispose = vi.fn()
    const stream = renderToStream(
      [
        () => 'first',
        defer(load, (data) => {
          onCleanup(dispose)
          return element('b', null, [data])
        }),
        Promise.resolve(() => '<end>'),
      ],
      controller.signal,
    )
    expect((await stream.next()).value).toBe('first')
    expect(load).not.toHaveBeenCalled()
    expect((await stream.next()).value).toBe('<b>&lt;draft&gt;&amp;</b>')
    expect(load).toHaveBeenCalledExactlyOnceWith(controller.signal)
    expect(dispose).toHaveBeenCalledOnce()
    expect((await stream.next()).value).toBe('&lt;end&gt;')
    expect((await stream.next()).done).toBe(true)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
  })

  it('does not start a deferred loader after the consumer leaves', async () => {
    const load = vi.fn(async () => 42)
    const stream = renderToStream([() => 'header', defer(load, (n) => n)])
    await stream.next()
    await stream.return()
    expect(load).not.toHaveBeenCalled()
  })

  it('isolates request options while the section is pending', async () => {
    const view = () => listBlock({ each: [1], by: (n) => n, children: () => 'row' }, 'li')
    let resume!: () => void
    const data = new Promise<void>((resolve) => {
      resume = resolve
    })
    let begin!: () => void
    const started = new Promise<void>((resolve) => {
      begin = resolve
    })
    const stream = renderToStream(
      [
        defer(() => {
          begin()
          return data
        }, view),
      ],
      undefined,
      { keyed: true },
    )
    const pending = stream.next()
    await started
    expect(renderToString(view)).toBe('<li>row</li>')
    resume()
    expect((await pending).value).toBe(renderToString(view, { keyed: true }))
    await stream.return()
    expect(renderToString(view)).toBe('<li>row</li>')
  })

  it('stops waiting for a section, cleans up the producer and never renders late data', async () => {
    const controller = new AbortController()
    const view = vi.fn()
    const dispose = vi.fn()
    let resolve!: (data: string) => void
    const data = new Promise<string>((accept) => {
      resolve = accept
    })
    let ready!: () => void
    const started = new Promise<void>((accept) => {
      ready = accept
    })
    function* sections() {
      try {
        yield defer(() => {
          ready()
          return data
        }, view)
      } finally {
        dispose()
      }
    }
    const stream = renderToStream(sections(), controller.signal)
    const pending = stream.next()
    await started
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(1)
    controller.abort(new Error('disconnected'))
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(dispose).toHaveBeenCalledOnce()
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    resolve('late')
    await data
    expect((await stream.next()).done).toBe(true)
    expect(view).not.toHaveBeenCalled()
  })

  it('preserves the load failure if the producer also fails to close', async () => {
    const failure = new Error('load failed')
    const view = vi.fn()
    const closed = vi.fn()
    async function* sections() {
      try {
        yield defer(async () => {
          throw failure
        }, view)
      } finally {
        closed()
        throw new Error('failed to close')
      }
    }
    const controller = new AbortController()
    const stream = renderToStream(sections(), controller.signal)
    await expect(stream.next()).rejects.toBe(failure)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    expect(view).not.toHaveBeenCalled()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('stops waiting for a pending producer close and handles its late rejection', async () => {
    const controller = new AbortController()
    let begin!: () => void
    const closing = new Promise<void>((resolve) => {
      begin = resolve
    })
    let fail!: (error: Error) => void
    const closed = new Promise<void>((_, reject) => {
      fail = reject
    })
    async function* sections() {
      try {
        yield () => 'first'
      } finally {
        begin()
        await closed
      }
    }
    const stream = renderToStream(sections(), controller.signal)
    await stream.next()
    const pending = stream.return()
    await closing
    controller.abort()
    await expect(pending).rejects.toBe(controller.signal.reason)
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0)
    fail(new Error('late cleanup failure'))
    expect((await stream.next()).done).toBe(true)
  })

  it('reports producer cleanup failures on early return', async () => {
    const failure = new Error('close failed')
    function* sections() {
      try {
        yield () => 'first'
      } finally {
        throw failure
      }
    }
    const stream = renderToStream(sections())
    await stream.next()
    await expect(stream.return()).rejects.toBe(failure)
  })

  it('rejects untrusted data in place of a view and keeps nested JSX synchronous', async () => {
    // @ts-expect-error Unchecked JavaScript can return a string in place of a callable view.
    const invalid = renderToStream([Promise.resolve('<b>not a view</b>')])
    await expect(invalid.next()).rejects.toThrow(/resolve to a synchronous view/)
    const release = vi.fn()
    const stream = renderToStream([
      defer(
        async () => 42,
        (n) => {
          onCleanup(release)
          return [Promise.resolve(n)]
        },
      ),
    ])
    await expect(stream.next()).rejects.toThrow(/synchronous/)
    expect(release).toHaveBeenCalledOnce()
  })
})
