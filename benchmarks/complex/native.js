import {
  FIELD_COUNT,
  tree,
  leafAt,
  records,
  changeRecords,
  readRecord,
  writeRecord,
  validate,
} from './model.js'

function treeDriver(host) {
  const { root, leaves } = tree((value) => document.createTextNode(value))
  function render(node) {
    const el = document.createElement(node.children ? 'div' : 'span')
    if (node.children) for (const child of node.children) el.appendChild(render(child))
    else el.appendChild(node)
    return el
  }
  host.replaceChildren(render(root))
  return {
    update(step) {
      leaves[leafAt(step)].data = String(step)
    },
    dispose() {
      host.replaceChildren()
    },
  }
}

function deepDriver(host) {
  const data = records()
  const el = document.createElement('div')
  const nodes = data.map((row) => {
    const span = document.createElement('span')
    const text = document.createTextNode(readRecord(row))
    span.appendChild(text)
    el.appendChild(span)
    return text
  })
  host.replaceChildren(el)
  return {
    update(step) {
      changeRecords(step, (i, value) => {
        writeRecord(data[i], value)
        nodes[i].data = readRecord(data[i])
      })
    },
    dispose() {
      host.replaceChildren()
    },
  }
}

function formDriver(host) {
  const form = document.createElement('form')
  const group = document.createDocumentFragment()
  for (let i = 0; i < FIELD_COUNT; i++) {
    const label = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'text'
    const status = document.createElement('span')
    status.textContent = validate('')
    label.append(input, status)
    group.appendChild(label)
  }
  form.appendChild(group)
  function onInput(event) {
    const input = event.target
    const text = input.nextElementSibling.firstChild
    const next = validate(input.value)
    if (text.data !== next) text.data = next
  }
  form.addEventListener('input', onInput)
  host.replaceChildren(form)
  return {
    settle() {},
    dispose() {
      form.removeEventListener('input', onInput)
      host.replaceChildren()
    },
  }
}

export function create(host, scenario) {
  if (scenario === 'tree') return treeDriver(host)
  if (scenario === 'deep') return deepDriver(host)
  if (scenario === 'form') return formDriver(host)
  throw Error('Unknown scenario: ' + scenario)
}
