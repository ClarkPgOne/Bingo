import type { NodePath } from '@babel/core'
import * as t from '@babel/types'
import { isComponentFunction, tagRoot, unboundRead } from './component.js'
import { compilerError } from './diagnostics.js'

type Field = { key: t.Identifier; local: t.Identifier; fallback?: t.Expression }

// Share the same eligibility check with automatic calculations. Never defer or
// replay a default initializer with user code, nor read an effectful key twice.
function fields(path: NodePath): Field[] | undefined {
  const fn = path.getFunctionParent()
  if (!fn || fn.node.params.length !== 1 || fn.node.generator) return
  if (!isComponentFunction(fn)) return

  const param = fn.node.params[0]
  const pattern = path.isVariableDeclarator() ? path.node.id : path.node
  if (!t.isObjectPattern(pattern)) return
  if (pattern !== param) {
    const decl = path.parentPath
    if (
      !path.isVariableDeclarator() ||
      !decl?.isVariableDeclaration({ kind: 'const' }) ||
      decl.node.declarations.length !== 1 ||
      decl.parentPath.node !== fn.node.body ||
      !t.isIdentifier(param) ||
      !t.isIdentifier(path.node.init, { name: param.name }) ||
      !fn.scope.getBinding(param.name)?.constant
    )
      return
  }
  const out: Field[] = []
  for (const field of pattern.properties) {
    if (!t.isObjectProperty(field) || field.computed || !t.isIdentifier(field.key)) return
    const value = field.value
    const local = t.isAssignmentPattern(value) ? value.left : value
    const fallback = t.isAssignmentPattern(value) ? value.right : undefined
    if (!t.isIdentifier(local)) return
    if (
      fallback &&
      !t.isStringLiteral(fallback) &&
      !t.isBooleanLiteral(fallback) &&
      !t.isNumericLiteral(fallback) &&
      !t.isNullLiteral(fallback) &&
      !t.isBigIntLiteral(fallback) &&
      !(t.isUnaryExpression(fallback, { operator: '-' }) && t.isNumericLiteral(fallback.argument))
    )
      return
    const binding = fn.scope.getBinding(local.name)
    if (!binding?.constant) return
    out.push({ key: field.key, local, fallback })
  }
  return out.length ? out : undefined
}

export function isDestructuredProp(path: NodePath) {
  return (
    (path.isObjectPattern() || (path.isVariableDeclarator() && t.isObjectPattern(path.node.id))) &&
    !path.scope.getProgramParent().hasGlobal('eval') &&
    !!fields(path)
  )
}

type Read = Field & { source: t.Identifier }

function readProp({ source, key, fallback }: Read, path: NodePath) {
  const read = t.memberExpression(t.cloneNode(source), t.cloneNode(key))
  if (fallback) {
    // An undefined-only default must preserve null and read the getter exactly once.
    const value = t.identifier('value')
    return t.callExpression(
      t.arrowFunctionExpression(
        [t.assignmentPattern(value, t.cloneNode(fallback))],
        t.cloneNode(value),
      ),
      [read],
    )
  }
  return unboundRead(path, read)
}

export function transformDestructuredProps(
  program: NodePath<t.Program>,
  specialized?: WeakSet<t.Function>,
) {
  const tags = new WeakMap<t.JSXIdentifier, t.Expression>()
  const reads = new Map<t.Identifier, Read>()
  const patterns: [NodePath<t.ObjectPattern>, t.Identifier][] = []
  program.traverse({
    ObjectPattern(path) {
      const fn = path.getFunctionParent()
      if (!fn || specialized?.has(fn.node)) return
      const props = fields(path.parentPath.isVariableDeclarator() ? path.parentPath : path)
      if (!props) return
      // Keep local declarations in place, so they retain their lexical lifetime
      // even when an inner function shadows the original props parameter.
      const source = fn.scope.generateUidIdentifier('props')
      for (const field of props) reads.set(field.local, { ...field, source })
      patterns.push([path, source])
    },
  })
  if (!reads.size) return

  // Visit the current tree, including references cloned by earlier inlining.
  // Keep original bindings intact until every reference has been resolved.
  program.traverse({
    JSXOpeningElement(path) {
      if (t.isJSXNamespacedName(path.node.name)) return
      const root = tagRoot(path.node.name)
      const binding = path.scope.getBinding(root.name)
      const field = binding && reads.get(binding.identifier)
      if (field) tags.set(root, readProp(field, path))
    },
    ReferencedIdentifier(path) {
      if (!path.isIdentifier() || path.parentPath.isTSType()) return
      const binding = path.scope.getBinding(path.node.name)
      const field = binding && reads.get(binding.identifier)
      if (!field) return
      const parent = path.parentPath
      if (parent.isJSXExpressionContainer() && parent.parentPath.isJSXAttribute()) {
        const attr = parent.parentPath.node.name
        if (t.isJSXNamespacedName(attr) && attr.namespace.name === 'bind')
          throw compilerError(path, 'BINGO_PROP_BINDING')
      }
      if (parent.isObjectProperty() && parent.node.shorthand) parent.node.shorthand = false
      path.replaceWith(readProp(field, path))
      path.skip()
    },
  })
  for (const [pattern, source] of patterns) {
    source.typeAnnotation = pattern.node.typeAnnotation
    pattern.replaceWith(source)
  }
  return tags
}
