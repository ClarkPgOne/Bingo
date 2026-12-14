import { createRequire } from 'node:module'
import { expect, it, vi } from 'vitest'
import { createApp, h, nextTick as vueTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { effect, nextTick, onCleanup } from '@bingo/core'
import { embed, type Embedded } from '@bingo/core/embed'

// Keep this TSX file on Bingo's JSX transform. The React host uses its own element factory.
const require = createRequire(import.meta.url)
const { createElement, useLayoutEffect, useRef } = require('react')
const { createRoot } = require('react-dom/client')
const { flushSync } = require('react-dom')

interface Props {
  title: string
  suffix?: string
  select?(title: string): void
  cleanup(): void
}

function Badge(props: Props) {
  let clicks = 0
  onCleanup(() => props.cleanup())
  return (
    <button
      onClick={() => {
        clicks++
        props.select?.(props.title)
      }}
    >
      {props.title}
      {props.suffix} ({clicks})
    </button>
  )
}

it('updates ordinary HTML in place, replaces callbacks and cancels work on disposal', async () => {
  const host = document.createElement('div')
  const select = vi.fn()
  const cleanup = vi.fn()
  const widget = embed(Badge, host, { title: 'A', select, cleanup })
  const button = host.querySelector('button')!
  button.click()
  expect(select).toHaveBeenCalledWith('A')
  const next = vi.fn()
  widget.update({ title: 'B', suffix: '!', select: next, cleanup })
  await nextTick()
  expect(host.firstChild).toBe(button)
  expect(button.textContent).toBe('B! (1)')
  button.click()
  expect(next).toHaveBeenCalledExactlyOnceWith('B')
  widget.update({ title: 'C', cleanup })
  await nextTick()
  expect(button.textContent).toBe('C (2)')
  button.click()
  widget.update({ title: 'pending', select: next, cleanup })
  widget.dispose()
  widget.dispose()
  widget.update({ title: 'late', select: next, cleanup })
  await nextTick()
  button.click()
  expect(next).toHaveBeenCalledOnce()
  expect(select).toHaveBeenCalledOnce()
  expect(button.textContent).toBe('C (2)')
  expect(host.childNodes).toHaveLength(0)
  expect(cleanup).toHaveBeenCalledOnce()
})

it('tracks individual fields and optional keys across shallow snapshots', async () => {
  const host = document.createElement('div')
  const observe = vi.fn()
  function Fields(props: { title: string; suffix?: string }) {
    effect(() => observe(props.title))
    return (
      <p>
        {Object.keys(props).join(',')} {'suffix' in props ? 'present' : 'absent'}
      </p>
    )
  }
  const input = { title: 'A' }
  const widget = embed(Fields, host, input)
  expect(host.textContent).toBe('title absent')
  widget.update({ ...input, suffix: undefined })
  await nextTick()
  expect(host.textContent).toBe('title,suffix present')
  expect(observe).toHaveBeenCalledOnce()
  input.title = 'B'
  widget.update(input)
  widget.update({ title: 'C' })
  await nextTick()
  expect(host.textContent).toBe('title absent')
  expect(observe.mock.calls).toEqual([['A'], ['C']])
  widget.dispose()
})

it('stops the previous handle when another mount takes over the container', async () => {
  const host = document.createElement('div')
  const cleanup = vi.fn()
  const first = embed(Badge, host, { title: 'A', cleanup })
  const second = embed(Badge, host, { title: 'B', cleanup })
  first.update({ title: 'stale', cleanup })
  first.dispose()
  await nextTick()
  expect(cleanup).toHaveBeenCalledOnce()
  expect(host.textContent).toBe('B (0)')
  second.dispose()
  expect(cleanup).toHaveBeenCalledTimes(2)
})

it('keeps Bingo state across React commits and disposes on React unmount', async () => {
  const cleanup = vi.fn()
  function Host(props: Props) {
    const host = useRef(null)
    const widget = useRef(null)
    useLayoutEffect(() => {
      if (widget.current) widget.current.update(props)
      else widget.current = embed(Badge, host.current, props)
    })
    useLayoutEffect(
      () => () => {
        widget.current?.dispose()
        widget.current = null
      },
      [],
    )
    return createElement('div', { ref: host })
  }
  const root = document.createElement('section')
  const app = createRoot(root)
  const render = (title: string) =>
    flushSync(() => app.render(createElement(Host, { title, cleanup })))
  render('React')
  const button = root.querySelector('button')!
  button.click()
  render('Updated')
  await nextTick()
  expect(root.querySelector('button')).toBe(button)
  expect(button.textContent).toBe('Updated (1)')
  expect(cleanup).not.toHaveBeenCalled()
  app.unmount()
  expect(cleanup).toHaveBeenCalledOnce()
  expect(root.childNodes).toHaveLength(0)
})

it('forwards Vue updates and releases the widget when Vue removes the host', async () => {
  const title = ref('Vue')
  const cleanup = vi.fn()
  const app = createApp({
    setup() {
      const host = ref<HTMLElement>()
      let widget: Embedded<Props>
      onMounted(() => {
        widget = embed(Badge, host.value!, { title: title.value, cleanup })
      })
      watch(title, (value) => widget.update({ title: value, cleanup }))
      onBeforeUnmount(() => widget.dispose())
      return () => h('div', { ref: host })
    },
  })
  const root = document.createElement('section')
  app.mount(root)
  const button = root.querySelector('button')!
  button.click()
  title.value = 'Updated'
  await vueTick()
  await nextTick()
  expect(root.querySelector('button')).toBe(button)
  expect(button.textContent).toBe('Updated (1)')
  expect(cleanup).not.toHaveBeenCalled()
  app.unmount()
  expect(cleanup).toHaveBeenCalledOnce()
  expect(root.childNodes).toHaveLength(0)
})
