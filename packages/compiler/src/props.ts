import type { NodePath } from '@babel/core'
import * as t from '@babel/types'

// A private component whose first operation snapshots its only prop does not
// need a wrapper object. Every call site must be known and pass an inert value.
// Keep the component boundary so setup still runs outside the caller's effect.
export function projectProps(program: NodePath<t.Program>) {
  const calls = new WeakMap<t.JSXElement, t.Expression>()
  program.traverse({
    FunctionDeclaration(path) {
      const { id, params, body, async, generator } = path.node
      if (!id || async || generator || !/^[A-Z]/.test(id.name) || params.length !== 1) return
      if (!path.parentPath.isProgram() && !path.parentPath.isBlockStatement()) return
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
      const view = path.parentPath.scope.getBinding(id.name)
      if (
        !argument?.constant ||
        argument.referencePaths.length !== 1 ||
        !view?.constant ||
        view.path.node !== path.node ||
        !view.referenced
      )
        return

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
      // Implicit arguments can still observe the original wrapper.
      let escaped = false
      t.traverseFast(body, (node) => {
        if (t.isIdentifier(node) && node.name === 'arguments') escaped = true
      })
      if (escaped) return
      decl.declarations[0].init = init.object
      for (const [call, value] of sites) calls.set(call, value)
    },
  })
  return calls
}
