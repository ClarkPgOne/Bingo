import { hydrate } from '@bingo/core/hydrate'
import { Quantity } from './Quantity'

export default function activate(host: Element) {
  return hydrate(() => <Quantity active={true} />, host)
}
