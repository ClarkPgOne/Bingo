import type { NodePath } from '@babel/core'
import * as t from '@babel/types'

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

// Match only a projected snapshot, a leaf guard and an exact self-map. Leave both
// reads of the branch property in place: its getter may be reactive or have effects.
function recursiveRenderer(
  host: NodePath,
  view: View,
  name: string,
  sites: Site[],
  direct: WeakSet<t.JSXElement | t.JSXFragment>,
  patterns: boolean,
  projectedKey?: string,
) {
  const body = t.isBlockStatement(view.body) ? view.body.body : [t.returnStatement(view.body)]
  const param = view.params[0]
  const destructured = t.isObjectPattern(param)
  const decl = body[0]
  const target =
    projectedKey !== undefined || destructured
      ? param
      : t.isVariableDeclaration(decl) && decl.declarations.length === 1 && decl.declarations[0].id
  if (!target) return
  const local = t.isObjectPattern(target) ? oneProperty(target)?.value : target
  if (!local || !t.isIdentifier(local)) return
  const nameOfInput = local.name
  const snapshot = !destructured && projectedKey === undefined
  const statements = snapshot ? body.slice(1) : body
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
  function memberOf(expr: t.Node | undefined): expr is t.MemberExpression {
    if (!t.isMemberExpression(expr) || expr.computed || !t.isIdentifier(expr.property)) return false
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
  if (!memberOf(leaf)) return
  // A direct props.node.length is itself a valid member, so peel the outer
  // length check only when the inner object is another verified model read.
  const tested =
    patterns &&
    (t.isMemberExpression(test) || t.isOptionalMemberExpression(test)) &&
    !test.computed &&
    t.isIdentifier(test.property, { name: 'length' }) &&
    memberOf(test.object)
      ? test.object
      : test
  if (!memberOf(tested)) return
  if (
    !t.isCallExpression(map) ||
    map.arguments.length !== 1 ||
    !t.isMemberExpression(map.callee) ||
    map.callee.computed ||
    !t.isIdentifier(map.callee.property, { name: 'map' }) ||
    !memberOf(map.callee.object)
  )
    return
  const fn = map.arguments[0]
  if (
    !t.isArrowFunctionExpression(fn) &&
    !(patterns && t.isFunctionExpression(fn) && !fn.generator && !fn.id)
  )
    return
  const childView = t.isBlockStatement(fn.body) && patterns ? returned(fn.body)?.argument : fn.body
  if (
    fn.async ||
    fn.params.length !== 1 ||
    !t.isJSXElement(childView) ||
    !t.isJSXIdentifier(childView.openingElement.name, { name })
  )
    return
  const child = fn.params[0]

  const site = sites.find(([element]) => element === childView)
  if (!t.isIdentifier(child) || !t.isIdentifier(site?.[1], { name: child.name })) return

  // Rewrite only after validating every read and the recursive call. All three
  // member accesses originally read the same inert, projected prop.
  if (projectedKey !== undefined) {
    for (const member of [tested, leaf, map.callee.object])
      member.object = t.identifier(nameOfInput)
  }
  // Both hosts have one verified child. Any literal attributes can stay
  // on a cloned shell while the runtime receives the model directly.
  if (patterns) {
    direct.add(yes.argument)
    direct.add(no.argument)
  }
  const guard = t.ifStatement(condition, yes)
  const normalized = [guard, no]
  if (t.isBlockStatement(view.body))
    view.body.body.splice(snapshot ? 1 : 0, statements.length, ...normalized)
  else {
    view.body = t.blockStatement(normalized)
    if (t.isArrowFunctionExpression(view)) view.expression = false
  }
  return () => {
    if (!t.isCallExpression(branch.argument)) return
    view.params = [t.identifier(local.name)]
    if (snapshot) body.shift()

    // A shared reader gets the model at runtime. The map call still receives
    // its original receiver and a fresh callback on each tracked execution.
    const define = (hint: string, expression: t.Expression) => {
      const id = host.scope.generateUidIdentifier(hint)
      host.insertAfter(
        t.functionDeclaration(
          t.cloneNode(id),
          [t.identifier(local.name)],
          t.blockStatement([t.returnStatement(expression)]),
        ),
      )
      return id
    }
    const share = (call: t.CallExpression, expression: t.Expression, hint: string) => {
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
      args[1] = t.identifier(local.name)
      args[2] = t.nullLiteral()
      args.push(define(hint, expression))
      return true
    }
    // Ordinary leaf fields such as item.title use one shared getter. A direct
    // .value leaf already has its source in the second slot and needs no reader.
    if (t.isCallExpression(leafHost.argument)) share(leafHost.argument, leaf, 'readLeaf')
    if (!share(branch.argument, map, 'renderBranch')) {
      const render = define('renderBranch', branch.argument)
      branch.argument = t.callExpression(render, [t.identifier(local.name)])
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
export function projectProps(program: NodePath<t.Program>, patterns: boolean) {
  const calls = new WeakMap<t.JSXElement, t.Expression>()
  const direct = new WeakSet<t.JSXElement | t.JSXFragment>()
  const renderers: (() => void)[] = []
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
        if (!binding?.constant || (binding.kind !== 'param' && binding.kind !== 'const')) return
      }
      sites.push([tag.parentPath.node, value])
    }
    if (usesArguments(body)) return

    const render = recursiveRenderer(host, fn, id.name, sites, direct, patterns, projectedKey)
    // Only the recursive renderer can remove a local destructuring statement.
    if (
      !render &&
      (!snapshot || t.isArrowFunctionExpression(fn) || !t.isMemberExpression(snapshot.init))
    )
      return
    if (snapshot && t.isIdentifier(param)) snapshot.init = t.identifier(param.name)
    for (const [call, value] of sites) calls.set(call, value)
    if (render) renderers.push(render)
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
    finish() {
      for (const render of renderers) render()
    },
  }
}
