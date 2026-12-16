export function Quantity(props: { active: boolean }) {
  'use bingox'
  let count = 1
  let message = ''
  const total = count * 18
  return (
    <div class="calculator">
      <div class="quantity">
        <div role="group" aria-label="Notebooks">
          <button
            aria-label="Remove one"
            disabled={!props.active || count <= 1}
            onClick={() => count--}
          >
            −
          </button>
          <strong>{count}</strong>
          <button
            aria-label="Add one"
            disabled={!props.active || count >= 99}
            onClick={() => count++}
          >
            +
          </button>
        </div>
        <output aria-live="polite">${total}</output>
      </div>
      <label class="inscription">
        <span>
          Cover inscription <small>{message.length} / 24</small>
        </span>
        <input
          name="inscription"
          placeholder="Optional initials or name"
          maxlength="24"
          bind:value={message}
        />
      </label>
    </div>
  )
}
