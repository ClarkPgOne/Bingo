import { template, type NodePath } from '@babel/core'
import * as t from '@babel/types'

// Read the method once and keep the receiver. A custom map may retain or compare
// callbacks, so it must still receive a fresh arrow on every invocation.
const mapHelper = template.statement(`
  function %%name%%(items, render) {
    const map = items.map
    return map === Array.prototype.map
      ? map.call(items, render)
      : Reflect.apply(map, items, [child => render(child)])
  }
`)

function childExpression(result: t.Statement) {
  if (!t.isReturnStatement(result) || !t.isJSXElement(result.argument)) return
  const { openingElement: tag, children } = result.argument
  if (
    !t.isJSXIdentifier(tag.name) ||
    !/^(div|span|section|article|strong|b|ul|ol|li|p)$/.test(tag.name.name) ||
    tag.attributes.length
  )
    return
  const slots = children.filter((child) => !t.isJSXText(child) || child.value.trim())
  if (slots.length === 1 && t.isJSXExpressionContainer(slots[0])) return slots[0].expression
}

function memberOf(expr: t.Node | undefined, local: t.Identifier): expr is t.MemberExpression {
  return (
    t.isMemberExpression(expr) &&
    !expr.computed &&
    t.isIdentifier(expr.object, { name: local.name }) &&
    t.isIdentifier(expr.property)
  )
}

// Match only a projected snapshot, a leaf guard and an exact self-map. Leave both
// reads of the branch property in place: its getter may be reactive or have effects.
function recursiveRenderer(
  path: NodePath<t.FunctionDeclaration>,
  calls: WeakMap<t.JSXElement, t.Expression>,
) {
  const { body } = path.node.body
  const [decl, guard, branch] = body
  if (
    body.length !== 3 ||
    !t.isVariableDeclaration(decl) ||
    decl.declarations.length !== 1 ||
    !t.isIfStatement(guard) ||
    guard.alternate
  )
    return
  const local = decl.declarations[0].id
  const test = t.isUnaryExpression(guard.test, { operator: '!' }) ? guard.test.argument : guard.test
  if (
    !t.isIdentifier(local) ||
    !memberOf(test, local) ||
    !memberOf(childExpression(guard.consequent), local)
  )
    return
  const map = childExpression(branch)
  if (
    !t.isCallExpression(map) ||
    map.arguments.length !== 1 ||
    !t.isMemberExpression(map.callee) ||
    map.callee.computed ||
    !t.isIdentifier(map.callee.property, { name: 'map' }) ||
    !memberOf(map.callee.object, local)
  )
    return
  const items = map.callee.object
  const fn = map.arguments[0]
  if (
    !t.isArrowFunctionExpression(fn) ||
    fn.async ||
    fn.params.length !== 1 ||
    !t.isJSXElement(fn.body) ||
    !t.isJSXIdentifier(fn.body.openingElement.name, { name: path.node.id!.name })
  )
    return
  const child = fn.params[0]
  if (!t.isIdentifier(child) || !t.isIdentifier(calls.get(fn.body), { name: child.name })) return

  // Lower JSX first so the original const still qualifies for direct signal reads.
  return (helper: t.Identifier) => {
    if (!t.isCallExpression(fn.body)) return
    const render = path.scope.generateUidIdentifier('renderChild')
    path.insertAfter(
      t.functionDeclaration(
        t.cloneNode(render),
        [t.identifier(child.name)],
        t.blockStatement([t.returnStatement(fn.body)]),
      ),
    )
    map.callee = t.cloneNode(helper)
    map.arguments = [items, render]
    path.node.params = [t.identifier(local.name)]
    body.shift()
  }
}

function usesArguments(body: t.BlockStatement) {
  let escaped = false
  t.traverseFast(body, (node) => {
    if (t.isIdentifier(node, { name: 'arguments' })) escaped = true
  })
  return escaped
}

// A private component whose first operation snapshots its only prop does not
// need a wrapper object. Every call site must be known and pass an inert value.
// Keep the component boundary so setup still runs outside the caller's effect.
export function projectProps(program: NodePath<t.Program>) {
  const calls = new WeakMap<t.JSXElement, t.Expression>()
  const renderers: ((helper: t.Identifier) => void)[] = []
  program.traverse({
    FunctionDeclaration(path) {
      const { id, params, body, async, generator } = path.node
      if (!id || async || generator || !/^[A-Z]/.test(id.name) || params.length > 1) return
      if (!path.parentPath.isProgram() && !path.parentPath.isBlockStatement()) return
      const view = path.parentPath.scope.getBinding(id.name)
      if (!view?.constant || view.path.node !== path.node || !view.referenced) return
      // A parameterless local view cannot observe the empty wrapper unless it
      // uses arguments. Preserve setup isolation and all calls with JSX children.
      if (params.length === 0) {
        if (usesArguments(body)) return
        for (const ref of view.referencePaths) {
          const tag = ref.parentPath
          if (
            tag?.isJSXOpeningElement() &&
            ref.key === 'name' &&
            tag.node.selfClosing &&
            !tag.node.attributes.length &&
            tag.parentPath.isJSXElement()
          )
            calls.set(tag.parentPath.node, t.unaryExpression('void', t.numericLiteral(0)))
        }
        return
      }
      const param = params[0]
      const decl = body.body[0]
      if (!t.isIdentifier(param) || !t.isVariableDeclaration(decl, { kind: 'const' })) return
      const init = decl.declarations[0]?.init
      if (
        !t.isMemberExpression(init) ||
        init.computed ||
        !t.isIdentifier(init.object, { name: param.name }) ||
        !t.isIdentifier(init.property)
      )
        return
      const argument = path.scope.getBinding(param.name)
      if (!argument?.constant || argument.referencePaths.length !== 1) return

      const sites: [t.JSXElement, t.Expression][] = []
      for (const ref of view.referencePaths) {
        const tag = ref.parentPath
        if (
          !tag?.isJSXOpeningElement() ||
          ref.key !== 'name' ||
          !tag.node.selfClosing ||
          !tag.parentPath.isJSXElement() ||
          tag.node.attributes.length !== 1
        )
          return
        const attr = tag.node.attributes[0]
        if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name, { name: init.property.name }))
          return
        const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value
        if (
          !t.isIdentifier(value) &&
          !t.isStringLiteral(value) &&
          !t.isNumericLiteral(value) &&
          !t.isBooleanLiteral(value) &&
          !t.isNullLiteral(value)
        )
          return
        if (t.isIdentifier(value)) {
          const binding = ref.scope.getBinding(value.name)
          if (!binding?.constant || (binding.kind !== 'param' && binding.kind !== 'const')) return
        }
        sites.push([tag.parentPath.node, value])
      }
      if (usesArguments(body)) return
      decl.declarations[0].init = init.object
      for (const [call, value] of sites) calls.set(call, value)
      if (program.scope.getBinding('Array') || program.scope.getBinding('Reflect')) return
      const render = recursiveRenderer(path, calls)
      if (render) renderers.push(render)
    },
  })
  return {
    calls,
    finish() {
      if (!renderers.length) return
      const helper = program.scope.generateUidIdentifier('mapChildren')
      for (const render of renderers) render(helper)
      program.unshiftContainer('body', mapHelper({ name: helper }))
    },
  }
}
