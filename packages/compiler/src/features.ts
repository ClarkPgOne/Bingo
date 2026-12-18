import type { NodePath } from '@babel/core'
import * as t from '@babel/types'
import { collection } from './automatic.js'
import { compilerError } from './diagnostics.js'

function named(path: NodePath, name: string, module: string) {
  const spec = path.scope.getBinding(name)?.path
  if (
    spec?.isImportSpecifier() &&
    t.isIdentifier(spec.node.imported) &&
    spec.parentPath.isImportDeclaration() &&
    spec.parentPath.node.source.value === module
  )
    return spec.node.imported.name
}

export function fieldKey(path: NodePath<t.VariableDeclarator>, field: string, file?: string) {
  const fn = path.getFunctionParent()!
  const id =
    (fn.isFunctionDeclaration() || fn.isFunctionExpression()) && fn.node.id
      ? fn.node.id
      : fn.parentPath.isVariableDeclarator()
        ? fn.parentPath.node.id
        : undefined
  // Keep the key stable across checkouts without exposing absolute build paths.
  const component = t.isIdentifier(id) ? id.name : 'default'
  if (!file) return component + ':' + field
  const normalized = file.replaceAll('\\', '/')
  const absolute = /^(?:[a-z]:)?\//i.test(normalized)
  const start = absolute ? normalized.indexOf('/src/') : -1
  // Keep parent feature names for same-named fields in deep module trees.
  // A relative filename already identifies the module within the project.
  const moduleName =
    start >= 0
      ? normalized.slice(start + 1)
      : absolute
        ? normalized.split('/').slice(-3).join('/')
        : normalized
  return [moduleName, component, field].join(':')
}

function passwordType(
  type: t.Expression,
  scope: NodePath['scope'],
  seen = new Set<t.Node>(),
): boolean {
  if (seen.has(type)) return false
  seen.add(type)
  if (t.isConditionalExpression(type))
    return passwordType(type.consequent, scope, seen) || passwordType(type.alternate, scope, seen)
  if (t.isTSAsExpression(type) || t.isTSSatisfiesExpression(type) || t.isTSNonNullExpression(type))
    return passwordType(type.expression, scope, seen)
  if (t.isIdentifier(type)) {
    const binding = scope.getBinding(type.name)
    if (binding?.constant && binding.path.isVariableDeclarator()) {
      const init = binding.path.node.init
      if (t.isExpression(init)) return passwordType(init, binding.path.scope, seen)
    }
  }
  if (t.isTemplateLiteral(type) && !type.expressions.length)
    return type.quasis[0].value.cooked?.toLowerCase() === 'password'
  return t.isStringLiteral(type) && type.value.toLowerCase() === 'password'
}

// Inspect references before rewriting local reads. Only follow the object
// side of a member expression, never a record index used as a lookup key.
export function passwordBinding(path: NodePath<t.VariableDeclarator>, name: string) {
  return (
    path.scope.getBinding(name)?.referencePaths.some((ref) => {
      let target = ref
      while (target.key === 'object' && target.parentPath?.isMemberExpression())
        target = target.parentPath
      const attr = target.parentPath?.isJSXExpressionContainer() && target.parentPath.parentPath
      if (!attr || !attr.isJSXAttribute() || !attr.parentPath.isJSXOpeningElement()) return false
      const binding = attr.node.name
      const input = attr.parentPath.node
      if (
        !t.isJSXNamespacedName(binding) ||
        binding.namespace.name !== 'bind' ||
        !t.isJSXIdentifier(input.name, { name: 'input' })
      )
        return false
      const type = attribute(input, 'type')
      return type && passwordType(value(type), attr.scope)
    }) ?? false
  )
}

export function stateMacro(
  path: NodePath<t.VariableDeclarator>,
  kind: string,
  helper: (name: 'signal' | 'deepSignal') => t.Identifier,
  server: boolean,
  filename: string,
  sensitive: boolean,
) {
  const { id, init } = path.node
  if (!t.isIdentifier(id) || !t.isCallExpression(init) || !t.isIdentifier(init.callee)) return
  const name = init.callee.name
  const args = init.arguments
  const first = args[0]
  if (named(path, name, 'bingox/memory') === 'remember') {
    if (kind !== 'let' || !t.isExpression(first) || args.length > 2)
      throw compilerError(path, 'BINGO_STATE_MACRO')
    if (sensitive) throw compilerError(path, 'BINGO_PASSWORD_STATE')
    const cell = t.callExpression(helper(collection(first) ? 'deepSignal' : 'signal'), [first])
    path.node.init = server
      ? cell
      : t.callExpression(t.memberExpression(init.callee, t.identifier('cell')), [
          cell,
          t.stringLiteral(fieldKey(path, id.name, filename)),
          ...args.slice(1),
        ])
    return 'signal'
  }
  if (named(path, name, 'bingox/forms') === 'queryParam') {
    if (kind !== 'let' || !t.isExpression(args[1]) || args.length > 3)
      throw compilerError(path, 'BINGO_STATE_MACRO')
    if (sensitive) throw compilerError(path, 'BINGO_PASSWORD_STATE')
    path.node.init = server
      ? t.callExpression(helper('signal'), [args[1]])
      : t.callExpression(t.memberExpression(init.callee, t.identifier('cell')), args)
    return 'signal'
  }
  const aggregate = named(path, name, 'bingox/compute')
  if (aggregate && ['sumBy', 'countBy', 'avgBy', 'groupBy'].includes(aggregate)) {
    if (kind !== 'const' || !t.isExpression(first) || args.length !== 2 || !t.isExpression(args[1]))
      throw compilerError(path, 'BINGO_STATE_MACRO')
    path.node.init = t.callExpression(t.memberExpression(init.callee, t.identifier('track')), [
      t.arrowFunctionExpression([], first),
      args[1],
    ])
    return 'computed'
  }
}

