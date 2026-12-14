import { activateWhenVisible } from '@bingo/core/island'

const host = document.querySelector('#quantity')!
const island = activateWhenVisible(host, () => import('./activate'))
island.ready.catch(() => {
  const error = document.createElement('p')
  error.setAttribute('role', 'alert')
  error.textContent = 'The calculator could not load. Reload to try again.'
  host.appendChild(error)
})
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) island.dispose()
})
if (import.meta.hot) import.meta.hot.dispose(island.dispose)
