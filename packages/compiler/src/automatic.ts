import type { NodePath } from '@babel/core'
import * as t from '@babel/types'

function optedIn(block: t.BlockStatement | t.Program) {
  return block.directives.some((d) => d.value.value === 'use bingo')
}

// Directives belong to their module or enclosing function, including nested row callbacks.
export function automaticMode(program: NodePath<t.Program>, all: boolean) {
  if (all || optedIn(program.node)) return () => true
  return (path: NodePath) =>
    !!path.findParent(
      (p) => p.isFunction() && t.isBlockStatement(p.node.body) && optedIn(p.node.body),
    )
}

function unwrap(node: t.Node) {
  while (
    t.isTSAsExpression(node) ||
    t.isTSSatisfiesExpression(node) ||
    t.isTSNonNullExpression(node) ||
    t.isTSTypeAssertion(node) ||
    t.isParenthesizedExpression(node)
  )
    node = node.expression
  return node
}

export function collection(node: t.Node) {
  const value = unwrap(node)
  return t.isArrayExpression(value) || t.isObjectExpression(value) ? value : undefined
}

// Only lift read expressions with a known state dependency. No arbitrary calls,
// mutations, assignments, block callbacks or escapes. A bare alias stays a snapshot.
export function inferCalculation(
  path: NodePath<t.VariableDeclarator>,
  expression: t.Expression,
  sources: Map<t.Identifier, t.ArrayExpression | t.ObjectExpression | undefined>,
) {
  if (t.isIdentifier(unwrap(expression))) return false
  let reactive = false
  function read(input: t.Node, params: ReadonlySet<string>): boolean {
    const node = unwrap(input)
    if (t.isIdentifier(node)) {
      if (params.has(node.name)) return true
      const binding = path.scope.getBinding(node.name)
      if (!binding) return node.name === 'undefined'
      if (sources.has(binding.identifier)) {
        reactive = true
        return true
      }
      // Don't turn a read before a declaration into a lazy forward reference.
      return (
        binding.kind === 'const' &&
        binding.constant &&
        binding.path.isVariableDeclarator() &&
        (binding.path.node.end ?? Infinity) < (path.node.start ?? 0) &&
        t.isLiteral(binding.path.node.init) &&
        !t.isTemplateLiteral(binding.path.node.init)
      )
    }
    if (t.isTemplateLiteral(node)) return node.expressions.every((e) => read(e, params))
    if (t.isLiteral(node)) return true
    if (t.isUnaryExpression(node)) return node.operator !== 'delete' && read(node.argument, params)
    if (t.isBinaryExpression(node) || t.isLogicalExpression(node))
      return read(node.left, params) && read(node.right, params)
    if (t.isConditionalExpression(node))
      return (
        read(node.test, params) && read(node.consequent, params) && read(node.alternate, params)
      )
    if (t.isMemberExpression(node) || t.isOptionalMemberExpression(node))
      return (
        read(node.object, params) &&
        (node.computed ? read(node.property, params) : t.isIdentifier(node.property))
      )
    if (
      !t.isCallExpression(node) ||
      !t.isMemberExpression(node.callee) ||
      node.callee.computed ||
      !t.isIdentifier(node.callee.property, { name: 'reduce' }) ||
      node.arguments.length !== 2
    )
      return false
    const [fn, initial] = node.arguments
    if (!t.isArrowFunctionExpression(fn) || fn.async || t.isBlockStatement(fn.body)) return false
    // Require a known collection receiver, even if another part of the expression is reactive.
    const root = unwrap(node.callee.object)
    if (!t.isIdentifier(root) || params.has(root.name)) return false
    const binding = path.scope.getBinding(root.name)
    if (!binding || !t.isArrayExpression(sources.get(binding.identifier))) return false
    const shadowed = new Set(params)
    for (const p of fn.params) {
      if (!t.isIdentifier(p)) return false
      shadowed.add(p.name)
    }
    return read(node.callee.object, params) && read(initial, params) && read(fn.body, shadowed)
  }
  return read(expression, new Set()) && reactive
}
