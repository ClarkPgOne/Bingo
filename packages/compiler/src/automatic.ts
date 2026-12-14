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

// Direct overrides can turn a normally pure array operation into a setup
// side effect. Do not move those calls into a lazy calculation.
function methodWrite(ref: NodePath, method: string) {
  const member = ref.parentPath
  if (ref.key !== 'object' || !member?.isMemberExpression()) return false
  const { property, computed } = member.node
  if (
    computed
      ? !t.isStringLiteral(property, { value: method })
      : !t.isIdentifier(property, { name: method })
  )
    return false
  const use = member.parentPath
  return (
    (use.isAssignmentExpression() && member.key === 'left') ||
    use.isUpdateExpression() ||
    use.isUnaryExpression({ operator: 'delete' })
  )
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
    return arrayRead(node, params, false)
  }

  // Follow only calls whose receiver is a known local array. Intermediate
  // map/filter results are arrays too, whereas find/reduce may return anything.
  function arrayRead(node: t.Node, params: ReadonlySet<string>, needsArray: boolean): boolean {
    if (
      !t.isCallExpression(node) ||
      !t.isMemberExpression(node.callee) ||
      node.callee.computed ||
      !t.isIdentifier(node.callee.property)
    )
      return false
    const method = node.callee.property.name
    const reduce = method === 'reduce'
    if (method !== 'map' && method !== 'filter') {
      if (needsArray || (!reduce && !/^(some|every|find|findIndex)$/.test(method))) return false
    }
    if (node.arguments.length !== (reduce ? 2 : 1)) return false
    const [fn, initial] = node.arguments
    if (!t.isArrowFunctionExpression(fn) || fn.async || t.isBlockStatement(fn.body)) return false
    const receiver = unwrap(node.callee.object)
    if (t.isIdentifier(receiver) && !params.has(receiver.name)) {
      const binding = path.scope.getBinding(receiver.name)
      if (
        !binding ||
        !t.isArrayExpression(sources.get(binding.identifier)) ||
        binding.referencePaths.some((ref) => methodWrite(ref, method))
      )
        return false
      reactive = true
    } else if (!arrayRead(receiver, params, true)) return false
    const shadowed = new Set(params)
    for (const p of fn.params) {
      if (!t.isIdentifier(p)) return false
      shadowed.add(p.name)
    }
    return (!reduce || read(initial, params)) && read(fn.body, shadowed)
  }
  return read(expression, new Set()) && reactive
}
