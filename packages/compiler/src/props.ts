import type { NodePath } from '@babel/core'
import * as t from '@babel/types'
import { isDestructuredProp } from './destructure.js'

// Only attributes that can be applied once to an inert HTML template are safe.
export function staticAttribute(a: t.JSXAttribute | t.JSXSpreadAttribute) {
  return (
    t.isJSXAttribute(a) &&
    t.isJSXIdentifier(a.name) &&
    !/^(ref$|on|value$|selected$|checked$|is$|__proto__$)/i.test(a.name.name) &&
    (!a.value || t.isStringLiteral(a.value))
  )
}

function childExpression(result: t.Statement, patterns: boolean) {
  if (!t.isReturnStatement(result) || !t.isJSXElement(result.argument)) return
  const { openingElement: tag, children } = result.argument
  if (
    !t.isJSXIdentifier(tag.name) ||
    !/^(div|span|section|article|strong|b|ul|ol|li|p)$/.test(tag.name.name) ||
    (tag.attributes.length && (!patterns || !tag.attributes.every(staticAttribute)))
  )
    return
  const slots = children.filter((child) => !t.isJSXText(child) || child.value.trim())
  if (slots.length === 1 && t.isJSXExpressionContainer(slots[0])) return slots[0].expression
}

function returned(statement: t.Statement | undefined) {
  if (t.isBlockStatement(statement) && statement.body.length === 1) statement = statement.body[0]
  return t.isReturnStatement(statement) ? statement : undefined
}

// A direct binding has no user code or additional reads during destructuring.
function oneProperty(pattern: t.ObjectPattern) {
  const [field] = pattern.properties
  if (
    pattern.properties.length === 1 &&
    t.isObjectProperty(field) &&
    !field.computed &&
    t.isIdentifier(field.key) &&
    field.key.name !== '__proto__' &&
    t.isIdentifier(field.value)
  )
    return { key: field.key.name, value: field.value }
}

type Site = [t.JSXElement, t.Expression]
type View = t.FunctionDeclaration | t.ArrowFunctionExpression

// Raw JavaScript recursion must keep the original callback. In particular,
// map(View) receives the same function on every call and setup still runs
// in its caller's tracking context. JSX recursion keeps component isolation.
type SelfSites = Site[] | Set<t.Node>

function selfMap(fn: t.Node, sites: SelfSites, patterns: boolean) {
  if (sites instanceof Set && sites.has(fn)) return true
  if (
    !t.isArrowFunctionExpression(fn) &&
    !(patterns && t.isFunctionExpression(fn) && !fn.generator && !fn.id)
  )
    return false
  const child = fn.params[0]
  if (fn.async || fn.params.length !== 1 || !t.isIdentifier(child)) return false
  const body = t.isBlockStatement(fn.body) && patterns ? returned(fn.body)?.argument : fn.body
  if (sites instanceof Set)
    return (
      t.isCallExpression(body) &&
      sites.has(body.callee) &&
      body.arguments.length === 1 &&
      t.isIdentifier(body.arguments[0], { name: child.name })
    )
  const site = sites.find(([element]) => element === body)
  return t.isIdentifier(site?.[1], { name: child.name })
}

