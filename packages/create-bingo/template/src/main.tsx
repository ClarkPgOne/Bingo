import { mount, derived } from '@bingo/core'
import './style.css'

function App() {
  let count = 0
  const double = derived(() => count * 2)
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
