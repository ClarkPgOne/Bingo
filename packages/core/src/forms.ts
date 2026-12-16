import { effect, element, signal, onCleanup, untrack, type Child, type Signal } from './index.js'

type Binding = Signal<unknown> | [() => unknown, (value: unknown) => void]
type Props = Record<string, string | boolean | (() => unknown) | Binding>

function read(binding: Binding) {
  return Array.isArray(binding) ? binding[0]() : binding.value
}

function write(binding: Binding, value: unknown) {
  if (Array.isArray(binding)) binding[1](value)
  else binding.value = value
}

function listen(node: Element, event: string, callback: EventListener) {
  // Let handlers on this control observe the new model during the same event.
  onCleanup(() => node.removeEventListener(event, callback, true))
  node.addEventListener(event, callback, true)
}

function committed(node: HTMLInputElement | HTMLTextAreaElement, binding: Binding) {
  let composing = false
  function commit() {
    if (read(binding) !== node.value) write(binding, node.value)
  }
  listen(node, 'compositionstart', () => {
    composing = true
  })
  listen(node, 'compositionend', () => {
    composing = false
    commit()
  })
  listen(node, 'input', (event) => {
    if (!composing && !(event as InputEvent).isComposing) commit()
  })
  effect(() => {
    const value = read(binding)
    if (typeof value !== 'string') throw new TypeError('BingoX: bind:committed expects a string')
    if (!composing && node.value !== value) node.value = value
  })
}

function values(binding: Binding) {
  const current = read(binding)
  if (!Array.isArray(current) || current.some((v) => typeof v !== 'string'))
    throw new TypeError('BingoX: bind:values expects an array of strings')
  return new Set<string>(current)
}

function multiple(node: HTMLSelectElement, binding: Binding, draft?: Set<string>) {
  if (!node.multiple) throw new TypeError('BingoX: bind:values requires a multiple select')
  function commit(selected?: Set<string>) {
    const previous = values(binding)
    const next = new Set<string>()
    for (const option of node.options) {
      const fixed =
        option.disabled ||
        (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled)
      const include = fixed
        ? previous.has(option.value)
        : selected
          ? selected.has(option.value)
          : option.selected
      if (include) next.add(option.value)
    }
    write(binding, [...next])
  }
  if (draft) untrack(() => commit(draft))
  listen(node, 'change', () => commit())
  function update() {
    const model = values(binding)
    for (const option of node.options) {
      const selected = model.has(option.value)
      if (option.selected !== selected) option.selected = selected
    }
  }
  effect(update)
  watchOptions(node, update)
}

// A browser can auto-select an option without changing the model. Keep the
// observer local to a select and out of applications that only use text inputs.
function watchOptions(node: HTMLSelectElement, update: () => void) {
  const observer = new MutationObserver(update)
  observer.observe(node, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ['value'],
  })
  onCleanup(() => observer.disconnect())
}

/** Compiler entry for controls that need more than a scalar property binding. */
export function formElement(
  tag: string | HTMLElement,
  props: Props,
  children: Child[],
  draft?: Set<string>,
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  const {
    'bind:values': choices,
    'bind:committed': text,
    // @preview-start
    'bind:smart': smart,
    // @preview-end
    ref,
    ...ordinary
  } = props
  const node = element(tag, ordinary, children)
  if (choices && node instanceof HTMLSelectElement) multiple(node, choices as Binding, draft)
  else if (node instanceof HTMLSelectElement && ordinary['bind:value']) {
    if (node.multiple) throw new TypeError('BingoX: use bind:values for multiple selects')
    // The scalar binding already owns change events and numeric coercion.
    const source = ordinary['bind:value'] as Binding
    watchOptions(node, () => {
      const value = String(read(source) ?? '')
      if (node.value !== value || (value === '' && node.selectedIndex < 0)) node.value = value
    })
  } else if (text && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement))
    committed(node, text as Binding)
  // @preview-start
  else if (smart && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) {
    const attach = (smart as () => (input: typeof node) => void)()
    attach(node)
  }
  // @preview-end
  else throw new TypeError('BingoX: incompatible form control')
  if (ref) {
    const callback = (ref as () => (element: Element) => void)()
    untrack(callback, node)
  }
  return node
}

