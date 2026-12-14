import { For, derived } from '@bingo/core'

export default function Todos() {
  let text = ''
  let items = [
    { id: 1, title: 'Learn about reactivity', done: true },
    { id: 2, title: 'Build a component', done: false },
  ]
  const remaining = derived(() => items.filter((item) => !item.done).length)

  function add() {
    if (!text.trim()) return
    const id = (items.at(-1)?.id ?? 0) + 1
    items = [...items, { id, title: text.trim(), done: false }]
    text = ''
  }

  function toggle(id: number) {
    items = items.map((item) => (item.id === id ? { ...item, done: !item.done } : item))
  }

  return (
    <section class="todos">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input bind:value={text} placeholder="Add a task" maxLength="40" aria-label="New task" />
        <button disabled={!text.trim()}>Add</button>
      </form>
      <ul>
        <For each={items} by={(item) => item.id}>
          {(item) => (
            <li>
              <label>
                <input type="checkbox" checked={item().done} onChange={() => toggle(item().id)} />
                <span>{item().title}</span>
              </label>
              <button
                aria-label="Delete task"
                onClick={() => (items = items.filter((i) => i.id !== item().id))}
              >
                ×
              </button>
            </li>
          )}
        </For>
      </ul>
      <small>
        {remaining} {remaining === 1 ? 'task' : 'tasks'} left
      </small>
    </section>
  )
}
