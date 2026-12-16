import type { NodePath } from '@babel/core'
import * as t from '@babel/types'

// Match named JSX components, assigned arrows and anonymous default exports.
export function isComponentFunction(fn: NodePath) {
  if (!fn.isFunction()) return false
  const id =
    (fn.isFunctionDeclaration() || fn.isFunctionExpression()) && fn.node.id
      ? fn.node.id
      : fn.parentPath.isVariableDeclarator()
        ? fn.parentPath.node.id
        : undefined
  return (
    fn.parentPath.isExportDefaultDeclaration() || (t.isIdentifier(id) && /^[A-Z]/.test(id.name))
  )
}

// Type assertions disappear before execution. Check the surrounding expression
// when deciding if a read supplied a function receiver or a setup initializer.
export function outerExpression(path: NodePath) {
  while (
    path.parentPath?.isTSNonNullExpression() ||
    path.parentPath?.isTSAsExpression() ||
    path.parentPath?.isTSSatisfiesExpression() ||
    path.parentPath?.isTSTypeAssertion() ||
    path.parentPath?.isTSInstantiationExpression() ||
    path.parentPath?.isParenthesizedExpression()
  )
    path = path.parentPath
  return path
}

export function unboundRead(path: NodePath, read: t.Expression) {
  const outer = outerExpression(path)
  return outer.key === 'callee' || outer.key === 'tag'
    ? t.sequenceExpression([t.numericLiteral(0), read])
    : read
}

// JSX tag roots live outside the normal Identifier traversal.
export function tagRoot(name: t.JSXIdentifier | t.JSXMemberExpression) {
  while (t.isJSXMemberExpression(name)) name = name.object
  return name
}
