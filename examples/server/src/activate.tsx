import { hydrate } from 'bingox/hydrate'
import { Quantity } from './Quantity'

export default function activate(host: Element) {
  return hydrate(() => <Quantity active={true} />, host)
}
