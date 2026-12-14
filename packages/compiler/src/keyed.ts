import type { NodePath } from '@babel/core'
import * as t from '@babel/types'

// Opt-in keyed maps describe dense arrays. Leave known custom collections,
// arbitrary factory calls and array literals with holes on the ordinary JS path.
function arraySource(source: t.Node, path: NodePath) {
  if (t.isMemberExpression(source)) return true
  if (t.isCallExpression(source))
    return (
      t.isMemberExpression(source.callee) &&
      !source.callee.computed &&
      t.isIdentifier(source.callee.property) &&
      /^(filter|slice|concat|toSorted|toReversed|toSpliced)$/.test(source.callee.property.name)
    )
  if (t.isIdentifier(source)) {
    const binding = path.scope.getBinding(source.name)?.path
    if (!binding?.isVariableDeclarator()) return true
    const init = binding.node.init
    if (!t.isArrayExpression(init)) return !t.isObjectExpression(init) && !t.isNewExpression(init)
    source = init
  }
  return t.isArrayExpression(source) && !source.elements.includes(null)
}

function html(tag: t.JSXOpeningElement['name']) {
  return (
    t.isJSXIdentifier(tag) && /^[a-z][a-z0-9]*$/.test(tag.name) && !/^(svg|math)$/.test(tag.name)
  )
}

// Extract only item or item.field paths. Keys must not depend on a changing
// position, another binding or a call that would run separately from the row.
function keyPath(node: t.Node, name: string) {
  while (t.isMemberExpression(node) && !node.computed && t.isIdentifier(node.property))
    node = node.object
  return t.isIdentifier(node, { name })
}

/** Reuse the For compiler and runtime, including its projected text-row path. */
export function lowerKeyedMaps(program: NodePath<t.Program>, enabled: (path: NodePath) => boolean) {
  if (program.scope.hasGlobal('eval')) return
  let local: t.Identifier | undefined
  program.traverse({
    JSXExpressionContainer(path) {
      const parent = path.parentPath
      if (!parent.isJSXElement() || !html(parent.node.openingElement.name)) return
      const call = path.get('expression')
      if (!call.isCallExpression() || call.node.arguments.length !== 1) return
      const { callee } = call.node
      if (
        !t.isMemberExpression(callee) ||
        callee.computed ||
        !t.isIdentifier(callee.property, { name: 'map' }) ||
        !t.isExpression(callee.object) ||
        !arraySource(callee.object, path) ||
        !enabled(path) ||
        path.findParent(
          (p) =>
            p.isJSXElement() &&
            t.isJSXIdentifier(p.node.openingElement.name) &&
            /^(svg|math)$/.test(p.node.openingElement.name.name),
        )
      )
        return
      const fn = call.get('arguments')[0]
      if (!fn.isArrowFunctionExpression() || fn.node.async || fn.node.params.length > 2) return
      const { body, params } = fn.node
      const item = params[0]
      if (!t.isIdentifier(item) || !t.isJSXElement(body) || !html(body.openingElement.name)) return
      const attrs = body.openingElement.attributes
      if (attrs.some((attr) => t.isJSXSpreadAttribute(attr))) return
      const keys = attrs.filter(
        (a): a is t.JSXAttribute =>
          t.isJSXAttribute(a) && t.isJSXIdentifier(a.name, { name: 'key' }),
      )
      if (keys.length !== 1 || !t.isJSXExpressionContainer(keys[0].value)) return
      const key = keys[0].value.expression
      if (!t.isExpression(key) || !keyPath(key, item.name)) return

      // Validate the whole callback before touching it. A nested function may
      // shadow either parameter, so only rewrite references to these bindings.
      const reads: NodePath<t.Identifier>[] = []
      for (const param of params) {
        if (!t.isIdentifier(param)) return
        const binding = fn.scope.getBinding(param.name)
        if (!binding?.constant || binding.identifier !== param) return
        for (const ref of binding.referencePaths) {
          if (ref.findParent((p) => p.node === keys[0] || p.isTSType())) continue
          if (!ref.isIdentifier()) return
          reads.push(ref)
        }
      }
      for (const ref of reads) {
        if (ref.parentPath.isObjectProperty()) ref.parentPath.node.shorthand = false
        ref.replaceWith(t.callExpression(t.identifier(ref.node.name), []))
      }

      attrs.splice(attrs.indexOf(keys[0]), 1)
      local ??= program.scope.generateUidIdentifier('BingoFor')
      const tag = () => t.jsxIdentifier(local!.name)
      const by = t.arrowFunctionExpression([t.identifier(item.name)], t.cloneNode(key))
      const prop = (name: string, value: t.Expression) =>
        t.jsxAttribute(t.jsxIdentifier(name), t.jsxExpressionContainer(value))
      path.replaceWith(
        t.jsxElement(
          t.jsxOpeningElement(tag(), [prop('each', callee.object), prop('by', by)]),
          t.jsxClosingElement(tag()),
          [t.jsxExpressionContainer(fn.node)],
        ),
      )
    },
  })
  if (!local) return
  const [synthetic] = program.unshiftContainer(
    'body',
    t.importDeclaration(
      [t.importSpecifier(local, t.identifier('For'))],
      t.stringLiteral('@bingo/core'),
    ),
  )
  // planLists needs both the synthesized import and the updated parameter uses.
  program.scope.crawl()
  // All generated tags are planned as listBlock calls. Do not leave a second
  // runtime import behind when the user supplies a custom compiler runtime.
  return synthetic
}