function attribute(node: t.JSXOpeningElement, key: string) {
  return node.attributes.find(
    (attr): attr is t.JSXAttribute =>
      t.isJSXAttribute(attr) && t.isJSXIdentifier(attr.name, { name: key }),
  )
}
function value(attr: t.JSXAttribute) {
  const node = attr.value
  if (t.isJSXExpressionContainer(node) && t.isExpression(node.expression)) return node.expression
  if (t.isStringLiteral(node)) return node
  return t.booleanLiteral(true)
}

// Lower button sugar to the standard event, attributes and conditional child.
// SSR, hydration and client mounts then share exactly the same semantics.
export function actionButton(path: NodePath<t.JSXElement>) {
  const node = path.node.openingElement
  if (!t.isJSXIdentifier(node.name, { name: 'button' })) return
  const action = attribute(node, 'action')
  if (!action || !t.isJSXExpressionContainer(action.value)) return
  const handle = value(action)
  if (t.isStringLiteral(handle)) return
  const pending = attribute(node, 'pending')
  const disabled = attribute(node, 'disabled')
  if (
    (!t.isIdentifier(handle) && !t.isMemberExpression(handle)) ||
    attribute(node, 'onClick') ||
    attribute(node, 'aria-busy') ||
    node.attributes.some(
      (attr) =>
        t.isJSXAttribute(attr) &&
        t.isJSXIdentifier(attr.name) &&
        ['action', 'pending', 'disabled'].includes(attr.name.name) &&
        attr !== attribute(node, attr.name.name),
    )
  )
    throw compilerError(path, 'BINGO_ACTION')
  node.attributes = node.attributes.filter((a) => a !== action && a !== pending && a !== disabled)
  const busy = () => t.memberExpression(t.cloneNode(handle), t.identifier('pending'))
  const add = (key: string, expr: t.Expression) =>
    node.attributes.push(t.jsxAttribute(t.jsxIdentifier(key), t.jsxExpressionContainer(expr)))
  const blocked = () =>
    disabled ? t.logicalExpression('||', t.cloneNode(value(disabled)), busy()) : busy()
  add('disabled', blocked())
  add('aria-busy', busy())
  // The DOM can still appear enabled until the next flush. Guard at dispatch
  // as well, even for queued and parallel actions or an explicit submit button.
  const event = path.scope.generateUidIdentifier('event')
  add(
    'onClick',
    t.arrowFunctionExpression(
      [event],
      t.conditionalExpression(
        blocked(),
        t.callExpression(
          t.memberExpression(t.cloneNode(event), t.identifier('preventDefault')),
          [],
        ),
        t.callExpression(t.cloneNode(handle), []),
      ),
    ),
  )
  if (!attribute(node, 'type'))
    node.attributes.push(t.jsxAttribute(t.jsxIdentifier('type'), t.stringLiteral('button')))
  if (pending) {
    const content = t.jsxFragment(
      t.jsxOpeningFragment(),
      t.jsxClosingFragment(),
      path.node.children,
    )
    path.node.children = [
      t.jsxExpressionContainer(t.conditionalExpression(busy(), value(pending), content)),
    ]
  }
}

export function smartControl(path: NodePath, node: t.JSXOpeningElement, key: string) {
  const name = key.slice(5)
  const debounce = attribute(node, 'debounce')
  if (name === 'value' && !debounce) return
  if (['values', 'committed', 'checked'].includes(name)) return
  let codec: t.Expression = t.nullLiteral()
  if (!['money', 'number', 'value'].includes(name)) {
    const local = path.scope.getBinding(name)?.path
    const init = local?.isVariableDeclarator() && local.node.init
    if (
      !init ||
      !t.isCallExpression(init) ||
      !t.isIdentifier(init.callee) ||
      named(local!, init.callee.name, 'bingox/forms') !== 'defineBinding'
    )
      throw compilerError(path, 'BINGO_BINDING')
    codec = t.identifier(name)
  }
  const tag = node.name
  const type = attribute(node, 'type')?.value
  const text =
    !type ||
    (t.isStringLiteral(type) &&
      (name === 'value'
        ? /^(text|search|tel|email|password|url)$/i
        : name === 'number'
          ? /^(number|text)$/i
          : /^text$/i
      ).test(type.value))
  if (
    !(
      (t.isJSXIdentifier(tag, { name: 'input' }) && text) ||
      (name === 'value' && t.isJSXIdentifier(tag, { name: 'textarea' }))
    ) ||
    attribute(node, 'value') ||
    attribute(node, 'checked') ||
    node.attributes.filter(
      (a) =>
        t.isJSXAttribute(a) && t.isJSXNamespacedName(a.name) && a.name.namespace.name === 'bind',
    ).length !== 1
  )
    throw compilerError(path, 'BINGO_FORM_BINDING')
  return { name, codec }
}
