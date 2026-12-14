import { afterEach, expect, it, vi } from 'vitest'
import { activateWhenVisible, type Island } from '@bingo/core/island'

afterEach(() => {
  vi.unstubAllGlobals()
})

function visibility() {
  const observe = vi.fn()
  const disconnect = vi.fn()
  let notify!: (entries: Partial<IntersectionObserverEntry>[]) => void
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe = observe
      disconnect = disconnect
      constructor(callback: typeof notify) {
        notify = callback
      }
    },
  )
  return {
    observe,
    disconnect,
    emit(target: Element, isIntersecting = true) {
      notify([{ target, isIntersecting }])
    },
  }
}

function fixture() {
  const host = document.createElement('section')
  host.innerHTML = '<p>Static content</p>'
  const stop = vi.fn()
  const mount = vi.fn((el: Element) => {
    el.textContent = 'Interactive'
    return stop
  })
  const load = vi.fn(async () => ({ default: mount }))
  return { host, mount, stop, load }
}

it('preserves the original nodes until a visible island mounts, then tears down exactly once', async () => {
  const view = visibility()
  const { host, load, mount, stop } = fixture()
  const original = host.firstChild
  const island = activateWhenVisible(host, load)
  expect(view.observe).toHaveBeenCalledWith(host)
  view.emit(host, false)
  view.emit(document.body)
  expect(load).not.toHaveBeenCalled()
  view.emit(host)
  view.emit(host)
  expect(view.disconnect).toHaveBeenCalledOnce()
  expect(host.firstChild).toBe(original)
  await expect(island.ready).resolves.toBe('active')
  await island.activate()
  expect(host.textContent).toBe('Interactive')
  expect(load).toHaveBeenCalledOnce()
  expect(mount).toHaveBeenCalledExactlyOnceWith(host)
  island.dispose()
  island.dispose()
  await island.activate()
  expect(stop).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
  expect(await island.ready).toBe('active')
})

it('joins manual requests and ignores a queued observer notification', async () => {
  const view = visibility()
  const { host, load, mount } = fixture()
  const island = activateWhenVisible(host, load)
  const started = island.activate()
  expect(island.activate()).toBe(started)
  view.emit(host)
  await started
  expect(load).toHaveBeenCalledOnce()
  expect(mount).toHaveBeenCalledOnce()
  island.dispose()
})

it('activates eagerly without IntersectionObserver', async () => {
  vi.stubGlobal('IntersectionObserver', undefined)
  const { host, load, stop } = fixture()
  const island = activateWhenVisible(host, load)
  expect(await island.ready).toBe('active')
  expect(host.textContent).toBe('Interactive')
  island.dispose()
  expect(stop).toHaveBeenCalledOnce()
})

it('cancels before visibility even if a stale callback or manual request arrives', async () => {
  const view = visibility()
  const { host, load } = fixture()
  const island = activateWhenVisible(host, load)
  island.dispose()
  view.emit(host)
  await island.activate()
  expect(await island.ready).toBe('disposed')
  expect(view.disconnect).toHaveBeenCalledOnce()
  expect(load).not.toHaveBeenCalled()
  expect(host.textContent).toBe('Static content')
})

it('settles immediately on disposal and ignores a late module', async () => {
  visibility()
  const { host, mount } = fixture()
  let finish!: (module: { default: typeof mount }) => void
  const pending = new Promise<{ default: typeof mount }>((resolve) => {
    finish = resolve
  })
  const island = activateWhenVisible(host, () => pending)
  const started = island.activate()
  island.dispose()
  expect(await island.ready).toBe('disposed')
  await started
  finish({ default: mount })
  await pending
  expect(mount).not.toHaveBeenCalled()
  expect(host.textContent).toBe('Static content')
})

it('releases a mount that synchronously disposes itself', async () => {
  visibility()
  const { host, stop } = fixture()
  const island: Island = activateWhenVisible(host, async () => ({
    default: () => {
      island.dispose()
      return stop
    },
  }))
  await island.activate()
  expect(await island.ready).toBe('disposed')
  island.dispose()
  expect(stop).toHaveBeenCalledOnce()
})

it.each(['throw', 'reject', 'mount'])(
  'reports %s failures on ready and manual activation without retrying',
  async (kind) => {
    const view = visibility()
    const { host } = fixture()
    const reason = new Error('Island failed')
    const fail = (): never => {
      throw reason
    }
    const load = vi.fn(() => {
      if (kind === 'throw') fail()
      return kind === 'reject' ? Promise.reject(reason) : Promise.resolve({ default: fail })
    })
    const island = activateWhenVisible(host, load)
    view.emit(host)
    // There is no consumer when automatic activation fails.
    await new Promise((resolve) => setTimeout(resolve, 0))
    await expect(island.ready).rejects.toBe(reason)
    await expect(island.activate()).rejects.toBe(reason)
    expect(load).toHaveBeenCalledOnce()
    expect(host.textContent).toBe('Static content')
    expect(view.disconnect).toHaveBeenCalledOnce()
    island.dispose()
  },
)
