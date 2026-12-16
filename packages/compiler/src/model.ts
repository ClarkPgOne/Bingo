import type { NodePath } from '@babel/core'
import * as t from '@babel/types'
import { compilerError } from './diagnostics.js'
import { isComponentFunction } from './component.js'

export function componentProps(path: NodePath) {
  return (
    path.key === 0 &&
    path.listKey === 'params' &&
    !!path.parentPath &&
    isComponentFunction(path.parentPath)
  )
}

// The state pass has rewritten a component let to a writable .value expression.
// Explicit computed() handles stay as plain variables and are also read-only.
function computedHandle(receiver: t.Expression, path: NodePath) {
  if (t.isIdentifier(receiver)) {
    const declaration = path.scope.getBinding(receiver.name)?.path
    if (!declaration?.isVariableDeclarator() || !declaration.node.init) return false
    receiver = declaration.node.init
    path = declaration
  }
  if (!t.isCallExpression(receiver)) return false
  const { callee } = receiver
  let source: NodePath | undefined
  if (t.isIdentifier(callee)) {
    source = path.scope.getBinding(callee.name)?.path
    if (!source?.isImportSpecifier() || !t.isIdentifier(source.node.imported, { name: 'computed' }))
      return false
  } else {
    if (
      !t.isMemberExpression(callee) ||
      callee.computed ||
      !t.isIdentifier(callee.object) ||
      !t.isIdentifier(callee.property, { name: 'computed' })
    )
      return false
    source = path.scope.getBinding(callee.object.name)?.path
    if (!source?.isImportNamespaceSpecifier()) return false
  }
  return source.parentPath.isImportDeclaration() && source.parentPath.node.source.value === 'bingox'
}

export function componentModel(
  path: NodePath,
  name: string,
  expr: t.Expression,
  attrs: (t.JSXAttribute | t.JSXSpreadAttribute)[],
  tracked: Map<t.Identifier, 'signal' | 'computed'>,
) {
  const event = 'onUpdate' + name.charAt(0).toUpperCase() + name.slice(1)
  if (
    !/^[a-z][a-zA-Z0-9_$]*$/.test(name) ||
    /^(children|ref|key|constructor|prototype)$|^onUpdate[A-Z]/.test(name) ||
    !t.isMemberExpression(expr) ||
    attrs.some((attr) => {
      if (attr === path.node || !t.isJSXAttribute(attr)) return false
      const key = attr.name
      return t.isJSXIdentifier(key)
        ? key.name === name || key.name === event
        : key.namespace.name === 'bind' && key.name.name === name
    })
  ) {
    throw compilerError(path, 'BINGO_COMPONENT_BINDING')
  }
  const target = t.isIdentifier(expr.object) && path.scope.getBinding(expr.object.name)
  if (
    (target && tracked.get(target.identifier) === 'computed') ||
    computedHandle(expr.object, path)
  )
    throw compilerError(path, 'BINGO_DERIVED_BINDING')
  if (target && componentProps(target.path)) throw compilerError(path, 'BINGO_COMPONENT_BINDING')
  // Resolve the receiver on every write. A keyed row can change object identity.
  const next = path.scope.generateUidIdentifier('next')
  return t.objectProperty(
    t.stringLiteral(event),
    t.arrowFunctionExpression([next], t.assignmentExpression('=', t.cloneNode(expr), next)),
  )
}
