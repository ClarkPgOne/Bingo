import { expect, it, vi } from 'vitest'
import { compile } from '@bingox/compiler'
import { nextTick } from 'bingox'
import * as client from 'bingox/hydrate'
import * as server from 'bingox/server'

function page(ssr: boolean): () => unknown {
  const source = `
    function Editor({value: text, onUpdateValue: write}){
      return <input value={text} onInput={event => write(event.currentTarget.value)} />
    }
    function Page(){
      let text = 'A & B'
      return <section>
        <Editor bind:value={text} />
        <output>{text}</output>
        <button onClick={() => text = 'reset'}>Reset</button>
      </section>
    }`
  const { code } = compile(source, { server: ssr, hydrate: true })
  const runtime = ssr ? 'bingox/server' : 'bingox/hydrate'
  expect(code).toContain(runtime)
  const js = code.replace(
    /import \{([^}]+)\} from ["']bingox\/(?:server|hydrate)["'];/g,
    (_, names: string) => 'const {' + names.replaceAll(' as ', ':') + '} = runtime;',
  )
  return new Function('runtime', js + '\nreturn Page')(ssr ? server : client)
}

it('hydrates the server markup and keeps the parent and child model connected', async () => {
  const host = document.createElement('main')
  const html = server.renderToString(page(true))
  expect(html).toContain('A &amp; B')
  expect(html).not.toMatch(/bind:|onUpdateValue|onInput/)
  host.innerHTML = html
  const input = host.querySelector('input')!
  const output = host.querySelector('output')!
  const reset = host.querySelector('button')!
  const onMismatch = vi.fn()
  const dispose = client.hydrate(page(false), host, { onMismatch })
  expect(onMismatch).not.toHaveBeenCalled()
  expect(host.querySelector('input')).toBe(input)
  expect(input.value).toBe('A & B')
  input.value = 'client'
  input.dispatchEvent(new Event('input'))
  await nextTick()
  expect(output.textContent).toBe('client')
  reset.click()
  await nextTick()
  expect(input.value).toBe('reset')
  expect(output.textContent).toBe('reset')
  dispose()
  expect(host.childNodes).toHaveLength(0)
})
