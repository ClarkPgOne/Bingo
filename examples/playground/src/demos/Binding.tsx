import { derived } from '@bingo/core'

export default function Binding() {
  let name = 'Bingo'
  const greeting = derived(() => name.trim() || 'friend')

  return (
    <section class="binding">
      <h2>Hello, {greeting}!</h2>
      <label>
        Your name
        <input bind:value={name} maxLength="20" />
      </label>
      <button onClick={() => (name = '')}>Clear input</button>
    </section>
  )
}
