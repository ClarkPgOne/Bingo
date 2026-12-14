// Frozen before optimization. Bingo 0.1.0-alpha.1 + benchmarks/compare/bingo.jsx. Do not edit.

// packages/scheduler/dist/index.js
var queue = /* @__PURE__ */ new Set();
var resolved = Promise.resolve();
var pending;
var flushing = false;
function queueJob(job) {
  queue.add(job);
  pending ??= resolved.then(flush);
}
function cancelJob(job) {
  queue.delete(job);
}
function flush() {
  if (flushing)
    return;
  flushing = true;
  const runs = /* @__PURE__ */ new Map();
  const errors = [];
  try {
    for (const job of queue) {
      queue.delete(job);
      const count = (runs.get(job) ?? 0) + 1;
      if (count > 100) {
        queue.clear();
        errors.push(new Error("Bingo: circular reactive updates (over 100 runs)"));
        break;
      }
      runs.set(job, count);
      try {
        job();
      } catch (error) {
        errors.push(error);
      }
    }
  } finally {
    flushing = false;
    pending = void 0;
  }
  if (errors.length === 1)
    throw errors[0];
  if (errors.length)
    throw new AggregateError(errors, "Bingo: update failed");
}
function flushSync() {
  if (queue.size)
    flush();
}

// packages/reactivity/dist/index.js
var owner;
var active;
function untrack(fn) {
  const previous = active;
  active = void 0;
  try {
    return fn();
  } finally {
    active = previous;
  }
}
var Dependency = class {
  subscribers;
  track() {
    if (!active || this.subscribers === active)
      return;
    const current = this.subscribers;
    if (!current)
      this.subscribers = active;
    else if (current instanceof Set) {
      if (current.has(active))
        return;
      current.add(active);
    } else
      this.subscribers = /* @__PURE__ */ new Set([current, active]);
    active.deps.push(this);
  }
  remove(sub) {
    if (this.subscribers === sub)
      this.subscribers = void 0;
    else if (this.subscribers instanceof Set)
      this.subscribers.delete(sub);
  }
  notify() {
    if (this.subscribers instanceof Set) {
      for (const sub of this.subscribers)
        sub.invalidate();
    } else
      this.subscribers?.invalidate();
  }
};
function disconnect(observer) {
  for (const dep of observer.deps)
    dep.remove(observer);
  observer.deps.length = 0;
}
var Scope = class {
  tasks;
  add(fn) {
    if (!this.tasks)
      this.tasks = fn;
    else if (this.tasks instanceof Set)
      this.tasks.add(fn);
    else
      this.tasks = /* @__PURE__ */ new Set([this.tasks, fn]);
  }
  delete(fn) {
    if (this.tasks === fn)
      this.tasks = void 0;
    else if (this.tasks instanceof Set)
      this.tasks.delete(fn);
  }
  clear() {
    const tasks = this.tasks;
    if (!tasks)
      return;
    this.tasks = void 0;
    if (typeof tasks === "function")
      return untrack(tasks);
    const errors = [];
    for (const fn of [...tasks].reverse()) {
      try {
        untrack(fn);
      } catch (e) {
        errors.push(e);
      }
    }
    if (errors.length)
      throw new AggregateError(errors, "Bingo: cleanup failed");
  }
};
function within(scope, observer, fn) {
  const previousOwner = owner;
  const previousObserver = active;
  owner = scope;
  active = observer;
  try {
    return fn();
  } finally {
    active = previousObserver;
    owner = previousOwner;
  }
}
function onCleanup(dispose) {
  if (!owner)
    throw new Error("Bingo: onCleanup needs a component, effect or root");
  owner.add(dispose);
}
function createRoot(setup, detached = false) {
  const parent = detached ? void 0 : owner;
  const scope = new Scope();
  const dispose = () => {
    parent?.delete(dispose);
    scope.clear();
  };
  parent?.add(dispose);
  try {
    return within(scope, void 0, () => setup(dispose));
  } catch (error) {
    dispose();
    throw error;
  }
}
var Cell = class extends Dependency {
  current;
  constructor(current) {
    super();
    this.current = current;
  }
  get value() {
    this.track();
    return this.current;
  }
  set value(next) {
    if (Object.is(this.current, next))
      return;
    this.current = next;
    this.notify();
  }
};
function signal(initial) {
  return new Cell(initial);
}
function effect(fn) {
  const parent = owner;
  const scope = new Scope();
  const observer = { deps: [], invalidate: () => queueJob(run) };
  let stopped = false;
  function run() {
    if (stopped)
      return;
    disconnect(observer);
    scope.clear();
    try {
      within(scope, observer, fn);
    } finally {
      if (stopped) {
        disconnect(observer);
        scope.clear();
      }
    }
  }
  function stop() {
    if (stopped)
      return;
    stopped = true;
    parent?.delete(stop);
    cancelJob(run);
    disconnect(observer);
    scope.clear();
  }
  parent?.add(stop);
  try {
    run();
  } catch (error) {
    stop();
    throw error;
  }
  return stop;
}

