// Frozen Bingo core before the complex workloads. Generated with esbuild. Do not edit.

// packages/scheduler/dist/index.js
var queue = [];
var callbacks = /* @__PURE__ */ new Map();
var resolved = Promise.resolve();
var pending;
var flushing = false;
function queueJob(job) {
  if (typeof job === "function") {
    if (callbacks.has(job))
      return;
    callbacks.set(job, queue.length);
  } else {
    if (job.slot !== void 0)
      return;
    job.slot = queue.length;
  }
  queue.push(job);
  pending ??= resolved.then(flush);
}
function release(job) {
  if (typeof job === "function")
    callbacks.delete(job);
  else
    job.slot = void 0;
}
function cancelJob(job) {
  const index = typeof job === "function" ? callbacks.get(job) : job.slot;
  if (index === void 0)
    return;
  queue[index] = void 0;
  release(job);
}
function flush() {
  if (flushing || !queue.length)
    return;
  flushing = true;
  const initial = queue.length;
  let runs;
  const errors = [];
  let i = 0;
  try {
    for (; i < queue.length; i++) {
      const job = queue[i];
      if (!job)
        continue;
      release(job);
      if (i >= initial) {
        if (!runs) {
          runs = /* @__PURE__ */ new Map();
          for (let k = 0; k < initial; k++) {
            const first = queue[k];
            if (first)
              runs.set(first, 1);
          }
        }
        const count = (runs.get(job) ?? 0) + 1;
        if (count > 100) {
          errors.push(new Error("Bingo: circular reactive updates (over 100 runs)"));
          break;
        }
        runs.set(job, count);
      }
      try {
        if (typeof job === "function")
          job();
        else
          job.run();
      } catch (error) {
        errors.push(error);
      }
    }
  } finally {
    for (; i < queue.length; i++) {
      const job = queue[i];
      if (job)
        release(job);
    }
    queue.length = 0;
    flushing = false;
    pending = void 0;
  }
  if (errors.length === 1)
    throw errors[0];
  if (errors.length)
    throw new AggregateError(errors, "Bingo: update failed");
}
function nextTick() {
  return pending ?? resolved;
}
function flushSync() {
  if (queue.length)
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
function invoke(task) {
  if (typeof task === "function")
    task();
  else
    task.stop();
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
    const previous = active;
    active = void 0;
    try {
      if (!(tasks instanceof Set))
        return invoke(tasks);
      const errors = [];
      for (const task of [...tasks].reverse()) {
        try {
          invoke(task);
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, "Bingo: cleanup failed");
    } finally {
      active = previous;
    }
  }
  // Used by detached rows and roots. Restore both contexts even if user setup fails.
  setup(init) {
    const parent = owner, previous = active;
    owner = this;
    active = void 0;
    try {
      return init();
    } catch (error) {
      this.clear();
      throw error;
    } finally {
      active = previous;
      owner = parent;
    }
  }
};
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
    return scope.setup(() => setup(dispose));
  } catch (error) {
    parent?.delete(dispose);
    throw error;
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
    active.link(this);
  }
  remove(sub) {
    const current = this.subscribers;
    if (current === sub)
      this.subscribers = void 0;
    else if (current instanceof Set) {
      current.delete(sub);
      if (current.size === 1)
        this.subscribers = current.values().next().value;
    }
  }
  notify() {
    if (this.subscribers instanceof Set)
      for (const sub of this.subscribers)
        sub.invalidate();
    else
      this.subscribers?.invalidate();
  }
};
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
var Observer = class extends Scope {
  firstDep;
  secondDep;
  rest;
  stopped = false;
  parent;
  constructor(attached = true) {
    super();
    if (attached) {
      this.parent = owner;
      owner?.add(this);
    }
  }
  link(dep) {
    if (!this.firstDep)
      this.firstDep = dep;
    else if (!this.secondDep)
      this.secondDep = dep;
    else
      (this.rest ??= []).push(dep);
  }
  reset() {
    this.firstDep?.remove(this);
    this.secondDep?.remove(this);
    this.firstDep = this.secondDep = void 0;
    if (this.rest) {
      for (const dep of this.rest)
        dep.remove(this);
      this.rest.length = 0;
    }
    this.clear();
  }
  stop() {
    if (this.stopped)
      return;
    this.stopped = true;
    this.parent?.delete(this);
    this.parent = void 0;
    this.reset();
  }
  track() {
    const previous = active, parent = owner;
    owner = active = this;
    try {
      this.execute();
    } finally {
      active = previous;
      owner = parent;
      if (this.stopped)
        this.reset();
    }
  }
  run() {
    if (this.stopped)
      return;
    this.reset();
    this.track();
  }
};
var Reaction = class extends Observer {
  slot;
  start() {
    try {
      this.track();
    } catch (error) {
      this.stop();
      throw error;
    }
  }
  invalidate() {
    queueJob(this);
  }
  stop() {
    cancelJob(this);
    super.stop();
  }
};
var Effect = class extends Reaction {
  fn;
  constructor(fn) {
    super();
    this.fn = fn;
  }
  execute() {
    const fn = this.fn;
    fn();
  }
};
function effect(fn) {
  const watcher = new Effect(fn);
  watcher.start();
  return () => watcher.stop();
}
var Computed = class extends Observer {
  read;
  dep = new Dependency();
  dirty = true;
  evaluating = false;
  cached;
  constructor(read) {
    super();
    this.read = read;
  }
  invalidate() {
    if (this.dirty)
      return;
    this.dirty = true;
    this.dep.notify();
  }
  execute() {
    const read = this.read;
    this.evaluating = true;
    try {
      this.cached = read();
      this.dirty = false;
    } finally {
      this.evaluating = false;
    }
  }
  get value() {
    if (this.stopped)
      return untrack(this.read);
    if (this.evaluating)
      throw new Error("Bingo: circular computed value");
    this.dep.track();
    if (this.dirty)
      this.run();
    return this.cached;
  }
};
function computed(read) {
  return new Computed(read);
}

