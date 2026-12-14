import { effect, mount } from '@bingo/core'
import { createRouter } from '@bingo/router'
import { createStore } from '@bingo/store'
import { Examples } from './Examples'
import { Benchmarks } from './Benchmarks'
import { Guide } from './Guide'
import { Copy, Icon } from './ui'
import './style.css'

const links = [
  ['/', 'Examples'],
  ['/bench', 'Benchmarks'],
  ['/guide', 'Guide'],
]
function App() {
  const router = createRouter({
    '/': Examples,
    '/bench': Benchmarks,
    '/guide': Guide,
    '*': () => (
      <main class="container intro">
        <h1>Page not found</h1>
        <a href="#/">Back to examples</a>
      </main>
    ),
  })
  const { state, patch } = createStore({ dark: localStorage.getItem('bingo-theme') === 'dark' })
  effect(() => {
    document.documentElement.dataset.theme = state.dark ? 'dark' : 'light'
    localStorage.setItem('bingo-theme', state.dark ? 'dark' : 'light')
  })
  effect(() => {
    document.title = 'Bingo · ' + (links.find(([path]) => path === router.path)?.[1] ?? '404')
  })
  return (
    <>
      <header class="header">
        <div class="container navbar">
          <a href="#/" class="brand">
            <img width="34" height="34" src="/bingo.svg" alt="" />
            Bingo<span>v0.1.0 α</span>
          </a>
          <nav>
            {links.map(([path, label]) => (
              <a href={'#' + path} aria-current={router.path === path ? 'page' : null}>
                {label}
              </a>
            ))}
          </nav>
          <div class="actions">
            <button
              class="icon-button"
              aria-label={state.dark ? 'Switch to light mode' : 'Switch to dark mode'}
              title="Toggle theme"
              onClick={() => patch({ dark: !state.dark })}
            >
              <Icon name={state.dark ? 'sun' : 'moon'} size={19} />
            </button>
            <Copy text="npm run dev" title="Copy start command" label="npm run dev" />
          </div>
        </div>
      </header>
      <router.View />
    </>
  )
}
mount(App, '#app')