// @preview-start
export interface InputBinding<T> {
  format(value: T): string
  parse(text: string): T | undefined
  edit?(value: T): string
}
export function defineBinding<T>(codec: InputBinding<T>) {
  return codec
}

function money(currency: string): InputBinding<number> {
  const formatter = new Intl.NumberFormat('en-US', { style: 'currency', currency })
  const places = formatter.resolvedOptions().maximumFractionDigits ?? 2
  // Splitting integer digits avoids rounding away the last minor unit when
  // a large, but still safe, integer is divided by a decimal scale.
  function decimal(value: number) {
    if (!Number.isSafeInteger(value))
      throw new TypeError('BingoX: bind:money expects integer minor units')
    const sign = value < 0 || Object.is(value, -0) ? '-' : ''
    const digits = String(Math.abs(value)).padStart(places + 1, '0')
    return sign + (places ? digits.slice(0, -places) + '.' + digits.slice(-places) : digits)
  }
  return {
    format(value) {
      const [whole, fraction] = decimal(value).split('.')
      return formatter
        .formatToParts(Number(whole))
        .map((part) => (part.type === 'fraction' ? fraction : part.value))
        .join('')
    },
    edit: decimal,
    parse(text) {
      const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(text)
      if (!match || (match[3]?.length ?? 0) > places) return
      const minor = Number(match[1] + match[2] + (match[3] ?? '').padEnd(places, '0'))
      return Number.isSafeInteger(minor) ? minor : undefined
    },
  }
}
const numeric: InputBinding<number> = {
  format: String,
  parse(text) {
    if (!/^[+-]?(?:\d+|\d*\.\d+)$/.test(text)) return
    const value = Number(text)
    if (Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)))
      return value
  },
}

type TextInput = HTMLInputElement | HTMLTextAreaElement
function option(value: Props[string]) {
  return typeof value === 'function' ? value() : value
}

/** The compiler keeps these options off the DOM and all ordinary scalar bindings on their fast path. */
export function smartInput(
  props: Props,
  name: string,
  custom: InputBinding<unknown> | null,
  server: boolean,
): Props {
  const { ['bind:' + name]: source, debounce, currency, ...ordinary } = props
  type Target = [Record<PropertyKey, unknown>, PropertyKey]
  function current() {
    if (typeof source === 'function') {
      const [record, key] = source() as Target
      return { record, key, value: record[key] }
    }
    return { record: undefined, key: undefined, value: read(source as Binding) }
  }
  const delay = Number(option(debounce) ?? 0)
  if (!Number.isFinite(delay) || delay < 0 || delay > 2147483647)
    throw new RangeError('BingoX: invalid debounce delay')
  const isNumber =
    name === 'number' || (name === 'value' && typeof untrack(current).value === 'number')
  const codec: InputBinding<unknown> =
    custom ??
    (name === 'money'
      ? money(String(option(currency) ?? 'USD'))
      : isNumber
        ? numeric
        : { format: String, parse: (text: string) => text })
  if (server) return { ...ordinary, value: codec.format(untrack(current).value) }

  function attach(node: TextInput) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let composing = false
    let editing = node.ownerDocument.activeElement === node
    let previous = untrack(current)
    function cancel() {
      clearTimeout(timer)
      timer = undefined
    }
    function display(value: unknown) {
      const text = editing && codec.edit ? codec.edit(value) : codec.format(value)
      if (node.value !== text) node.value = text
      node.setCustomValidity('')
    }
    function sync() {
      const next = current()
      if (composing) return false
      if (
        next.record === previous.record &&
        Object.is(next.key, previous.key) &&
        Object.is(next.value, previous.value)
      )
        return false
      cancel()
      previous = next
      display(next.value)
      return true
    }
    function commit() {
      cancel()
      // A blur or submit can run before a pending reactive effect.
      if (sync()) return
      let value: unknown
      try {
        value = codec.parse(node.value)
      } catch {
        node.setCustomValidity('Enter a valid value.')
        return
      }
      const min = node.getAttribute('min')
      const max = node.getAttribute('max')
      const step = Number(node.getAttribute('step'))
      const mismatch =
        typeof value === 'number' &&
        step > 0 &&
        Math.abs((value - Number(min)) / step - Math.round((value - Number(min)) / step)) > 1e-9
      if (
        value === undefined ||
        mismatch ||
        (typeof value === 'number' &&
          (!Number.isFinite(value) ||
            (min !== null && value < Number(min)) ||
            (max !== null && value > Number(max))))
      ) {
        node.setCustomValidity('Enter a valid value.')
        return
      }
      node.setCustomValidity('')
      if (Object.is(value, previous.value)) return
      if (previous.record) previous.record[previous.key] = value
      else write(source as Binding, value)
      previous.value = value
    }
    function input() {
      cancel()
      if (delay) {
        node.setCustomValidity('')
        timer = setTimeout(commit, delay)
      } else commit()
    }
    listen(node, 'compositionstart', () => {
      composing = true
      cancel()
    })
    listen(node, 'compositionend', () => {
      composing = false
      input()
    })
    listen(node, 'input', (event) => {
      if (!composing && !(event as InputEvent).isComposing) input()
    })
    listen(node, 'focus', () => {
      editing = true
      if (codec.edit && !node.validity.customError) {
        // A browser can select the whole formatted string before firing focus.
        // Replacing it must not turn the next keystroke into an append.
        display(current().value)
        node.select()
      }
    })
    listen(node, 'blur', () => {
      editing = false
      if (composing) return
      if (timer !== undefined) commit()
      if (!node.validity.customError) display(current().value)
    })
    if (delay) {
      const submit = (event: Event) => {
        if (timer !== undefined && event.target === node.form) {
          commit()
          if (node.validity.customError) event.preventDefault()
        }
      }
      node.ownerDocument.addEventListener('submit', submit, true)
      onCleanup(() => node.ownerDocument.removeEventListener('submit', submit, true))
    }
    onCleanup(cancel)
    // Preserve a pre-hydration draft, including an incomplete decimal.
    if (node.value !== node.defaultValue) commit()
    else display(previous.value)
    effect(() => {
      sync()
    })
  }
  return { ...ordinary, 'bind:smart': () => attach }
}

