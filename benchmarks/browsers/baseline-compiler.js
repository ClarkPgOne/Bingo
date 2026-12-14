// Frozen from Bingo 632a4f8 for the same-workload comparison.
import { transformSync, types as t } from '@babel/core';
const unsafeName = /^(ref$|on|children$|__proto__$|constructor$|prototype$|is$)/i;
const excluded = /^(svg|math|foreignObject|script|style|template|form|input|textarea|select|option|iframe|object|video|audio|img|link)$/;
const literal = (node) => t.isStringLiteral(node) || t.isNumericLiteral(node);
// Inspect the already-expanded return value. Limit the resulting tree, not just
// nesting depth: a chain of components can duplicate its child at every level.
function inspect(fn) {
    const { body, directives } = fn.body;
    if (fn.async || fn.generator || directives.length || body.length !== 1 || fn.params.length > 1)
        return;
    const param = fn.params[0];
    if (param && !t.isIdentifier(param))
        return;
    const propName = param?.name;
    const statement = body[0];
    if (!t.isReturnStatement(statement) || !t.isJSXElement(statement.argument))
        return;
    const fields = new Set();
    let budget = 64;
    function safe(node) {
        const { name, attributes } = node.openingElement;
        if (--budget < 0 ||
            !t.isJSXIdentifier(name) ||
            !/^[a-z][a-z0-9]*$/.test(name.name) ||
            excluded.test(name.name))
            return false;
        for (const attr of attributes) {
            if (--budget < 0 ||
                !t.isJSXAttribute(attr) ||
                !t.isJSXIdentifier(attr.name) ||
                unsafeName.test(attr.name.name) ||
                /^(value|selected|checked)$/i.test(attr.name.name) ||
                (attr.value && !t.isStringLiteral(attr.value)))
                return false;
        }
        for (const child of node.children) {
            if (t.isJSXElement(child)) {
                if (!safe(child))
                    return false;
            }
            else if (--budget < 0)
                return false;
            else if (t.isJSXText(child))
                continue;
            else if (t.isJSXExpressionContainer(child)) {
                const expr = child.expression;
                if (t.isJSXEmptyExpression(expr) || literal(expr))
                    continue;
                if (!propName ||
                    !t.isMemberExpression(expr) ||
                    expr.computed ||
                    !t.isIdentifier(expr.object, { name: propName }) ||
                    !t.isIdentifier(expr.property) ||
                    unsafeName.test(expr.property.name))
                    return false;
                fields.add(expr.property.name);
            }
            else
                return false;
        }
        return true;
    }
    const tree = statement.argument;
    if (safe(tree))
        return { tree, fields };
}
// A caller's member read stays in the JSX text expression, where the normal
// compiler creates its subscription. No calls, computed keys or delayed bindings.
function safeRead(value, path) {
    if (literal(value))
        return true;
    let base = value;
    while (t.isMemberExpression(base) && !base.computed && t.isIdentifier(base.property))
        base = base.object;
    if (!t.isIdentifier(base))
        return false;
    const binding = path.scope.getBinding(base.name);
    if (!binding || !['param', 'const', 'let'].includes(binding.kind))
        return false;
    if (binding.path.isVariableDeclarator() && t.isFunction(binding.path.node.init))
        return false;
    return (binding.path.node.end != null &&
        path.node.start != null &&
        binding.path.node.end < path.node.start);
}
function expand(view, path) {
    if (path.node.children.length)
        return;
    const args = new Map();
    for (const attr of path.node.openingElement.attributes) {
        if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name))
            return;
        const name = attr.name.name;
        const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value;
        if (!view.fields.has(name) ||
            args.has(name) ||
            !t.isExpression(value) ||
            !safeRead(value, path))
            return;
        args.set(name, value);
    }
    if (args.size !== view.fields.size)
        return;
    const tree = t.cloneNode(view.tree);
    t.traverseFast(tree, (node) => {
        if (!t.isJSXElement(node))
            return;
        node.children = node.children.map((child) => {
            if (!t.isJSXExpressionContainer(child))
                return child;
            const expr = child.expression;
            const value = t.isMemberExpression(expr) && t.isIdentifier(expr.property)
                ? args.get(expr.property.name)
                : expr;
            if (!value || t.isJSXEmptyExpression(value))
                return child;
            // JSX indentation normalization must never trim a prop's string value.
            if (literal(value) && String(value.value) && !/[\r\n\t]/.test(String(value.value)))
                return t.jsxText(String(value.value));
            return t.jsxExpressionContainer(t.cloneNode(value));
        });
    });
    path.replaceWith(tree);
    path.skip();
}
function inlineComponents(program) {
    const views = new WeakMap();
    program.traverse({
        FunctionDeclaration: {
            exit(path) {
                const id = path.node.id;
                if (!id || !/^[A-Z]/.test(id.name))
                    return;
                const view = inspect(path.node);
                if (view)
                    views.set(path.node, view);
            },
        },
        JSXElement: {
            exit(path) {
                const tag = path.node.openingElement.name;
                if (!t.isJSXIdentifier(tag) || !/^[A-Z]/.test(tag.name))
                    return;
                const binding = path.scope.getBinding(tag.name);
                if (!binding?.constant)
                    return;
                const view = views.get(binding.path.node);
                if (!view)
                    return;
                if (path.findParent((p) => p.isJSXElement() &&
                    t.isJSXIdentifier(p.node.openingElement.name) &&
                    excluded.test(p.node.openingElement.name.name)))
                    return;
                expand(view, path);
            },
        },
    });
}
// A private component whose first operation snapshots its only prop does not
// need a wrapper object. Every call site must be known and pass an inert value.
// Keep the component boundary so setup still runs outside the caller's effect.
function projectProps(program) {
    const calls = new WeakMap();
    program.traverse({
        FunctionDeclaration(path) {
            const { id, params, body, async, generator } = path.node;
            if (!id || async || generator || !/^[A-Z]/.test(id.name) || params.length !== 1)
                return;
            if (!path.parentPath.isProgram() && !path.parentPath.isBlockStatement())
                return;
            const param = params[0];
            const decl = body.body[0];
            if (!t.isIdentifier(param) || !t.isVariableDeclaration(decl, { kind: 'const' }))
                return;
            const init = decl.declarations[0]?.init;
            if (!t.isMemberExpression(init) ||
                init.computed ||
                !t.isIdentifier(init.object, { name: param.name }) ||
                !t.isIdentifier(init.property))
                return;
            const argument = path.scope.getBinding(param.name);
            const view = path.parentPath.scope.getBinding(id.name);
            if (!argument?.constant ||
                argument.referencePaths.length !== 1 ||
                !view?.constant ||
                view.path.node !== path.node ||
                !view.referenced)
                return;
            const sites = [];
            for (const ref of view.referencePaths) {
                const tag = ref.parentPath;
                if (!tag?.isJSXOpeningElement() ||
                    ref.key !== 'name' ||
                    !tag.node.selfClosing ||
                    !tag.parentPath.isJSXElement() ||
                    tag.node.attributes.length !== 1)
                    return;
                const attr = tag.node.attributes[0];
                if (!t.isJSXAttribute(attr) || !t.isJSXIdentifier(attr.name, { name: init.property.name }))
                    return;
                const value = t.isJSXExpressionContainer(attr.value) ? attr.value.expression : attr.value;
                if (!t.isIdentifier(value) &&
                    !t.isStringLiteral(value) &&
                    !t.isNumericLiteral(value) &&
                    !t.isBooleanLiteral(value) &&
                    !t.isNullLiteral(value))
                    return;
                if (t.isIdentifier(value)) {
                    const binding = ref.scope.getBinding(value.name);
                    if (!binding?.constant || (binding.kind !== 'param' && binding.kind !== 'const'))
                        return;
                }
                sites.push([tag.parentPath.node, value]);
            }
            // Implicit arguments can still observe the original wrapper.
            let escaped = false;
            t.traverseFast(body, (node) => {
                if (t.isIdentifier(node) && node.name === 'arguments')
                    escaped = true;
            });
            if (escaped)
                return;
            decl.declarations[0].init = init.object;
            for (const [call, value] of sites)
                calls.set(call, value);
        },
    });
    return calls;
}
function isComponent(path) {
    const fn = path.parentPath?.parentPath?.parentPath;
    if (!fn || !fn.isFunction() || !t.isBlockStatement(fn.node.body))
        return false;
    const id = (fn.isFunctionDeclaration() || fn.isFunctionExpression()) && fn.node.id
        ? fn.node.id
        : fn.parentPath.isVariableDeclarator()
            ? fn.parentPath.node.id
            : undefined;
    return (fn.parentPath.isExportDefaultDeclaration() || (t.isIdentifier(id) && /^[A-Z]/.test(id.name)));
}
function transformState(program, helper) {
    const tracked = new Map();
    // Discover declarations first. A closure may reference a variable declared later.
    program.traverse({
        VariableDeclarator(path) {
            if (!isComponent(path) || !path.parentPath.isVariableDeclaration())
                return;
            const { id, init } = path.node;
            const kind = path.parentPath.node.kind;
            if (!t.isIdentifier(id))
                return;
            let mode;
            if (kind === 'let') {
                mode = 'signal';
                path.node.init = t.callExpression(helper('signal'), [init ?? t.identifier('undefined')]);
            }
            else if (kind === 'const' && t.isCallExpression(init) && t.isIdentifier(init.callee)) {
                const imported = path.scope.getBinding(init.callee.name)?.path;
                const macro = imported?.isImportSpecifier() &&
                    t.isIdentifier(imported.node.imported, { name: 'derived' }) &&
                    imported.parentPath.isImportDeclaration() &&
                    imported.parentPath.node.source.value === '@bingo/core';
                if (!macro)
                    return;
                mode = 'computed';
                init.callee = helper('computed');
            }
            else
                return;
            id.typeAnnotation = null;
            tracked.set(id, mode);
        },
    });
    program.traverse({
        Identifier(path) {
            const binding = path.scope.getBinding(path.node.name);
            if (!binding || !tracked.has(binding.identifier))
                return;
            const parent = path.parentPath;
            if (path.node === binding.identifier || parent.isTSType())
                return;
            const write = (parent.isAssignmentExpression() && path.key === 'left') || parent.isUpdateExpression();
            if (!write && !path.isReferencedIdentifier())
                return;
            if (write && tracked.get(binding.identifier) === 'computed') {
                throw path.buildCodeFrameError('Bingo: derived values are read-only');
            }
            if (parent.isObjectProperty() && parent.node.shorthand)
                parent.node.shorthand = false;
            path.replaceWith(t.memberExpression(t.identifier(path.node.name), t.identifier('value')));
            path.skip();
        },
        AssignmentExpression(path) {
            const left = path.node.left;
            if (!t.isPattern(left))
                return;
            for (const name of Object.keys(t.getBindingIdentifiers(left))) {
                const binding = path.scope.getBinding(name);
                if (binding && tracked.has(binding.identifier)) {
                    throw path.buildCodeFrameError('Bingo: assign reactive variables individually');
                }
            }
        },
    });
    return tracked;
}
function jsxName(name) {
    return t.isJSXIdentifier(name) ? name.name : name.namespace.name + ':' + name.name.name;
}
function componentName(name) {
    return t.isJSXIdentifier(name)
        ? t.identifier(name.name)
        : t.memberExpression(componentName(name.object), t.identifier(name.property.name));
}
function isSvg(path) {
    let parent = path;
    while (parent) {
        if (parent.isJSXElement()) {
            const name = parent.node.openingElement.name;
            if (t.isJSXIdentifier(name, { name: 'svg' }))
                return true;
            if (parent !== path && t.isJSXIdentifier(name, { name: 'foreignObject' }))
                return false;
        }
        parent = parent.parentPath;
    }
    return false;
}
function getter(key, expr) {
    return t.objectMethod('get', t.stringLiteral(key), [], t.blockStatement([t.returnStatement(expr)]));
}
// Whitespace between expressions on a single line is visible; indentation on empty lines is not.
function jsxText(value) {
    const lines = value.replace(/\t/g, ' ').split(/\r\n|\n|\r/);
    return lines
        .map((s, i) => {
        if (i)
            s = s.trimStart();
        if (i !== lines.length - 1)
            s = s.trimEnd();
        return s;
    })
        .filter(Boolean)
        .join(' ');
}
// Projection is safe only when parameter reads are immediate zero-argument accessor calls.
// Escaped accessors, nested functions, JSX subtrees and dynamic attributes keep ordinary row scopes.
function planLists(program) {
    const planned = new WeakMap();
    program.traverse({
        JSXElement(path) {
            const tag = path.node.openingElement.name;
            const parent = path.parentPath;
            if (!t.isJSXIdentifier(tag) || !parent.isJSXElement() || isSvg(path))
                return;
            const host = parent.node.openingElement.name;
            if (!t.isJSXIdentifier(host) || !/^[a-z]/.test(host.name))
                return;
            const binding = path.scope.getBinding(tag.name)?.path;
            if (!binding?.isImportSpecifier() ||
                !t.isIdentifier(binding.node.imported, { name: 'For' }) ||
                !binding.parentPath.isImportDeclaration() ||
                binding.parentPath.node.source.value !== '@bingo/core')
                return;
            const slots = path
                .get('children')
                .filter((child) => !child.isJSXText() || jsxText(child.node.value));
            if (slots.length !== 1 || !slots[0].isJSXExpressionContainer())
                return;
            const fn = slots[0].get('expression');
            if (!fn.isArrowFunctionExpression() || fn.node.async)
                return;
            planned.set(path.node, []);
            const body = fn.node.body;
            if (!t.isJSXElement(body) || !t.isJSXIdentifier(body.openingElement.name))
                return;
            const name = body.openingElement.name.name;
            if (!/^[a-z][a-z0-9]*$/.test(name) || name === 'svg')
                return;
            const attrs = [];
            for (const attr of body.openingElement.attributes) {
                if (!t.isJSXAttribute(attr) ||
                    !t.isJSXIdentifier(attr.name) ||
                    /^(on|ref$|value$|selected$|checked$)/i.test(attr.name.name))
                    return;
                if (attr.value && !t.isStringLiteral(attr.value))
                    return;
                attrs.push(t.objectProperty(t.stringLiteral(attr.name.name), attr.value ?? t.booleanLiteral(true)));
            }
            const content = body.children.filter((c) => !t.isJSXText(c) || jsxText(c.value));
            if (content.length !== 1 || !t.isJSXExpressionContainer(content[0]))
                return;
            const slot = content[0];
            if (!t.isExpression(slot.expression))
                return;
            let unsafe = false;
            t.traverseFast(slot.expression, (n) => {
                if (t.isFunction(n) || t.isJSXElement(n) || t.isJSXFragment(n) || t.isClass(n))
                    unsafe = true;
            });
            if (unsafe || fn.node.params.length > 2)
                return;
            const reads = [];
            for (const param of fn.node.params) {
                if (!t.isIdentifier(param))
                    return;
                const parameter = fn.scope.getBinding(param.name);
                if (!parameter || !parameter.constant)
                    return;
                for (const ref of parameter.referencePaths) {
                    if (ref.key !== 'callee' ||
                        !ref.parentPath?.isCallExpression() ||
                        ref.parentPath.node.arguments.length)
                        return;
                    reads.push(ref.parentPath);
                }
            }
            for (const call of reads)
                call.replaceWith(t.cloneNode(call.node.callee));
            fn.node.body = slot.expression;
            planned.set(path.node, [
                t.stringLiteral(name),
                attrs.length ? t.objectExpression(attrs) : t.nullLiteral(),
                t.booleanLiteral(fn.node.params.length === 2),
            ]);
        },
    });
    return planned;
}
function plugin(runtime) {
    return {
        name: 'bingo',
        visitor: {
            Program(program) {
                const helpers = new Map();
                const helper = (key) => {
                    let id = helpers.get(key);
                    if (!id) {
                        id = program.scope.generateUidIdentifier('bg_' + key);
                        helpers.set(key, id);
                    }
                    return t.cloneNode(id);
                };
                // Direct eval can call or reassign a component without leaving a binding reference.
                const dynamicScope = program.scope.hasGlobal('eval');
                if (!dynamicScope)
                    inlineComponents(program);
                const tracked = transformState(program, helper);
                const lists = planLists(program);
                const projected = dynamicScope ? undefined : projectProps(program);
                const lazy = (expr) => t.arrowFunctionExpression([], expr);
                const built = new WeakSet();
                const hoisted = [];
                const shells = new WeakMap();
                const hoist = (shell) => {
                    const id = program.scope.generateUidIdentifier('view');
                    const create = t.callExpression(helper('template'), [lazy(shell.create)]);
                    t.addComment(create, 'leading', '#__PURE__');
                    hoisted.push(t.variableDeclaration('const', [t.variableDeclarator(id, create)]));
                    const clone = t.callExpression(t.cloneNode(id), []);
                    if (!shell.slots.length)
                        return clone;
                    // Use a fresh name in the JSX scope. The arrow keeps lexical this and arguments.
                    const root = program.scope.generateUidIdentifier('root');
                    const bindings = shell.slots.map((slot) => {
                        let node = t.cloneNode(root);
                        for (const index of slot.path)
                            node =
                                index === 0
                                    ? t.memberExpression(node, t.identifier('firstChild'))
                                    : t.memberExpression(t.memberExpression(node, t.identifier('childNodes')), t.numericLiteral(index), true);
                        return t.callExpression(helper('element'), [node, ...slot.args]);
                    });
                    return t.callExpression(t.arrowFunctionExpression([t.cloneNode(root)], t.sequenceExpression([...bindings, t.cloneNode(root)])), [clone]);
                };
                // Decide which trees can share a skeleton before JSX children are lowered.
                // A component, ref, binding or event breaks the shell, not its eligible descendants.
                const candidates = new WeakSet();
                program.traverse({
                    JSXElement: {
                        exit(path) {
                            const { node } = path;
                            const { name, attributes } = node.openingElement;
                            if (!t.isJSXIdentifier(name) ||
                                !/^[a-z][a-z0-9]*$/.test(name.name) ||
                                // Named controls can shadow firstChild, childNodes or cloneNode on a form.
                                /^(script|style|template|form|textarea|select|option|input|svg|math|iframe|object|video|audio|img|link)$/.test(name.name) ||
                                isSvg(path))
                                return;
                            if (!attributes.every((a) => t.isJSXAttribute(a) &&
                                t.isJSXIdentifier(a.name) &&
                                !/^(ref$|on|value$|selected$|checked$|is$|__proto__$)/i.test(a.name.name) &&
                                (!a.value || t.isStringLiteral(a.value))))
                                return;
                            const kids = node.children.filter((child) => t.isJSXText(child)
                                ? !!jsxText(child.value)
                                : !t.isJSXExpressionContainer(child) || !t.isJSXEmptyExpression(child.expression));
                            if (kids.every((child) => t.isJSXText(child) || (t.isJSXElement(child) && candidates.has(child))) ||
                                (kids.length === 1 &&
                                    t.isJSXExpressionContainer(kids[0]) &&
                                    t.isExpression(kids[0].expression) &&
                                    !t.isJSXElement(kids[0].expression) &&
                                    !t.isJSXFragment(kids[0].expression)))
                                candidates.add(node);
                        },
                    },
                });
                function lower(path) {
                    const node = path.node;
                    const opening = t.isJSXElement(node) ? node.openingElement : null;
                    const name = opening?.name;
                    if (t.isJSXNamespacedName(name))
                        throw path.buildCodeFrameError('Bingo: invalid tag name');
                    const native = t.isJSXIdentifier(name) && /^[a-z]/.test(name.name);
                    const props = [];
                    for (const attr of opening?.attributes ?? []) {
                        if (t.isJSXSpreadAttribute(attr))
                            throw path.buildCodeFrameError('Bingo: use explicit JSX attributes instead of spreads');
                        const key = jsxName(attr.name);
                        const expr = t.isJSXExpressionContainer(attr.value)
                            ? attr.value.expression
                            : (attr.value ?? t.booleanLiteral(true));
                        if (!t.isExpression(expr))
                            throw path.buildCodeFrameError('Bingo: missing attribute expression');
                        if (!native) {
                            // Static literals and stable function parameters do not need a getter per instance.
                            // Leave live bindings, mutable variables and late-initialized declarations lazy.
                            const source = t.isIdentifier(expr) ? path.scope.getBinding(expr.name) : undefined;
                            const fixed = t.isStringLiteral(expr) ||
                                t.isBooleanLiteral(expr) ||
                                t.isNumericLiteral(expr) ||
                                t.isNullLiteral(expr) ||
                                (source?.kind === 'param' &&
                                    source.constant &&
                                    source.scope.path.isFunction() &&
                                    !!path.find((p) => p.key === 'body' && p.parentPath === source.scope.path));
                            props.push(fixed && key !== '__proto__'
                                ? t.objectProperty(t.stringLiteral(key), expr)
                                : getter(key, expr));
                            continue;
                        }
                        if (/^on/i.test(key) &&
                            (!/^on[A-Z]/.test(key) || !t.isJSXExpressionContainer(attr.value))) {
                            throw path.buildCodeFrameError('Bingo: pass a function using onClick={handler} or another camelCase event');
                        }
                        if (key === 'ref' && !t.isJSXExpressionContainer(attr.value)) {
                            throw path.buildCodeFrameError('Bingo: ref expects a callback');
                        }
                        let value;
                        if (key.startsWith('bind:')) {
                            if (!['bind:value', 'bind:checked'].includes(key) || !t.isMemberExpression(expr)) {
                                throw path.buildCodeFrameError('Bingo: bind:value / bind:checked requires a component let or a writable signal.value');
                            }
                            const binding = t.isIdentifier(expr.object) && path.scope.getBinding(expr.object.name);
                            if (binding && tracked.get(binding.identifier) === 'computed') {
                                throw path.buildCodeFrameError('Bingo: cannot bind to a derived value');
                            }
                            if (binding &&
                                tracked.get(binding.identifier) === 'signal' &&
                                !expr.computed &&
                                t.isIdentifier(expr.property, { name: 'value' })) {
                                props.push(t.objectProperty(t.stringLiteral(key), expr.object));
                                continue;
                            }
                            const input = path.scope.generateUidIdentifier('input');
                            value = t.arrayExpression([
                                lazy(expr),
                                t.arrowFunctionExpression([input], t.assignmentExpression('=', t.cloneNode(expr), input)),
                            ]);
                        }
                        else {
                            value = !attr.value || t.isStringLiteral(attr.value) ? expr : lazy(expr);
                        }
                        props.push(t.objectProperty(t.stringLiteral(key), value));
                    }
                    const children = [];
                    for (const child of node.children) {
                        if (t.isJSXText(child)) {
                            const text = jsxText(child.value);
                            if (text)
                                children.push(t.stringLiteral(text));
                        }
                        else if (t.isJSXExpressionContainer(child)) {
                            const expr = child.expression;
                            if (t.isJSXEmptyExpression(expr))
                                continue;
                            children.push((!name || native) && !built.has(expr) ? lazy(expr) : expr);
                        }
                        else {
                            throw path.buildCodeFrameError('Bingo: unsupported JSX child');
                        }
                    }
                    let out;
                    if (!name)
                        out = t.callExpression(helper('fragment'), [t.arrayExpression(children)]);
                    else if (native && t.isJSXIdentifier(name)) {
                        const svg = path.isJSXElement() && isSvg(path);
                        const single = !svg &&
                            name.name !== 'script' &&
                            !name.name.includes('-') &&
                            !props.length &&
                            children.length === 1 &&
                            t.isArrowFunctionExpression(children[0])
                            ? children[0]
                            : undefined;
                        // A stable local can be passed by reference. Read .value inside the binding,
                        // including on the first run, so getters and computed values remain tracked.
                        const member = single?.body;
                        let source;
                        if (t.isMemberExpression(member) &&
                            !member.computed &&
                            t.isIdentifier(member.property, { name: 'value' }) &&
                            t.isIdentifier(member.object)) {
                            const binding = path.scope.getBinding(member.object.name);
                            if (binding?.constant &&
                                binding.kind === 'const' &&
                                binding.path.isVariableDeclarator() &&
                                binding.path.node.end != null &&
                                node.start != null &&
                                binding.path.node.end < node.start)
                                source = member.object;
                        }
                        const args = [
                            t.stringLiteral(name.name),
                            source ?? (props.length ? t.objectExpression(props) : t.nullLiteral()),
                            source ? t.nullLiteral() : (single ?? t.arrayExpression(children)),
                        ];
                        if (svg)
                            args.push(t.booleanLiteral(true));
                        out = t.callExpression(helper('element'), args);
                    }
                    else {
                        if (children.length)
                            props.push(getter('children', children.length === 1 ? children[0] : t.arrayExpression(children)));
                        const plan = t.isJSXElement(node) ? lists.get(node) : undefined;
                        out = plan
                            ? t.callExpression(helper('listBlock'), [t.objectExpression(props), ...plan])
                            : t.callExpression(helper('component'), [
                                componentName(name),
                                (t.isJSXElement(node) ? projected?.get(node) : undefined) ??
                                    t.objectExpression(props),
                            ]);
                    }
                    if (t.isJSXElement(node) && candidates.has(node) && t.isJSXIdentifier(name)) {
                        const slots = [];
                        let count = 1;
                        const base = [];
                        for (let i = 0; i < children.length; i++) {
                            const child = children[i];
                            const sub = shells.get(child);
                            if (sub) {
                                count += sub.count;
                                base.push(sub.create);
                                for (const slot of sub.slots)
                                    slots.push({ path: [i, ...slot.path], args: slot.args });
                            }
                            else if (t.isStringLiteral(child)) {
                                base.push(child);
                                count++;
                            }
                            else {
                                // Only a sole expression reaches this branch. Never move it into the factory.
                                const args = t.isNullLiteral(out.arguments[2])
                                    ? [out.arguments[1], t.nullLiteral()]
                                    : [t.nullLiteral(), t.isArrowFunctionExpression(child) ? child : lazy(child)];
                                slots.push({ path: [], args });
                            }
                        }
                        const shell = {
                            create: t.callExpression(helper('element'), [
                                t.stringLiteral(name.name),
                                props.length ? t.objectExpression(props) : t.nullLiteral(),
                                t.arrayExpression(base),
                            ]),
                            slots,
                            count,
                        };
                        if (path.parentPath.isJSXElement() && candidates.has(path.parentPath.node))
                            shells.set(out, shell);
                        else if (count > 1 || props.length > 0)
                            out = hoist(shell);
                    }
                    built.add(out);
                    t.inherits(out, node);
                    path.replaceWith(path.parentPath.isJSXElement() || path.parentPath.isJSXFragment()
                        ? t.jsxExpressionContainer(out)
                        : out);
                }
                program.traverse({ JSXElement: { exit: lower }, JSXFragment: { exit: lower } });
                if (hoisted.length)
                    program.unshiftContainer('body', hoisted);
                if (helpers.size)
                    program.unshiftContainer('body', t.importDeclaration([...helpers].map(([key, id]) => t.importSpecifier(id, t.identifier(key))), t.stringLiteral(runtime)));
            },
        },
    };
}
/** Transforms JSX and reactive bindings. Any remaining TS syntax is handled by Vite. */
export function compile(source, options = {}) {
    const filename = options.filename ?? 'Component.tsx';
    const result = transformSync(source, {
        filename,
        sourceFileName: filename,
        sourceMaps: true,
        configFile: false,
        babelrc: false,
        parserOpts: { plugins: ['jsx', 'typescript'] },
        plugins: [plugin(options.runtime ?? '@bingo/core')],
    });
    if (result?.code == null)
        throw new Error('Bingo: failed to compile ' + filename);
    return { code: result.code, map: result.map ?? null };
}