// packages/runtime-dom/dist/children.js
var Block = class {
  insert;
  constructor(insert) {
    this.insert = insert;
  }
};
var Binding = class extends Reaction {
  text;
  startNode;
  endNode;
  initial;
  insert(parent, before = null) {
    this.start();
    if (before)
      parent.insertBefore(this.initial, before);
    else
      parent.appendChild(this.initial);
    this.initial = void 0;
  }
  execute() {
    const value = this.read();
    const simple = typeof value === "string" || typeof value === "number" || typeof value === "bigint";
    if (simple && !this.startNode) {
      const next = String(value);
      if (!this.text)
        this.initial = this.text = document.createTextNode(next);
      else if (this.text.data !== next)
        this.text.data = next;
      return;
    }
    if (!this.startNode || !this.endNode) {
      this.startNode = document.createComment("");
      this.endNode = document.createComment("");
      if (this.text) {
        this.text.replaceWith(this.startNode, this.endNode);
        this.text = void 0;
      } else
        this.initial = fragment([this.startNode, this.endNode]);
    }
    const start = this.startNode, end = this.endNode;
    while (start.nextSibling && start.nextSibling !== end)
      start.nextSibling.remove();
    append(end.parentNode, value, end);
  }
};
var Expression = class extends Binding {
  getter;
  constructor(getter) {
    super();
    this.getter = getter;
  }
  read() {
    const read = this.getter;
    return read();
  }
};
function append(parent, child, before = null) {
  if (child == null || typeof child === "boolean")
    return;
  if (typeof child === "function")
    new Expression(child).insert(parent, before);
  else if (child instanceof Block)
    child.insert(parent, before);
  else if (Array.isArray(child))
    for (const item of child)
      append(parent, item, before);
  else
    parent.insertBefore(child instanceof Node ? child : document.createTextNode(String(child)), before);
}
function fragment(children) {
  const result = document.createDocumentFragment();
  for (const child of children)
    append(result, child);
  return result;
}