type ParamValue = number | string | boolean
type QueryOptions = { mode?: 'history' | 'hash'; push?: boolean }

type QueryValue<T> = T extends number ? number : T extends boolean ? boolean : string
export function queryParam<T extends ParamValue>(
  _name: string,
  _initial: T,
  _options?: QueryOptions,
): QueryValue<T> {
  throw new Error('BingoX: use let field = queryParam(name, initial) in JSX')
}

queryParam.cell = <T extends ParamValue>(
  name: string,
  initial: T,
  options: QueryOptions = {},
): Signal<T> => {
  if (typeof window === 'undefined') return signal(initial)
  const hash = options.mode ? options.mode === 'hash' : location.hash.startsWith('#/')
  function params() {
    return hash
      ? new URLSearchParams(location.hash.split('?').slice(1).join('?'))
      : new URLSearchParams(location.search)
  }
  function current() {
    const text = params().get(name)
    if (text === null) return initial
    if (typeof initial === 'number')
      return (text.trim() && Number.isFinite(Number(text)) ? Number(text) : initial) as T
    if (typeof initial === 'boolean')
      return (text === 'true' ? true : text === 'false' ? false : initial) as T
    return text as T
  }
  const state = signal(current())
  const sync = () => {
    state.value = current()
  }
  // pushState and replaceState do not emit native navigation events.
  const events = ['popstate', 'hashchange', 'bingox:query', 'bingox:location']
  for (const event of events) window.addEventListener(event, sync)
  let active = true
  onCleanup(() => {
    active = false
    for (const event of events) window.removeEventListener(event, sync)
  })
  return {
    get value() {
      return state.value
    },
    set value(next: T) {
      if (!active || (typeof next === 'number' && !Number.isFinite(next))) return
      const query = params()
      if (Object.is(state.value, next) && !(Object.is(initial, next) && query.has(name))) return
      if (Object.is(initial, next)) query.delete(name)
      else query.set(name, String(next))
      const url = new URL(location.href)
      if (hash) url.hash = (location.hash.split('?')[0] || '#/') + (query.size ? '?' + query : '')
      else url.search = query.toString()
      if (options.push) history.pushState(history.state, '', url)
      else history.replaceState(history.state, '', url)
      // Queue a model check for the originating field before a synchronous
      // guard can restore the URL. Listener registration order must not
      // leave a rejected draft visible when the final model equals its start.
      sync()
      window.dispatchEvent(new Event('bingox:query'))
    },
  }
}
// @preview-end
