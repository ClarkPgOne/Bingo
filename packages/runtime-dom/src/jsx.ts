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
  // @preview-start
  'bind:money'?: E extends HTMLInputElement ? number : never
  'bind:number'?: E extends HTMLInputElement ? number : never
  debounce?: number
  action?: E extends HTMLButtonElement
    ? string | { (): Promise<unknown>; readonly pending: boolean }
    : unknown
  pending?: E extends HTMLButtonElement ? Child : unknown
  // @preview-end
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

type Update<K extends string> = `onUpdate${Capitalize<K>}`
type BindingKey<P> = {
  [K in keyof P & string]: K extends 'children' | 'ref' | 'key' | 'constructor' | 'prototype'
    ? never
    : K extends Capitalize<K> | `onUpdate${string}`
      ? never
      : Update<K> extends keyof P
        ? NonNullable<P[Update<K>]> extends (...args: infer Args) => unknown
          ? Args extends [P[K]]
            ? K
            : never
          : never
        : never
}[keyof P & string]

type BindingPair<P, K extends keyof P & string> =
  | (Pick<P, K | (Update<K> & keyof P)> & { [A in `bind:${K}`]?: never })
  | ({ [A in `bind:${K}`]: P[K] } & { [A in K | Update<K>]?: never })

// Intersect the per-model choices without merging unrelated required props.
// A component with two models can use shorthand for either, both or neither.
type Bindings<P, K extends keyof P & string = BindingKey<P>> = [K] extends [never]
  ? P
  : Omit<P, K | Update<K>> &
      ({ [A in K]: (props: BindingPair<P, A>) => void }[K] extends (props: infer Choices) => void
        ? Choices
        : never)

type ComponentAttributes<P> = P extends unknown
  ? Bindings<P> &
      ('ref' extends keyof P ? unknown : { ref?: { current: any } | ((instance: any) => void) })
  : never

declare global {
  namespace JSX {
    type Element = Node
    type LibraryManagedAttributes<C, P> = ComponentAttributes<P>
    type ElementType = keyof IntrinsicElements | ((props: any) => Child)
    interface ElementChildrenAttribute {
      children: {}
    }
    interface IntrinsicElements extends Elements {}
  }
}