// packages/runtime-dom/dist/list.js
function move(row, before) {
  if (before && row.last.nextSibling === before)
    return;
  let current = row.first;
  while (current) {
    const next = current.nextSibling;
    if (before)
      before.parentNode.insertBefore(current, before);
    else
      current.parentNode?.removeChild(current);
    if (current === row.last)
      break;
    current = next;
  }
}
function stationary(order) {
  const tails = [];
  const prev = [];
  for (let i = 0; i < order.length; i++) {
    if (order[i] < 0)
      continue;
    let lo = 0, hi = tails.length;
    while (lo < hi) {
      const mid = lo + hi >>> 1;
      if (order[tails[mid]] < order[i])
        lo = mid + 1;
      else
        hi = mid;
    }
    prev[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  }
  const keep = /* @__PURE__ */ new Set();
  for (let i = tails[tails.length - 1]; i >= 0; i = prev[i])
    keep.add(i);
  return keep;
}
function For(props) {
  const tail = document.createComment("for");
  const result = fragment([tail]);
  const rows = /* @__PURE__ */ new Map();
  let generation = 0;
  onCleanup(() => {
    const errors = [];
    for (const row of rows.values()) {
      try {
        row.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    rows.clear();
    if (errors.length)
      throw new AggregateError(errors, "Bingo: list cleanup failed");
  });
  effect(() => {
    const items = props.each;
    const getKey = props.by;
    const keys = items.map((item) => getKey(item));
    untrack(() => {
      const render = props.children;
      const pass = ++generation;
      const added = [];
      const next = new Array(items.length);
      let max = -1, reordered = false, displaced = 0;
      try {
        for (let i = 0; i < items.length; i++) {
          const key = keys[i];
          let row = rows.get(key);
          if (row?.seen === pass)
            throw new Error("Bingo: duplicate key in <For>");
          if (!row) {
            row = createRoot((dispose) => {
              const item = signal(items[i]);
              const index = signal(i);
              const content = render(() => item.value, () => index.value);
              const single = content instanceof Node && content.nodeType !== 11;
              const first = single ? content : document.createComment("");
              const last = single ? content : document.createComment("");
              if (!single)
                fragment([first, content, last]);
              return { first, last, item, index, dispose, position: -1, seen: pass };
            }, true);
            rows.set(key, row);
            added.push(key);
          } else {
            row.seen = pass;
            if (row.position !== i)
              displaced++;
            if (row.position < max)
              reordered = true;
            else
              max = row.position;
          }
          next[i] = row;
        }
      } catch (error) {
        for (const key of added) {
          const row = rows.get(key);
          rows.delete(key);
          row.dispose();
        }
        throw error;
      }
      const swap = reordered && displaced === 2 && added.length === 0 && rows.size === items.length;
      const keep = reordered && !swap ? stationary(next.map((row) => row.position)) : void 0;
      if (rows.size !== items.length)
        for (const [key, row] of rows) {
          if (row.seen !== pass) {
            rows.delete(key);
            row.dispose();
            move(row);
          }
        }
      let anchor = tail;
      for (let i = items.length - 1; i >= 0; i--) {
        const row = next[i];
        row.item.value = items[i];
        if (row.position !== i)
          row.index.value = i;
        if (row.position < 0 || swap && row.position !== i || keep && !keep.has(i))
          move(row, anchor);
        row.position = i;
        anchor = row.first;
      }
    });
  });
  return result;
}

// packages/runtime-dom/dist/index.js
var mounts = /* @__PURE__ */ new WeakMap();
var svgNS = "http://www.w3.org/2000/svg";
function mount(view, target) {
  const host = typeof target === "string" ? document.querySelector(target) : target;
  if (!host)
    throw new Error("Bingo: mount target not found: " + target);
  mounts.get(host)?.();
  return createRoot((dispose) => {
    const content = fragment([view()]);
    host.replaceChildren(content);
    mounts.set(host, dispose);
    onCleanup(() => {
      if (mounts.get(host) === dispose) {
        mounts.delete(host);
        host.replaceChildren();
      }
    });
    return dispose;
  });
}
function component(view, props) {
  return untrack(() => view(props));
}
function append(parent, child, before = null) {
  if (child == null || typeof child === "boolean")
    return;
  if (typeof child === "function") {
    let text;
    let first, last;
    effect(() => {
      const value = child();
      const simple = typeof value === "string" || typeof value === "number" || typeof value === "bigint";
      if (simple && !first) {
        if (!text) {
          text = document.createTextNode(String(value));
          parent.insertBefore(text, before);
        } else if (text.data !== String(value))
          text.data = String(value);
        return;
      }
      if (!first || !last) {
        first = document.createComment("");
        last = document.createComment("");
        if (text) {
          text.replaceWith(first, last);
          text = void 0;
        } else {
          parent.insertBefore(first, before);
          parent.insertBefore(last, before);
        }
      }
      while (first.nextSibling && first.nextSibling !== last)
        first.nextSibling.remove();
      append(last.parentNode, value, last);
    });
  } else if (Array.isArray(child)) {
    for (const item of child)
      append(parent, item, before);
  } else {
    parent.insertBefore(child instanceof Node ? child : document.createTextNode(String(child)), before);
  }
}
function fragment(children) {
  const result = document.createDocumentFragment();
  for (const child of children)
    append(result, child);
  return result;
}
function attribute(node, key, value) {
  if (key === "className")
    key = "class";
  if (key === "htmlFor")
    key = "for";
  if (key === "style" && value && typeof value === "object") {
    const style = node.style;
    style.cssText = "";
    for (const [name, v] of Object.entries(value)) {
      if (name.startsWith("--") || name.includes("-"))
        style.setProperty(name, String(v));
      else
        Object.assign(style, { [name]: v });
    }
    return;
  }
  if ((key === "value" || key === "checked" || key === "selected") && key in node) {
    const next = key === "value" ? String(value ?? "") : Boolean(value);
    if (Reflect.get(node, key) !== next)
      Reflect.set(node, key, next);
    return;
  }
  const literal = key.startsWith("aria-") || key.startsWith("data-") || key === "contenteditable" || key === "draggable";
  if (value == null || value === false && !literal)
    node.removeAttribute(key);
  else
    node.setAttribute(key, value === true && !literal ? "" : String(value));
}
function listen(node, name, handler) {
  node.addEventListener(name, handler);
  onCleanup(() => node.removeEventListener(name, handler));
}
function bind(node, key, [get, set]) {
  const checked = key === "checked";
  effect(() => attribute(node, key, get()));
  listen(node, checked || node.tagName === "SELECT" ? "change" : "input", () => {
    set(checked ? node.checked : typeof get() === "number" ? Number(node.value) : node.value);
  });
}
function element(tag, props, children, svg = false) {
  const node = svg ? document.createElementNS(svgNS, tag) : document.createElement(tag);
  for (const child of children)
    append(node, child);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (key.startsWith("bind:")) {
      bind(node, key.slice(5), value);
    } else if (/^on[A-Z]/.test(key)) {
      const event = key === "onDoubleClick" ? "dblclick" : key.slice(2).toLowerCase();
      listen(node, event, (e) => {
        const handler = value();
        if (handler)
          handler.call(node, e);
      });
    } else if (key === "ref") {
      const callback = value();
      untrack(() => callback(node));
    } else if (typeof value === "function") {
      effect(() => attribute(node, key, value()));
    } else {
      attribute(node, key, value);
    }
  }
  return node;
}

// benchmarks/compare/model.js
var label = (id) => "Bingo \xB7 " + id;
function swapped(rows) {
  const next = rows.slice();
  const last = rows.length - 1;
  next[0] = rows[last];
  next[last] = rows[0];
  return next;
}

// benchmarks/compare/bingo.jsx
function create(host, n, keys) {
  const rows = signal(Array.from({
    length: n
  }, (_, id) => ({
    id: keys[id],
    name: signal(label(id))
  })));
  const dispose = mount(() => element("ul", null, [component(For, {
    get "each"() {
      return rows.value;
    },
    get "by"() {
      return (row) => row.id;
    },
    get "children"() {
      return (row) => element("li", null, [() => row().name.value]);
    }
  })]), host);
  return {
    update() {
      const values = rows.value;
      for (let i = 0; i < n; i += 10) values[i].name.value += "!";
      flushSync();
    },
    swap() {
      rows.value = swapped(rows.value);
      flushSync();
    },
    dispose
  };
}
export {
  create
};
