import { template, type NodePath } from '@babel/core'
import * as t from '@babel/types'

// Only a standalone entry can accept its own replacement without leaving importers
// pointing at stale exports. Other modules continue to use Vite's normal propagation.
function declaration(node: t.Statement) {
  return (
    t.isImportDeclaration(node) ||
    t.isFunctionDeclaration(node) ||
    t.isTSTypeAliasDeclaration(node) ||
    t.isTSInterfaceDeclaration(node) ||
    (t.isVariableDeclaration(node, { kind: 'const' }) &&
      node.declarations.every(
        (d) =>
          t.isIdentifier(d.id) &&
          (t.isArrowFunctionExpression(d.init) || t.isFunctionExpression(d.init)),
      ))
  )
}

const boundary = template.statements(
  `
  const %%slots%% = []
  function %%restore%%(key, state) {
    const initial = state.value
    const saved = import.meta.hot?.data.bingo?.find(entry => entry.key === key)
    const compatible = saved && initial === saved.initial && typeof saved.value === typeof initial
    if (compatible) state.value = saved.value
    const slot = { key, initial, state, focus: compatible && saved.focus }
    %%slots%%.push(slot)
    // A conditional branch may be replaced many times between module edits.
    // Snapshot only fields that still have a live owner.
    %%cleanup%%(() => {
      const index = %%slots%%.indexOf(slot)
      if (index !== -1) %%slots%%.splice(index, 1)
    })
    return state
  }
  function %%control%%(key, node) {
    const slot = %%slots%%.find(entry => entry.key === key)
    if (slot) {
      slot.node = slot.node === undefined ? node : null
      %%cleanup%%(() => {
        if (slot.node === node) slot.node = undefined
      })
    }
    return node
  }
  const %%dispose%% = %%mount%%
  if (import.meta.hot) {
    delete import.meta.hot.data.bingo
    import.meta.hot.accept()
    for (const { node, focus } of %%slots%%) {
      if (!node || !focus || node.tagName !== focus.tag || node.type !== focus.type ||
          node.id !== focus.id || node.name !== focus.name || !node.isConnected) continue
      const doc = node.ownerDocument
      if (doc.activeElement !== doc.body && doc.activeElement !== node) continue
      node.focus({ preventScroll: true })
      if (focus.start != null && node.selectionStart != null && doc.activeElement === node)
        node.setSelectionRange(focus.start, focus.end, focus.direction)
    }
    import.meta.hot.dispose(data => {
      // Persist only primitive data. Never retain previous cells or DOM nodes.
      data.bingo = %%slots%%.map(({ key, initial, state, node }) => {
        const compatible = typeof state.value === typeof initial
        const saved = { key, initial, value: compatible ? state.value : initial }
        if (compatible && node && node.ownerDocument.activeElement === node)
          saved.focus = {
            tag: node.tagName, type: node.type, id: node.id, name: node.name,
            start: node.selectionStart, end: node.selectionEnd, direction: node.selectionDirection
          }
        return saved
      })
      %%slots%%.length = 0
      %%dispose%%()
    })
  }
`,
  { syntacticPlaceholders: true, sourceType: 'module' },
)

// Local keyed children also work for compile({ hot: true }) without the Vite bridge.
// A descendant captures its owner at setup. Restore the parent even if setup throws.
const localKeys = template.statements(
  `
  let %%current%% = { restore: %%restore%%, control: %%control%% }
  function %%keyed%%(key, render, parent = %%current%%) {
    const prior = %%current%%
    %%current%% = {
      restore: (field, signal) => parent.restore(key + field, signal),
      control: (field, node) => parent.control(key + field, node)
    }
    try { return render() }
    finally { %%current%% = prior }
  }
`,
  { syntacticPlaceholders: true },
)

type Helpers = {
  get(key: 'component' | 'element' | 'formElement' | 'fragment'): t.Identifier | undefined
}

