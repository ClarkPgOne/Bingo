import { preedit } from './preedit.js'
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
  const phase = preedit(node)
  let composing = phase === 'abandoned' ? undefined : phase
  function commit() {
    if (read(binding) !== node.value) write(binding, node.value)
  }
  listen(node, 'compositionstart', () => {
    composing = 'explicit'
  })
  listen(node, 'compositionend', () => {
    composing = undefined
    commit()
  })
  listen(node, 'focus', () => {
    // Keep a late compositionend valid through blur, up to the next focus.
    if (!composing) return
    composing = undefined
    node.value = read(binding) as string
  })
  listen(node, 'input', (event) => {
    if ((event as InputEvent).isComposing) {
      composing ??= 'implicit'
      return
    }
    if (composing === 'implicit') composing = undefined
    if (!composing) commit()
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
    'bind:smart': smart,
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
  else if (smart && (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement)) {
    const attach = (smart as () => (input: typeof node) => void)()
    attach(node)
  } else throw new TypeError('BingoX: incompatible form control')
  if (ref) untrack((ref as () => (element: Element) => void)(), node)
  return node
}

export interface InputBinding<T> {
  format(value: T): string
  parse(text: string): T | undefined
  edit?(value: T): string
}
export function defineBinding<T>(codec: InputBinding<T>) {
  return codec
}

// Adjacent prices usually share the same currency. Keep one stateless codec
// instead of constructing a formatter per row or retaining every currency.
let lastMoney: { currency: string; codec: InputBinding<number> } | undefined
function money(currency: string): InputBinding<number> {
  if (lastMoney?.currency === currency) return lastMoney.codec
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
  const codec: InputBinding<number> = {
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
  lastMoney = { currency, codec }
  return codec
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
  const revision = queryRevision.get(source as object)
  type Target = [Record<PropertyKey, unknown>, PropertyKey]
  function current() {
    if (typeof source === 'function') {
      const [record, key] = source() as Target
      return { record, key, value: record[key] }
    }
    return {
      record: undefined,
      key: revision?.(),
      value: read(source as Binding),
    }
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

  // Apply reactive limits together so that a draft never sees a new minimum
  // with the old step. Keep static attributes on the normal DOM path.
  const limits = ['min', 'max', 'step'].filter((key) => typeof ordinary[key] === 'function')
  for (const key of limits) delete ordinary[key]

  function attach(node: TextInput) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let pending: { text: string; value: unknown } | undefined
    let rejected: typeof pending
    let disposed = false
    let submitRoot: Node | undefined
    let submitOwner: HTMLFormElement | null = null
    let composing: 'explicit' | 'implicit' | undefined
    let blurred = false
    let echo: string | undefined
    let editing = node.ownerDocument.activeElement === node
    let previous = untrack(current)
    function cancel() {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      pending = undefined
      submitRoot?.removeEventListener('submit', submit, true)
      submitRoot = undefined
      submitOwner?.removeEventListener('submit', submit, true)
      submitOwner = null
    }
    function display(value: unknown) {
      const text = editing && codec.edit ? codec.edit(value) : codec.format(value)
      if (node.value !== text) node.value = text
      rejected = undefined
      if (typeof value === 'number') valid(value)
      else node.setCustomValidity('')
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
      echo = undefined
      display(next.value)
      return true
    }
    function valid(value: unknown) {
      let ok = value !== undefined
      if (typeof value === 'number') {
        const min = node.getAttribute('min')
        const max = node.getAttribute('max')
        const step = Number(node.getAttribute('step'))
        const units = (value - Number(min)) / step
        ok =
          Number.isFinite(value) &&
          !(min !== null && value < Number(min)) &&
          !(max !== null && value > Number(max)) &&
          !(step > 0 && Math.abs(units - Math.round(units)) > 1e-9)
      }
      node.setCustomValidity(ok ? '' : 'Enter a valid value.')
      return ok
    }
    function assign(value: unknown) {
      if (Object.is(value, previous.value)) return
      if (previous.record) previous.record[previous.key] = value
      else {
        write(source as Binding, value)
        previous.key = revision?.()
      }
      previous.value = value
    }
    function flush() {
      const draft = pending
      cancel()
      // A blur or submit can run before the effect for a new target or range.
      if (draft && !sync() && draft.text === node.value) accept(draft.text, draft.value, true)
    }
    function submit(event: Event) {
      if (event.target !== node.form) return
      if (!composing) flush()
      if (composing || node.validity.customError) {
        // Cancel both native submission and the application's submit handler.
        // Preventing the default alone still lets JSX handlers save stale data.
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    function watchSubmit() {
      // A form attribute or a form ID can change while the draft is active.
      // Capture within the current tree and resolve the owner at submit time.
      submitRoot = node.getRootNode()
      submitRoot.addEventListener('submit', submit, true)
      // The entire form may move to a different tree before the next edit.
      submitOwner = node.form
      submitOwner?.addEventListener('submit', submit, true)
    }
    function input(immediate = false) {
      cancel()
      if (sync()) return
      const text = node.value
      let value: unknown
      try {
        value = codec.parse(text)
      } catch {
        value = undefined
      }
      // Parsing can dispose the editor. Otherwise validate now so native
      // form submission sees invalid drafts even during the debounce delay.
      if (!disposed) accept(text, value, immediate)
    }
    function accept(text: string, value: unknown, immediate: boolean) {
      if (!valid(value)) {
        rejected = { text, value }
        return
      }
      rejected = undefined
      if (!delay || immediate) return assign(value)
      pending = { text, value }
      timer = setTimeout(flush, delay)
      watchSubmit()
    }
    function revalidate() {
      if (disposed || composing || sync()) return
      if (pending) {
        // Keep the original debounce deadline, even if this limit is temporary.
        valid(pending.value)
      } else if (rejected) {
        // Reuse the parsed edit. A formatted currency string is not an edit.
        if (rejected.text !== node.value || typeof rejected.value !== 'number') return
        accept(rejected.text, rejected.value, !editing)
        if (!editing && !node.validity.customError) display(current().value)
      } else if (typeof previous.value === 'number') valid(previous.value)
    }
    function start(mode: typeof composing) {
      cancel()
      composing = mode
      echo = undefined
      watchSubmit()
    }
    function finish() {
      if (!composing) return
      composing = undefined
      input(blurred)
      if (blurred && !node.validity.customError) display(current().value)
      blurred = false
      echo = node.value
    }
    listen(node, 'compositionstart', () => start('explicit'))
    listen(node, 'compositionend', finish)
    listen(node, 'input', (event) => {
      // Hydration may have missed the start of a composition session.
      if ((event as InputEvent).isComposing) {
        if (!composing) start('implicit')
      } else if (composing === 'implicit') finish()
      else if (!composing) {
        const duplicate = echo === node.value
        echo = undefined
        if (!duplicate) input()
      }
    })
    listen(node, 'focus', () => {
      editing = true
      if (blurred && composing) {
        // A keyboard can close without an end event. Wait through blur for a
        // late commit, then abandon only the interrupted preedit on refocus.
        composing = undefined
        cancel()
        previous = untrack(current)
        display(previous.value)
      }
      blurred = false
      if (codec.edit && !pending && !composing && !rejected) {
        // A browser can select the whole formatted string before firing focus.
        // Replacing it must not turn the next keystroke into an append.
        display(current().value)
        node.select()
      }
    })
    listen(node, 'blur', () => {
      editing = false
      if (composing) {
        blurred = true
        return
      }
      if (pending) flush()
      if (!node.validity.customError) {
        display(current().value)
        // A trailing input can follow compositionend and a synchronous blur.
        // The displayed currency is now formatted, no longer the raw edit.
        if (echo !== undefined) echo = node.value
      }
    })
    onCleanup(() => {
      disposed = true
      cancel()
    })
    if (limits.length) {
      let initialized = false
      effect(() => {
        for (const key of limits) {
          const value = option(props[key])
          if (value == null || value === false) node.removeAttribute(key)
          else node.setAttribute(key, value === true ? '' : String(value))
        }
        if (initialized) untrack(revalidate)
        initialized = true
      })
    }
    // Preserve a pre-hydration draft, including an incomplete decimal.
    const phase = preedit(node)
    if (phase === 'abandoned') display(previous.value)
    else if (phase) {
      start(phase)
      blurred = !editing
    } else if (node.value !== node.defaultValue) input(true)
    else display(previous.value)
    effect(() => {
      sync()
    })
  }
  return { ...ordinary, 'bind:smart': () => attach }
}

// Only debounced URL controls need to distinguish two records with the same value.
// Do not add routing metadata to ordinary signals or their public interface.
const queryRevision = new WeakMap<object, () => number>()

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

// Match the macro's primitive type even when the initial value is a literal.
function queryCell<T extends ParamValue>(
  name: string,
  initial: T,
  options?: QueryOptions,
): Signal<QueryValue<T>>
function queryCell(
  name: string,
  initial: ParamValue,
  options: QueryOptions = {},
): Signal<ParamValue> {
  if (typeof window === 'undefined') return signal(initial)
  const hash = options.mode ? options.mode === 'hash' : location.hash.startsWith('#/')
  function params() {
    return new URLSearchParams(hash ? location.hash.split('?').slice(1).join('?') : location.search)
  }
  function current() {
    const text = params().get(name)
    if (text === null) return initial
    if (typeof initial === 'number')
      return text.trim() && Number.isFinite(Number(text)) ? Number(text) : initial
    if (typeof initial === 'boolean')
      return text === 'true' ? true : text === 'false' ? false : initial
    return text
  }
  const state = signal(current())
  const route = () => (hash ? location.hash.split('?')[0] || '#/' : location.pathname)
  let path = route()
  let revision = 0
  const changed = signal(0)
  const sync = (event?: Event) => {
    const next = route()
    if (path !== next || event?.type === 'popstate') {
      path = next
      changed.value = ++revision
    }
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
  const field = {
    get value() {
      return state.value
    },
    set value(next: ParamValue) {
      if (!active || (typeof next === 'number' && !Number.isFinite(next))) return
      const query = params()
      if (Object.is(state.value, next) && !(Object.is(initial, next) && query.has(name))) return
      if (Object.is(initial, next)) query.delete(name)
      else query.set(name, String(next))
      const url = new URL(location.href)
      if (hash) url.hash = route() + (query.size ? '?' + query : '')
      else url.search = query.toString()
      // Keep this entry provisional until a router accepts the edit. A rejected
      // search must not consume the user's next Back or erase Forward history.
      const original = location.href
      history.replaceState(history.state, '', url)
      // Queue a model check for the originating field before a synchronous
      // guard can restore the URL. Listener registration order must not
      // leave a rejected draft visible when the final model equals its start.
      sync()
      const edit = new CustomEvent('bingox:query', {
        detail: hash ? 'hash' : 'history',
        cancelable: options.push === true,
      })
      if (window.dispatchEvent(edit) && edit.cancelable && location.href === url.href) {
        // No router claimed the push. Preserve the original entry and host state.
        history.replaceState(history.state, '', original)
        history.pushState(history.state, '', url)
      }
    },
  }
  // A fragment write can be observed by blur before hashchange is delivered.
  queryRevision.set(field, () => (route() === path ? changed.value : revision + 1))
  return field
}

queryParam.cell = queryCell
