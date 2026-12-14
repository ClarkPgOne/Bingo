import type { Child } from './index.js'

type Handler<E extends Element, T extends Event> = (event: T & { currentTarget: E }) => void
export type DOMAttributes<E extends Element> = {
  children?: Child
  class?: string | null
  className?: string | null
  style?: string | Partial<CSSStyleDeclaration> | Record<string, string | number>
  ref?: (el: E) => void
  'bind:value'?: string | number
  'bind:checked'?: boolean
  'bind:values'?: E extends HTMLSelectElement ? string[] : never
  'bind:committed'?: E extends HTMLInputElement | HTMLTextAreaElement ? string : never
  onClick?: Handler<E, MouseEvent>
  onDoubleClick?: Handler<E, MouseEvent>
  onSubmit?: Handler<E, SubmitEvent>
  onInput?: Handler<E, Event>
  onChange?: Handler<E, Event>
  onKeyDown?: Handler<E, KeyboardEvent>
  onKeyUp?: Handler<E, KeyboardEvent>
  onFocus?: Handler<E, FocusEvent>
  onBlur?: Handler<E, FocusEvent>
  onPointerDown?: Handler<E, PointerEvent>
  onPointerUp?: Handler<E, PointerEvent>
  [attr: string]: unknown
}
type Tags = HTMLElementTagNameMap & Omit<SVGElementTagNameMap, keyof HTMLElementTagNameMap>
type Elements = { [K in keyof Tags]: DOMAttributes<Tags[K]> }

declare global {
  namespace JSX {
    type Element = Node
    type ElementType = keyof IntrinsicElements | ((props: any) => Child)
    interface ElementChildrenAttribute {
      children: {}
    }
    interface IntrinsicElements extends Elements {}
  }
}
