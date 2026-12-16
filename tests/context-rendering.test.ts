import { expect, it, vi } from 'vitest'
import { compile } from '@bingox/compiler'
import * as core from 'bingox'
import * as components from 'bingox/components'
import * as hydration from 'bingox/hydrate'
import * as server from 'bingox/server'

// Compile one shared fixture so the server and the hydrating client each use
// their own context token. No provider state is transferred outside the HTML.
function page(mode: 'server' | 'hydrate' | 'client', show: core.Signal<boolean>): () => core.Child {
  const source = `
    import { createContext, Slot } from 'bingox/components'
    const Theme = createContext('fallback')
    function Toggle() {
      const theme = Theme.use()
      const setTheme = Theme.useSetter()
      return <button onClick={() => setTheme(theme + '!')}>{theme}</button>
    }
    function Local(props) {
      let theme = 'local'
      Theme.provide(theme, next => { theme = next })
      return <Slot name="control" slots={props.slots}/>
    }
    function Page() {
      let theme = 'A & B'
      Theme.provide(theme, next => { theme = next })
      return <section>
        {show.value && <Local slots={{ control: () => <Toggle/> }}/>}
        <Toggle/>
        <output>{theme}</output>
      </section>
    }`
  const { code } = compile(source, { server: mode === 'server', hydrate: mode === 'hydrate' })
  const imports = {
    bingox: core,
    'bingox/server': server,
    'bingox/hydrate': hydration,
    'bingox/components': components,
  }
  const js = code.replace(
    /import \{([^}]+)\} from ["']([^"']+)["'];/g,
    (_, names: string, path: string) =>
      'const {' + names.replaceAll(' as ', ':') + '} = modules[' + JSON.stringify(path) + '];',
  )
  return new Function('modules', 'show', js + '\nreturn Page')(imports, show)
}

it.each(['client', 'hydrate'] as const)(
  'keeps the live provider and setter across repeated slot remounts in %s mode',
  async (mode) => {
    const host = document.createElement('main')
    const show = core.signal(true)
    const buttons = () => host.querySelectorAll('button')
    const onMismatch = vi.fn()
    if (mode === 'hydrate') {
      const html = server.renderToString(page('server', show))
      expect(html).toContain('A &amp; B')
      host.innerHTML = html
    }
    const original = buttons()[0]
    const stop =
      mode === 'client'
        ? core.mount(page(mode, show), host)
        : hydration.hydrate(page(mode, show), host, { onMismatch })
    try {
      expect(onMismatch).not.toHaveBeenCalled()
      if (mode === 'hydrate') expect(buttons()[0]).toBe(original)
      const outer = buttons()[1]
      outer.click()
      await core.nextTick()
      expect(outer.textContent).toBe('A & B!')
      expect(host.querySelector('output')!.textContent).toBe('A & B!')

      for (let i = 0; i < 3; i++) {
        const local = buttons()[0]
        expect(local.textContent).toBe('local')
        local.click()
        await core.nextTick()
        expect(local.textContent).toBe('local!')
        expect(outer.textContent).toBe('A & B!')
        show.value = false
        await core.nextTick()
        expect(buttons()).toHaveLength(1)
        expect(buttons()[0]).toBe(outer)
        show.value = true
        await core.nextTick()
        expect(buttons()[0]).not.toBe(local)
        expect(buttons()[0].textContent).toBe('local')
        expect(buttons()[1]).toBe(outer)
      }
    } finally {
      stop()
    }
    expect(host.childNodes).toHaveLength(0)
  },
)

it('isolates simultaneous requests sharing a token and restores defaults after a failed render', async () => {
  const Theme = components.createContext('fallback')
  let resume!: () => void
  const wait = new Promise<void>((resolve) => {
    resume = resolve
  })
  const render = (theme: string, ready: Promise<void>) =>
    server.renderToStringAsync(() => {
      Theme.provide(theme)
      return server.defer(
        () => ready,
        () => Theme.use(),
      )
    })
  const slow = render('first & slow', wait)
  try {
    expect(await render('second', Promise.resolve())).toBe('second')
    expect(() =>
      server.renderToString(() => {
        Theme.provide('failed')
        throw Error('render failed')
      }),
    ).toThrow('render failed')
    expect(server.renderToString(() => Theme.use())).toBe('fallback')
  } finally {
    resume()
  }
  expect(await slow).toBe('first &amp; slow')
  expect(server.renderToString(() => Theme.use())).toBe('fallback')
})

it('does not inherit write access across a closer read-only provider', () => {
  const Theme = components.createContext('fallback')
  const change = vi.fn()
  core.createRoot((dispose) => {
    try {
      Theme.provide('outer', change)
      core.component(() => {
        Theme.provide('inner')
        expect(Theme.use()).toBe('inner')
        expect(() => Theme.useSetter()).toThrow()
        return null
      }, {})
      expect(Theme.use()).toBe('outer')
      Theme.useSetter()('updated')
      expect(change).toHaveBeenCalledOnce()
      expect(change).toHaveBeenCalledWith('updated')
    } finally {
      dispose()
    }
  })
})