// A literal key is available without evaluating a prop getter. Keep number and
// string identities distinct and leave the original props intact for the component.
function instanceKey(props: t.Node | undefined): string | null | undefined {
  if (t.isUnaryExpression(props, { operator: 'void' })) return null
  if (!t.isObjectExpression(props)) return
  let key: string | null = null
  for (const property of props.properties) {
    if (t.isSpreadElement(property) || property.computed) return
    if (!t.isStringLiteral(property.key, { value: 'key' })) continue
    if (key !== null || !t.isObjectProperty(property)) return
    const value = property.value
    if (!t.isStringLiteral(value) && !(t.isNumericLiteral(value) && Number.isFinite(value.value)))
      return
    key = JSON.stringify(value.value)
  }
  return key
}

// Only the two result arms of an expression are candidates. The compiler wraps
// a dynamic JSX child in a location-free thunk. Never enter user callbacks.
function conditionalChildren(
  node: t.Node | null | undefined,
  visit: (branch: t.Expression) => t.Expression,
) {
  const expr = t.isArrowFunctionExpression(node) && !node.loc ? node.body : node
  if (t.isConditionalExpression(expr)) {
    expr.consequent = visit(expr.consequent)
    expr.alternate = visit(expr.alternate)
  } else if (t.isLogicalExpression(expr, { operator: '&&' })) expr.right = visit(expr.right)
}

// Reject the whole group on missing, duplicate or unknown identities. A
// conditional instance must have a key and cannot share a binding with an
// unconditional instance, even if that other instance has its own key.
function planInstances(root: t.Node, helpers: Helpers, path: NodePath) {
  const groups = new Map<string, Map<t.CallExpression, string | null>>()
  const conditional = new Set<t.CallExpression>()
  function collect(node: t.Node | null, branch = false) {
    if (!branch)
      conditionalChildren(node, (child) => {
        collect(child, true)
        return child
      })
    if (!t.isCallExpression(node) || !t.isIdentifier(node.callee)) return
    const [view, props, children] = node.arguments
    const name = node.callee.name
    if (name === helpers.get('component')?.name && t.isIdentifier(view)) {
      const key = instanceKey(props)
      if (key === undefined || (branch && key === null)) return
      if (branch) conditional.add(node)
      let group = groups.get(view.name)
      if (!group) groups.set(view.name, (group = new Map()))
      group.set(node, key)
      return
    }
    if (branch) return
    const list =
      name === helpers.get('element')?.name
        ? children
        : name === helpers.get('fragment')?.name
          ? view
          : undefined
    if (t.isArrayExpression(list)) for (const item of list.elements) collect(item)
    else if (t.isArrowFunctionExpression(list)) collect(list)
  }
  collect(root)
  const plan = new Map<t.CallExpression, string | null>()
  for (const [name, group] of groups) {
    const binding = path.scope.getBinding(name)
    if (
      !binding ||
      // Babel retains the opening tag reference and can also register the
      // generated component argument when creating a reactive child thunk.
      binding.referencePaths.filter(
        (ref) =>
          !ref.parentPath?.isJSXClosingElement() &&
          !(
            ref.parentPath?.isCallExpression() &&
            group.has(ref.parentPath.node) &&
            ref.node === ref.parentPath.node.arguments[0]
          ),
      ).length !== group.size
    )
      continue
    const branchCount = [...group.keys()].filter((call) => conditional.has(call)).length
    if (branchCount && branchCount !== group.size) continue
    const keys = new Set(group.values())
    if (keys.size !== group.size || (keys.has(null) && group.size > 1)) continue
    for (const [call, key] of group) plan.set(call, key)
  }
  return plan
}

function functionPath(binding: NodePath) {
  return binding.isVariableDeclarator() ? binding.get('init') : binding
}

