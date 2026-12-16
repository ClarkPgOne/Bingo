import type { NodePath } from '@babel/core'
import * as t from '@babel/types'
import { isComponentFunction } from './component.js'
import { isDestructuredProp } from './destructure.js'
import { compilerError } from './diagnostics.js'

// Close over props once, including in handlers whose local names shadow the parameter.
// No current instance stack is needed, even for events fired after an asynchronous wait.
export function transformCommunication(program: NodePath<t.Program>, server: boolean) {
  const macros = new Map<t.Identifier, 'emit' | 'expose'>()
  for (const decl of program.node.body) {
    if (!t.isImportDeclaration(decl) || decl.source.value !== 'bingox/components') continue
    for (const spec of decl.specifiers) {
      if (!t.isImportSpecifier(spec) || !t.isIdentifier(spec.imported)) continue
      const name = spec.imported.name
      if (name === 'emit' || name === 'expose') macros.set(spec.local, name)
    }
  }
  if (!macros.size) return

  const inputs = new Map<t.Function, t.Identifier>()
  const exposed = new Set<t.Function>()
  program.traverse({
    CallExpression(path) {
      const callee = path.node.callee
      if (!t.isIdentifier(callee)) return
      const binding = path.scope.getBinding(callee.name)
      const name = binding && macros.get(binding.identifier)
      if (!name) return
      const fn = path.findParent(isComponentFunction)
      if (
        !fn?.isFunction() ||
        fn.node.params.length > 1 ||
        !path.find((p) => p.parentPath === fn && p.key === 'body')
      )
        throw compilerError(path, 'BINGO_COMMUNICATION')
      if (name === 'expose') {
        if (
          !path.parentPath.isExpressionStatement() ||
          path.parentPath.parentPath.node !== fn.node.body ||
          path.node.arguments.length !== 1 ||
          exposed.has(fn.node)
        )
          throw compilerError(path, 'BINGO_EXPOSE')
        exposed.add(fn.node)
      } else if (!path.node.arguments.length) throw compilerError(path, 'BINGO_COMMUNICATION')

      // Moving an effectful parameter initializer into the body could change its
      // lexical environment. Keep that work in the caller's own setup instead.
      const first = fn.get('params')[0]
      if (
        first &&
        !first.isIdentifier() &&
        !isDestructuredProp(first) &&
        !(first.isAssignmentPattern() && t.isIdentifier(first.node.left))
      )
        throw compilerError(path, 'BINGO_COMMUNICATION')
      if (server) {
        path.replaceWith(t.unaryExpression('void', t.numericLiteral(0)))
        return
      }
      let input = inputs.get(fn.node)
      if (!input) {
        const param = fn.node.params[0]
        input = fn.scope.generateUidIdentifier('instanceProps')
        inputs.set(fn.node, input)
        if (!param) fn.node.params.push(t.cloneNode(input))
      }
      path.node.arguments.unshift(t.cloneNode(input))
    },
  })
  for (const [fn, id] of inputs) {
    const param = fn.params[0]
    const original = t.isAssignmentPattern(param) ? param.left : param
    if (t.isIdentifier(original) && original.name === id.name) continue
    if (!t.isBlockStatement(fn.body)) fn.body = t.blockStatement([t.returnStatement(fn.body)])
    if (t.isObjectPattern(original)) {
      fn.params[0] = t.cloneNode(id)
      const unpack = t.variableDeclarator(original, id)
      // Automatic mode uses source order to exclude forward references.
      unpack.end = original.end
      fn.body.body.unshift(t.variableDeclaration('const', [unpack]))
    } else if (t.isIdentifier(original)) {
      fn.body.body.unshift(
        t.variableDeclaration('const', [t.variableDeclarator(id, t.identifier(original.name))]),
      )
    }
  }
  if (inputs.size || server) program.scope.crawl()
}
