type Unmount = () => void
type Loader = () => Promise<{ default: (host: Element) => Unmount }>

export interface Island {
  /** Start immediately, or join the existing activation. */
  activate(): Promise<void>
  /** Cancel a pending mount or unmount the active island. Safe to call repeatedly. */
  dispose(): void
  /** Resolves at the first mount or cancellation. Loading and mounting failures reject it. */
  readonly ready: Promise<'active' | 'disposed'>
}

/** Leave the existing HTML alone until the island's own mount function takes over. */
export function activateWhenVisible(host: Element, load: Loader): Island {
  let target: Element | undefined = host
  let loader: Loader | undefined = load
  let observer: IntersectionObserver | undefined
  let unmount: Unmount | undefined
  let resolve!: (state: 'active' | 'disposed') => void
  let reject!: (error: unknown) => void
  const ready = new Promise<'active' | 'disposed'>((yes, no) => {
    resolve = yes
    reject = no
  })
  const activation = ready.then(() => {})
  // Visibility can trigger without a caller. Keep both original promises rejectable.
  activation.catch(() => {})

  function disconnect() {
    loader = undefined
    observer?.disconnect()
    observer = undefined
  }

  async function start(fetchModule: Loader) {
    try {
      const { default: mount } = await fetchModule()
      if (!target) return
      const stop = mount(target)
      if (typeof stop !== 'function')
        throw new TypeError('Bingo: island mount must return a disposer')
      // A mount callback can dispose its own island before returning.
      if (!target) stop()
      else {
        unmount = stop
        target = undefined
        resolve('active')
      }
    } catch (error) {
      target = undefined
      reject(error)
    }
  }

  function activate() {
    if (loader) {
      const fetchModule = loader
      disconnect()
      void start(fetchModule)
    }
    return activation
  }

  function dispose() {
    disconnect()
    target = undefined
    resolve('disposed')
    const stop = unmount
    unmount = undefined
    stop?.()
  }

  if (typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.target === target && entry.isIntersecting)) void activate()
    })
    observer.observe(host)
  } else void activate()
  return { activate, dispose, ready }
}
