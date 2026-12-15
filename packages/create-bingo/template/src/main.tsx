import { mount } from '@bingo/core'
import '@bingo/core/dense.css'
import './style.css'

function App() {
  'use bingo'

  let count = 0
  const double = count * 2
  return (
    <main>
      <p>Bingo</p>
      <h1>Hello, Bingo!</h1>
      <button onClick={() => count++}>Clicks: {count}</button>
      <button class="reset" onClick={() => (count = 0)}>
        Reset
      </button>
      <p>Double the count is {double}</p>
    </main>
  )
}
mount(App, '#app')