// packages/runtime-dom/dist/list.js
var ProjectedRow = class extends Binding {
  value;
  position;
  seen;
  spec;
  first;
  get last() {
    return this.first;
  }
  constructor(value, position, seen, spec) {
    super(false);
    this.value = value;
    this.position = position;
    this.seen = seen;
    this.spec = spec;
    this.first = spec.attrs ? element(spec.tag, spec.attrs, []) : document.createElement(spec.tag);
    this.insert(this.first);
  }
  read() {
    return this.spec.read(this.value, this.position);
  }
  update(value, index) {
    if (!Object.is(this.value, value) || this.spec.indexed && this.position >= 0 && index !== this.position)
      this.invalidate();
    this.position = index;
    this.value = value;
  }
  dispose() {
    this.stop();
  }
};
var Row = class extends Scope {
  seen;
  first;
  last;
  position;
  item;
  index;
  constructor(item, index, seen, render) {
    super();
    this.seen = seen;
    this.position = index;
    this.item = signal(item);
    const content = this.setup(() => render(() => this.item.value, () => (this.index ??= signal(this.position)).value));
    if (content instanceof Node && content.nodeType !== 11) {
      this.first = this.last = content;
    } else {
      this.first = document.createComment("");
      this.last = document.createComment("");
      this.setup(() => fragment([this.first, content, this.last]));
    }
  }
  update(value, index) {
    this.item.value = value;
    if (this.index && this.position !== index)
      this.index.value = index;
    this.position = index;
  }
  dispose() {
    this.clear();
  }
};
function move(row, before) {
  if (row.first === row.last) {
    if (before)
      before.parentNode.insertBefore(row.first, before);
    else
      row.first.parentNode?.removeChild(row.first);
    return;
  }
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
  const result = document.createDocumentFragment();
  mountList(result, null, props, regular(props));
  return result;
}
function regular(props) {
  const render = props.children;
  return (item, i, pass) => new Row(item, i, pass, render);
}
function listBlock(props, tag, attrs = null, indexed = false) {
  return new Block((parent, before) => {
    const spec = tag ? { tag, attrs, indexed, read: props.children } : null;
    const make = spec ? (item, i, pass) => new ProjectedRow(item, i, pass, spec) : regular(props);
    mountList(parent, before, props, make);
  });
}
function mountList(parent, before, props, make) {
  const tail = document.createComment("for");
  const rows = /* @__PURE__ */ new Map();
  let packed;
  let base = 0;
  let generation = 0;
  onCleanup(() => {
    const errors = [];
    for (const row of packed ?? rows.values()) {
      try {
        row.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    rows.clear();
    packed = void 0;
    if (errors.length)
      throw new AggregateError(errors, "Bingo: list cleanup failed");
  });
  effect(() => {
    const items = props.each;
    const getKey = props.by;
    const keys = items.map((item) => getKey(item));
    untrack(() => {
      const pass = ++generation;
      if (!packed && !rows.size) {
        const initial = pass === 1;
        const host = initial ? parent : tail.parentNode;
        const end = initial ? before : tail;
        const start = keys[0];
        if (typeof start === "number" && Number.isSafeInteger(start) && Number.isSafeInteger(start + keys.length) && keys.every((key, i) => key === start + i)) {
          base = start;
          packed = [];
        }
        try {
          for (let i = 0; i < items.length; i++) {
            const key = keys[i];
            if (!packed && rows.has(key))
              throw new Error("Bingo: duplicate key in <For>");
            const row = make(items[i], i, pass);
            if (packed)
              packed.push(row);
            else
              rows.set(key, row);
            if (row.first === row.last) {
              if (end)
                host.insertBefore(row.first, end);
              else
                host.appendChild(row.first);
            } else {
              host.insertBefore(row.first.parentNode, end);
            }
          }
          if (initial)
            host.insertBefore(tail, before);
        } catch (error) {
          for (const row of packed ?? rows.values()) {
            row.dispose();
            move(row);
          }
          packed = void 0;
          rows.clear();
          throw error;
        }
        return;
      }
      if (packed && (keys.length !== packed.length || !keys.every((key) => typeof key === "number" && Number.isSafeInteger(key) && key >= base && key < base + keys.length))) {
        for (let i = 0; i < packed.length; i++)
          rows.set(base + i, packed[i]);
        packed = void 0;
      }
      const added = [];
      const next = new Array(items.length);
      let max = -1, reordered = false, displaced = 0;
      try {
        for (let i = 0; i < items.length; i++) {
          const key = keys[i];
          let row = packed ? packed[key - base] : rows.get(key);
          if (row?.seen === pass)
            throw new Error("Bingo: duplicate key in <For>");
          if (!row) {
            row = make(items[i], i, pass);
            row.position = -1;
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
      const swap = reordered && displaced === 2 && !added.length && (packed !== void 0 || rows.size === items.length);
      const keep = reordered && !swap ? stationary(next.map((row) => row.position)) : void 0;
      if (!packed && rows.size !== items.length)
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
        if (row.position < 0 || swap && row.position !== i || keep && !keep.has(i))
          move(row, anchor);
        row.update(items[i], i);
        anchor = row.first;
      }
    });
  });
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
  if (!props)
    return node;
  for (const [key, value] of Object.entries(props)) {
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
function template(make) {
  let cached;
  return () => (cached ??= make()).cloneNode(true);
}

// packages/core/dist/lazy.js
function lazy(load, options = {}) {
  let pending2;
  let loaded;
  return (props) => {
    if (loaded)
      return component(loaded, props);
    const content = signal(options.fallback ?? (() => null));
    let disposed = false;
    onCleanup(() => {
      disposed = true;
    });
    pending2 ??= Promise.resolve().then(load).then((module) => {
      if (typeof module.default !== "function")
        throw new Error("Bingo: lazy module needs a default component");
      loaded = module.default;
      return module;
    }).catch((error) => {
      pending2 = void 0;
      throw error;
    });
    pending2.then((module) => {
      if (!disposed)
        content.value = () => component(module.default, props);
    }, (reason) => {
      if (!disposed)
        content.value = () => options.error ? options.error(reason) : "Bingo: component load failed";
    });
    return () => content.value();
  };
}

// packages/core/dist/index.js
function derived(_read) {
  throw new Error("Bingo: derived() needs the Bingo compiler. Use computed() in plain TypeScript.");
}
export {
  For,
  component,
  computed,
  createRoot,
  derived,
  effect,
  element,
  flushSync,
  fragment,
  lazy,
  listBlock,
  mount,
  nextTick,
  onCleanup,
  signal,
  template,
  untrack
};
