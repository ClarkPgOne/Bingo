export const label = (id) => 'Bingo · ' + id
export function records(n, keys) {
  return Array.from({ length: n }, (_, id) => ({ id: keys[id], name: label(id) }))
}
export function changed(rows) {
  const next = rows.slice()
  for (let i = 0; i < next.length; i += 10) {
    next[i] = { id: rows[i].id, name: rows[i].name + '!' }
  }
  return next
}
export function swapped(rows) {
  const next = rows.slice()
  const last = rows.length - 1
  next[0] = rows[last]
  next[last] = rows[0]
  return next
}