// Preserve the exact number and tracking context of branch reads. A list
// captured in setup must never be read a second time in the map observer.
function recursiveRenderer(
  host: NodePath,
  view: View,
  sites: SelfSites,
  direct: WeakSet<t.JSXElement | t.JSXFragment>,
  patterns: boolean,
  projectedKey?: string,
) {
  const body = t.isBlockStatement(view.body) ? view.body.body : [t.returnStatement(view.body)]
  const param = view.params[0]
  const destructured = t.isObjectPattern(param)
  const decl = body[0]
  const target =
    projectedKey !== undefined || destructured || sites instanceof Set
      ? param
      : t.isVariableDeclaration(decl) && decl.declarations.length === 1 && decl.declarations[0].id
  if (!target) return
  const local = t.isObjectPattern(target) ? oneProperty(target)?.value : target
  if (!local || !t.isIdentifier(local)) return
  const nameOfInput = local.name
  const snapshot = !destructured && projectedKey === undefined && Array.isArray(sites)
  let offset = snapshot ? 1 : 0
  const selection = body[offset]
  let list: string | undefined
  if (patterns && Array.isArray(sites) && t.isVariableDeclaration(selection, { kind: 'const' })) {
    const [field] = selection.declarations
    if (selection.declarations.length !== 1) return
    if (t.isObjectPattern(field.id)) {
      // Keep destructuring in setup. Only the captured local crosses the
      // observer boundary, so a getter is still read once on its receiver.
      const entry = oneProperty(field.id)
      if (!entry || (!t.isIdentifier(field.init, { name: nameOfInput }) && !rootRead(field.init)))
        return
      list = entry.value.name
    } else {
      if (!t.isIdentifier(field.id) || !rootRead(field.init)) return
      list = field.id.name
    }
    offset++
  }
  const statements = body.slice(offset)
  // Accept both leaf-first and branch-first tests. Keep the original condition
  // and its evaluation order, including accessors on the branch key.
  const first = statements[0]
  let condition: t.Expression
  let yes: t.ReturnStatement | undefined
  let no: t.ReturnStatement | undefined
  if (
    patterns &&
    statements.length === 1 &&
    t.isReturnStatement(first) &&
    t.isConditionalExpression(first.argument)
  ) {
    condition = first.argument.test
    yes = t.returnStatement(first.argument.consequent)
    no = t.returnStatement(first.argument.alternate)
  } else if (t.isIfStatement(first)) {
    if (first.alternate ? !patterns || statements.length !== 1 : statements.length !== 2) return
    condition = first.test
    yes = returned(first.consequent)
    no = returned(first.alternate ?? statements[1])
  } else return
  if (!yes || !no || !t.isJSXElement(yes.argument) || !t.isJSXElement(no.argument)) return
  let test = t.isUnaryExpression(condition, { operator: '!' }) ? condition.argument : condition
  // Inspect the model read without replacing its test. Optional access, strict
  // discriminants and empty-array handling keep their exact JS evaluation order.
  if (
    patterns &&
    t.isBinaryExpression(test) &&
    /^(===|!==|>|>=|<|<=)$/.test(test.operator) &&
    (t.isStringLiteral(test.right) ||
      t.isNumericLiteral(test.right) ||
      t.isBooleanLiteral(test.right) ||
      t.isNullLiteral(test.right)) &&
    t.isExpression(test.left)
  )
    test = test.left
  const branchFirst = patterns && t.isCallExpression(childExpression(yes, patterns))
  const branch = branchFirst ? yes : no
  const leafHost = branchFirst ? no : yes
  const leaf = childExpression(leafHost, patterns)
  const map = childExpression(branch, patterns)
  function memberOf(expr: t.MemberExpression) {
    let receiver = expr.object
    if (projectedKey !== undefined) {
      if (
        !t.isMemberExpression(receiver) ||
        receiver.computed ||
        !t.isIdentifier(receiver.property, { name: projectedKey })
      )
        return false
      receiver = receiver.object
    }
    return t.isIdentifier(receiver, { name: nameOfInput })
  }
  // Only the projected prop is inert. Keep every subsequent property read
  // in its original expression so nested getters and signals stay live.
  function rootRead(path: t.Node | null | undefined) {
    while (t.isMemberExpression(path) && !path.computed && t.isIdentifier(path.property)) {
      if (memberOf(path)) return path
      if (!patterns) break
      path = path.object
    }
  }
  if (!t.isMemberExpression(leaf)) return
  const leafRoot = rootRead(leaf)
  if (!leafRoot) return
  // Optional length tests keep their short-circuiting behavior.
  const tested =
    patterns &&
    t.isOptionalMemberExpression(test) &&
    !test.computed &&
    t.isIdentifier(test.property, { name: 'length' })
      ? test.object
      : test
  if (
    !t.isCallExpression(map) ||
    map.arguments.length !== 1 ||
    !t.isMemberExpression(map.callee) ||
    map.callee.computed ||
    !t.isIdentifier(map.callee.property, { name: 'map' })
  )
    return
  if (!selfMap(map.arguments[0], sites, patterns)) return
  if (list) {
    const base =
      t.isMemberExpression(tested) &&
      !tested.computed &&
      t.isIdentifier(tested.property, { name: 'length' })
        ? tested.object
        : tested
    if (
      projectedKey !== undefined ||
      !t.isIdentifier(base, { name: list }) ||
      !t.isIdentifier(map.callee.object, { name: list })
    )
      return
  } else {
    const guardRoot = rootRead(tested)
    const listRoot = rootRead(map.callee.object)
    if (!guardRoot || !listRoot) return
    // Rewrite only after validating all reads of the same inert, projected prop.
    if (projectedKey !== undefined) {
      for (const member of [guardRoot, leafRoot, listRoot])
        member.object = t.identifier(nameOfInput)
    }
  }
  // Both hosts have one verified child. Any literal attributes can stay
  // on a cloned shell while the runtime receives the model directly.
  if (patterns) {
    // A plain function can receive a proxy around a signal. Keep the leaf
    // access inside a reader so the proxy can intercept the value property.
    direct.add(branchFirst ? yes.argument : no.argument)
    if (Array.isArray(sites)) direct.add(branchFirst ? no.argument : yes.argument)
  }
  const guard = t.ifStatement(condition, yes)
  const normalized = [guard, no]
  if (t.isBlockStatement(view.body)) view.body.body.splice(offset, statements.length, ...normalized)
  else {
    view.body = t.blockStatement(normalized)
    if (t.isArrowFunctionExpression(view)) view.expression = false
  }
  return () => {
    if (!t.isCallExpression(branch.argument)) return
    if (Array.isArray(sites)) view.params = [t.identifier(local.name)]
    if (snapshot) body.shift()

    // A shared reader gets the model at runtime. The map call still receives
    // its original receiver and the callback expression from the source.
    const define = (hint: string, expression: t.Expression, input: string) => {
      const id = host.scope.generateUidIdentifier(hint)
      host.insertAfter(
        t.functionDeclaration(
          t.cloneNode(id),
          [t.identifier(input)],
          t.blockStatement([t.returnStatement(expression)]),
        ),
      )
      return id
    }
    const share = (
      call: t.CallExpression,
      expression: t.Expression,
      hint: string,
      input: string,
    ) => {
      const args = call.arguments
      const reader = args[2]
      if (
        !patterns ||
        args.length !== 3 ||
        (!t.isStringLiteral(args[0]) && !t.isCallExpression(args[0])) ||
        !t.isNullLiteral(args[1]) ||
        !t.isArrowFunctionExpression(reader) ||
        reader.body !== expression
      )
        return false
      args[1] = t.identifier(input)
      args[2] = t.nullLiteral()
      args.push(define(hint, expression, input))
      return true
    }
    // Ordinary leaf fields such as item.title use one shared getter. A direct
    // .value leaf already has its source in the second slot and needs no reader.
    if (t.isCallExpression(leafHost.argument))
      share(leafHost.argument, leaf, 'readLeaf', nameOfInput)
    const input = list ?? nameOfInput
    if (!share(branch.argument, map, 'renderBranch', input)) {
      const render = define('renderBranch', branch.argument, input)
      branch.argument = t.callExpression(render, [t.identifier(input)])
    }
  }
}

