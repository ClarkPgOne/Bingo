import { derived } from '@bingo/core'

export default function Counter() {
  let count = 0
  const double = derived(() => count * 2)

  return (
    <section class="counter">
      <div>
        <button onClick={() => count--}>−</button>
        <strong>{count}</strong>
        <button onClick={() => count++}>+</button>
      </div>
      <p>
        Double <b>{double}</b>
      </p>
    </section>
  )
}
