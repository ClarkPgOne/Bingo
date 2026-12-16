export default function Cart() {
  'use bingox'

  let items = [
    { id: 1, name: 'Notebook', price: 12, quantity: 1 },
    { id: 2, name: 'Ink pen', price: 4, quantity: 2 },
  ]
  let nextId = 3
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const shipping = subtotal > 0 && subtotal < 30 ? 3 : 0
  const total = subtotal + shipping

  function add() {
    items.push({ id: nextId++, name: 'Pencil', price: 2, quantity: 1 })
  }

  function limit(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget
    if (input.value)
      input.value = String(Math.min(99, Math.max(0, Math.trunc(Number(input.value)))))
  }

  return (
    <section class="cart-demo" aria-label="Shopping cart">
      <div class="cart-actions">
        <strong>Cart ({items.length})</strong>
        <button disabled={items.length < 2} onClick={() => items.reverse()}>
          Reverse
        </button>
        <button onClick={add}>+ Pencil</button>
      </div>
      <div class="cart-lines">
        {items.map((item, index) => (
          <div key={item.id} class="cart-line">
            <span>
              {item.name} <small>${item.price}</small>
            </span>
            <input
              type="number"
              min="0"
              max="99"
              aria-label={item.name + ' quantity'}
              onInput={limit}
              bind:value={item.quantity}
            />
            <strong>${item.price * item.quantity}</strong>
            <button aria-label={'Remove ' + item.name} onClick={() => items.splice(index, 1)}>
              ×
            </button>
          </div>
        ))}
        {!items.length && <p>Your cart is empty.</p>}
      </div>
      <div class="cart-summary">
        <small>Shipping ${shipping} · Free from $30</small>
        <strong>Total ${total}</strong>
      </div>
    </section>
  )
}
