import { mount } from 'bingox'
import 'bingox/dense.css'
import './style.css'

function App() {
  'use bingox'

  let count = 0
  const double = count * 2
  return (
    <main>
      <p>BingoX</p>
      <h1>Hello, BingoX!</h1>
      <button onClick={() => count++}>Clicks: {count}</button>
      <button class="reset" onClick={() => (count = 0)}>
        Reset
      </button>
      <p>Double the count is {double}</p>
    </main>
  )
}
mount(App, '#app')