function usesArguments(body: t.Node) {
  let escaped = false
  t.traverseFast(body, (node) => {
    if (t.isIdentifier(node, { name: 'arguments' })) escaped = true
  })
  return escaped
}

// A private component whose first operation snapshots its only prop does not
// need a wrapper object. Every call site must be known and pass an inert value.
// Keep the component boundary so setup still runs outside the caller's effect.
export function projectProps(
  program: NodePath<t.Program>,
  patterns: boolean,
  reactiveProps: boolean,
) {
  const calls = new WeakMap<t.JSXElement, t.Expression>()
  const direct = new WeakSet<t.JSXElement | t.JSXFragment>()
  const renderers: (() => void)[] = []
  const specialized = new WeakSet<t.Function>()
  function project(path: NodePath, host: NodePath, fn: View, id: t.Identifier) {
    const { params, body, async, generator } = fn
    if (async || generator || !/^[A-Z]/.test(id.name) || params.length > 1) return
    if (!host.parentPath?.isProgram() && !host.parentPath?.isBlockStatement()) return
    const view = host.parentPath.scope.getBinding(id.name)
    if (!view?.constant || view.path.node !== path.node || !view.referenced) return
    // A parameterless local view cannot observe the empty wrapper unless it
    // uses arguments. Preserve setup isolation and all calls with JSX children.
    if (params.length === 0) {
      if (!t.isFunctionDeclaration(fn) || usesArguments(body)) return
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
    // The variable binding belongs to the enclosing block. Arrow parameters
    // belong to the initializer's function scope.
    const scope = path.isVariableDeclarator() ? path.get('init').scope : path.scope
    const decl = t.isBlockStatement(body) ? body.body[0] : undefined
    let prop: string
    let snapshot: t.VariableDeclarator | undefined
    let projectedKey: string | undefined
    if (t.isObjectPattern(param)) {
      const field = patterns && oneProperty(param)
      if (!field) return
      prop = field.key
    } else if (patterns && t.isIdentifier(param) && !t.isVariableDeclaration(decl)) {
      // Do not change the parameter until recursiveRenderer has proved that
      // the guard, leaf and list are the only reads of this single prop.
      const argument = scope.getBinding(param.name)
      if (!argument?.constant || argument.referencePaths.length !== 3) return
      // Recognize only calls that resolve to the current declaration. A
      // parameter or nested function may shadow its name inside the map.
      if (view.referencePaths.some((ref) => ref.isIdentifier())) {
        const refs = new Set(view.referencePaths.map((ref) => ref.node))
        const render = recursiveRenderer(host, fn, refs, direct, patterns)
        if (render) {
          renderers.push(render)
          return
        }
      }
      const field = argument.referencePaths[0].parentPath
      if (
        !field?.isMemberExpression() ||
        field.node.computed ||
        !t.isIdentifier(field.node.property)
      )
        return
      projectedKey = prop = field.node.property.name
    } else {
      if (!t.isIdentifier(param) || !t.isVariableDeclaration(decl, { kind: 'const' })) return
      const argument = scope.getBinding(param.name)
      if (!argument?.constant || argument.referencePaths.length !== 1) return
      snapshot = decl.declarations[0]
      const { init, id: local } = snapshot
      if (t.isObjectPattern(local)) {
        if (!patterns || !t.isIdentifier(init, { name: param.name })) return
        const field = oneProperty(local)
        if (!field) return
        prop = field.key
      } else {
        if (
          !t.isMemberExpression(init) ||
          init.computed ||
          !t.isIdentifier(init.object, { name: param.name }) ||
          !t.isIdentifier(init.property)
        )
          return
        prop = init.property.name
      }
    }
    const sites: Site[] = []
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
      if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name, { name: prop })) return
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
        // Live destructured props lower to reads after projection. They cannot
        // be passed as a stable argument even when the binding is constant.
        if (reactiveProps && binding && isDestructuredProp(binding.path)) return
        if (!binding?.constant || (binding.kind !== 'param' && binding.kind !== 'const')) return
      }
      sites.push([tag.parentPath.node, value])
    }
    if (usesArguments(body)) return

    const render = recursiveRenderer(host, fn, sites, direct, patterns, projectedKey)
    // Only the recursive renderer can remove a local destructuring statement.
    if (
      !render &&
      (!snapshot || t.isArrowFunctionExpression(fn) || !t.isMemberExpression(snapshot.init))
    )
      return
    if (snapshot && t.isIdentifier(param)) snapshot.init = t.identifier(param.name)
    for (const [call, value] of sites) calls.set(call, value)
    if (render) {
      specialized.add(fn)
      renderers.push(render)
    }
  }
  program.traverse({
    FunctionDeclaration(path) {
      if (path.node.id) project(path, path, path.node, path.node.id)
    },
    VariableDeclarator(path) {
      const { id, init } = path.node
      if (
        !patterns ||
        !t.isIdentifier(id) ||
        !t.isArrowFunctionExpression(init) ||
        (!t.isObjectPattern(init.params[0]) && !t.isIdentifier(init.params[0])) ||
        !path.parentPath.isVariableDeclaration({ kind: 'const' }) ||
        path.parentPath.node.declarations.length !== 1
      )
        return
      project(path, path.parentPath, init, id)
    },
  })
  return {
    calls,
    direct,
    specialized,
    finish() {
      for (const render of renderers) render()
    },
  }
}