function findEntry(program: NodePath<t.Program>, runtime: string) {
  const { body } = program.node
  const last = body.at(-1)
  if (!t.isExpressionStatement(last) || !t.isCallExpression(last.expression)) return
  const call = last.expression
  if (
    !t.isIdentifier(call.callee) ||
    call.arguments.length !== 2 ||
    !body.slice(0, -1).every(declaration)
  )
    return
  const imported = program.scope.getBinding(call.callee.name)?.path
  if (
    !imported?.isImportSpecifier() ||
    !t.isIdentifier(imported.node.imported, { name: 'mount' }) ||
    !imported.parentPath.isImportDeclaration() ||
    imported.parentPath.node.source.value !== runtime
  )
    return
  const [id, host] = call.arguments
  if (!t.isIdentifier(id) || !t.isStringLiteral(host) || !/^[A-Z]/.test(id.name)) return
  const binding = program.scope.getBinding(id.name)
  if (
    !binding ||
    (!binding.constant && binding.kind !== 'module') ||
    binding.constantViolations.length ||
    binding.referencePaths.length !== 1 ||
    binding.referencePaths[0].node !== id
  )
    return
  return { binding, call, name: id.name, host: host.value }
}

// Preserve the export's public identity, even when the importer changes its local alias.
// Reject repeated imports of the same export, including aliases declared in separate statements.
function importKeys(program: t.Program) {
  const keys = new Map<t.Node, string>()
  const used = new Map<string, t.Node>()
  for (const statement of program.body) {
    if (!t.isImportDeclaration(statement) || statement.importKind === 'type') continue
    const source = statement.source.value
    if (!/^\.\.?\//.test(source) || /[?#]/.test(source)) continue
    for (const spec of statement.specifiers) {
      if (
        t.isImportNamespaceSpecifier(spec) ||
        (t.isImportSpecifier(spec) && spec.importKind === 'type')
      )
        continue
      const name = t.isImportDefaultSpecifier(spec)
        ? 'default'
        : t.isIdentifier(spec.imported)
          ? spec.imported.name
          : spec.imported.value
      const key = JSON.stringify([source, name])
      const first = used.get(key)
      if (first) keys.delete(first)
      else {
        used.set(key, spec)
        keys.set(spec, key)
      }
    }
  }
  return keys
}

const claim = template.statement(
  'const %%context%% = %%bridge%%.claim(%%view%%, import.meta.url)',
  { syntacticPlaceholders: true, sourceType: 'module' },
)

export function hotEntry(
  program: NodePath<t.Program>,
  runtime: string,
  signals: Map<t.Identifier, 'signal' | 'computed'>,
  helpers: Helpers,
  shared?: string,
) {
  const { body } = program.node
  const entry = findEntry(program, runtime)
  if (!entry && !shared) return
  const imports = shared ? importKeys(program.node) : new Map<t.Node, string>()
  const uid = (name: string) => program.scope.generateUidIdentifier(name)
  const restore = uid('bg_restore')
  const control = uid('bg_control')
  const cleanup = uid('bg_cleanup')
  const fields = new Map<t.Identifier, { key: string; bind: t.Expression }>()
  const seen = new Set<t.Node>()
  const bridge = uid('bg_hot')
  let linked = false
  const current = uid('bg_current')
  const keyed = uid('bg_keyed')
  let localInstances = false

  function enter(
    context: t.Identifier | undefined,
    names: string[],
    view: t.Identifier,
    expr: t.CallExpression,
  ) {
    linked = true
    const parent = context
      ? t.cloneNode(context)
      : t.objectExpression([
          t.objectProperty(t.identifier('restore'), t.cloneNode(restore)),
          t.objectProperty(t.identifier('control'), t.cloneNode(control)),
        ])
    return t.callExpression(t.memberExpression(t.cloneNode(bridge), t.identifier('enter')), [
      parent,
      t.stringLiteral(JSON.stringify(names)),
      t.cloneNode(view),
      t.arrowFunctionExpression([], expr),
    ])
  }

  function instrument(path: ReturnType<typeof functionPath>, names: string[], scoped = false) {
    if (!(
      path.isFunctionDeclaration() ||
      path.isArrowFunctionExpression() ||
      path.isFunctionExpression()
    ))
      return
    const view = path.node
    if (view.async || view.generator || seen.has(view)) return
    if (
      t.isFunctionExpression(view) &&
      view.id &&
      path.scope.getOwnBinding(view.id.name)?.referenced
    )
      return
    const context = entry && !scoped ? undefined : uid('bg_context')
    const local = names.at(-1)!
    // Refer to the exact exported/local function, never a parameter shadowing that name.
    if (
      !entry &&
      path.scope.getOwnBinding(local) &&
      !(t.isFunctionExpression(view) && view.id?.name === local)
    )
      return
    seen.add(view)
    const handler = (key: 'restore' | 'control') =>
      context
        ? t.memberExpression(t.cloneNode(context), t.identifier(key))
        : t.cloneNode(key === 'restore' ? restore : control)
    const block = t.isBlockStatement(view.body) ? view.body.body : []
    for (const statement of block) {
      if (!t.isVariableDeclaration(statement, { kind: 'let' })) continue
      for (const local of statement.declarations) {
        if (
          !t.isIdentifier(local.id) ||
          signals.get(local.id) !== 'signal' ||
          !t.isCallExpression(local.init)
        )
          continue
        const literal = local.init.arguments[0]
        if (
          !t.isNumericLiteral(literal) &&
          !t.isBooleanLiteral(literal) &&
          !t.isStringLiteral(literal)
        )
          continue
        const key = JSON.stringify([...names, local.id.name])
        fields.set(local.id, { key, bind: handler('control') })
        local.init = t.callExpression(handler('restore'), [t.stringLiteral(key), local.init])
      }
    }

    const last = block.at(-1)
    const output = !t.isBlockStatement(view.body)
      ? view.body
      : t.isReturnStatement(last) &&
          block
            .slice(0, -1)
            .every(
              (s) =>
                t.isVariableDeclaration(s) ||
                t.isFunctionDeclaration(s) ||
                t.isExpressionStatement(s) ||
                t.isTSTypeAliasDeclaration(s) ||
                t.isTSInterfaceDeclaration(s),
            )
        ? last.argument
        : undefined
    const plan = output && planInstances(output, helpers, path)
    function visit(expr: t.Node | null | undefined, branch = false): t.CallExpression | undefined {
      if (!branch) conditionalChildren(expr, (child) => visit(child, true) ?? child)
      if (!t.isCallExpression(expr) || !t.isIdentifier(expr.callee)) return
      const helper = expr.callee.name
      const [first, props, children] = expr.arguments
      if (helper === helpers.get('component')?.name) {
        if (!t.isIdentifier(first) || !/^[A-Z]/.test(first.name)) return
        const key = plan?.get(expr)
        if (key === undefined) return
        const child = path.scope.getBinding(first.name)
        if (
          !child ||
          child.constantViolations.length ||
          (!child.constant && child.kind !== 'module')
        )
          return
        const imported = imports.get(child.path.node)
        const identity = [...names, imported ?? first.name]
        if (key !== null) identity.push(key)
        if (imported) return enter(context, identity, first, expr)
        const next = functionPath(child.path)
        if (!next.isFunction()) return
        instrument(next, entry ? [...names, first.name] : [first.name], scoped || key !== null)
        if (!seen.has(next.node)) return
        if (!entry) return enter(context, identity, first, expr)
        if (key === null) return
        localInstances = true
        return t.callExpression(t.cloneNode(keyed), [
          t.stringLiteral(JSON.stringify(identity)),
          t.arrowFunctionExpression([], expr),
          // A delayed branch must use its captured parent, even after setup returns.
          ...(context ? [t.cloneNode(context)] : []),
        ])
      }
      if (branch) return
      const element =
        helper === helpers.get('element')?.name || helper === helpers.get('formElement')?.name
      const list = element ? children : helper === helpers.get('fragment')?.name ? first : undefined
      if (t.isArrowFunctionExpression(list)) visit(list)
      if (!t.isArrayExpression(list)) return
      for (const [i, child] of list.elements.entries()) {
        const wrapped = visit(child)
        if (wrapped) list.elements[i] = wrapped
      }

      // Bind control identity to the same primitive slot as its value. Never guess
      // from a DOM index or transfer focus between two inputs using the same state.
      if (
        !element ||
        !t.isStringLiteral(first) ||
        !/^(input|textarea|select)$/.test(first.value) ||
        !t.isObjectExpression(props)
      )
        return
      const bindings = props.properties.filter(
        (p) =>
          t.isObjectProperty(p) &&
          t.isStringLiteral(p.key) &&
          /^bind:(value|committed|checked)$/.test(p.key.value),
      )
      const field = bindings[0]
      if (bindings.length !== 1 || !t.isObjectProperty(field) || !t.isIdentifier(field.value))
        return
      const source = path.scope.getBinding(field.value.name)
      // A nested component can bind a field closed over from a parent scope.
      const owner = source && fields.get(source.identifier)
      if (owner)
        return t.callExpression(t.cloneNode(owner.bind), [t.stringLiteral(owner.key), expr])
    }
    if (output) {
      const replacement = visit(output)
      if (replacement && !t.isBlockStatement(view.body)) view.body = replacement
      else if (replacement && t.isReturnStatement(last)) last.argument = replacement
    }
    if (context) {
      if (!entry) linked = true
      if (!t.isBlockStatement(view.body))
        view.body = t.blockStatement([t.returnStatement(view.body)])
      view.body.body.unshift(
        entry
          ? t.variableDeclaration('const', [t.variableDeclarator(context, t.cloneNode(current))])
          : claim({ context, bridge: t.cloneNode(bridge), view: t.identifier(local) }),
      )
    }
  }

  if (entry) {
    const { binding, call, name, host } = entry
    const imported = imports.get(binding.path.node)
    if (imported) {
      const view = t.identifier(name)
      call.arguments[0] = t.arrowFunctionExpression(
        [],
        enter(undefined, [host, imported], view, t.callExpression(view, [])),
      )
    } else {
      const root = functionPath(binding.path)
      if (
        !root.isFunction() ||
        root.node.async ||
        root.node.generator ||
        !t.isBlockStatement(root.node.body)
      )
        return
      instrument(root, [name, host])
    }
    body.splice(
      body.length - 1,
      1,
      ...(localInstances ? localKeys({ current, keyed, restore, control }) : []),
      ...boundary({
        restore,
        control,
        cleanup,
        slots: uid('bg_slots'),
        dispose: uid('bg_dispose'),
        mount: call,
      }),
    )
    program.unshiftContainer(
      'body',
      t.importDeclaration(
        [t.importSpecifier(cleanup, t.identifier('onCleanup'))],
        t.stringLiteral(runtime),
      ),
    )
  } else {
    // Imported modules propagate updates to the entry. They never accept themselves.
    if (
      !body.every(
        (s) =>
          declaration(s) ||
          (t.isExportNamedDeclaration(s) && (!s.declaration || declaration(s.declaration))) ||
          (t.isExportDefaultDeclaration(s) &&
            (t.isIdentifier(s.declaration) || t.isFunctionDeclaration(s.declaration))),
      )
    )
      return
    for (const [name, binding] of Object.entries(program.scope.bindings)) {
      if (
        !/^[A-Z]/.test(name) ||
        !binding.constant ||
        !binding.referencePaths.length ||
        !binding.referencePaths.every(
          (ref) =>
            ref.isExportDeclaration() ||
            ref.parentPath?.isExportSpecifier() ||
            ref.parentPath?.isExportDefaultDeclaration(),
        )
      )
        continue
      instrument(functionPath(binding.path), [name])
    }
  }
  if (linked && shared)
    program.unshiftContainer(
      'body',
      t.importDeclaration([t.importNamespaceSpecifier(bridge)], t.stringLiteral(shared)),
    )
}
