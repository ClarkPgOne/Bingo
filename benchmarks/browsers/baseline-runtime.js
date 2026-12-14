// Frozen from Bingo 632a4f8 for the same-workload comparison.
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
function untrack(fn, value) {
  const previous = active;
  active = void 0;
  try {
    return arguments.length > 1 ? fn(value) : fn();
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
  get hasTasks() {
    return !!this.tasks;
  }
  add(fn) {
    const tasks = this.tasks;
    if (!tasks) {
      this.tasks = fn;
      return;
    }
    const task = typeof fn === "function" && (tasks === fn || (tasks instanceof Set ? tasks.has(fn) : Array.isArray(tasks) && tasks.includes(fn))) ? () => fn() : fn;
    if (Array.isArray(tasks)) {
      tasks.push(task);
      if (tasks.length > 8)
        this.tasks = new Set(tasks);
    } else if (tasks instanceof Set)
      tasks.add(task);
    else
      this.tasks = [tasks, task];
  }
  delete(fn) {
    const tasks = this.tasks;
    if (tasks === fn)
      this.tasks = void 0;
    else if (tasks instanceof Set) {
      tasks.delete(fn);
      if (!tasks.size)
        this.tasks = void 0;
    } else if (Array.isArray(tasks)) {
      const i = tasks.indexOf(fn);
      if (i !== -1)
        tasks.splice(i, 1);
      if (tasks.length === 1)
        this.tasks = tasks[0];
    }
  }
  clear() {
    const tasks = this.tasks;
    if (!tasks)
      return;
    this.tasks = void 0;
    const previous = active;
    active = void 0;
    try {
      if (!(tasks instanceof Set) && !Array.isArray(tasks))
        return invoke(tasks);
      const list = Array.isArray(tasks) ? tasks : [...tasks];
      const errors = [];
      for (let i = list.length - 1; i >= 0; i--) {
        try {
          invoke(list[i]);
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
function rootDisposer(scope, parent) {
  return function dispose() {
    parent?.delete(dispose);
    parent = void 0;
    scope.clear();
  };
}
function createRoot(setup, detached = false) {
  const parent = detached ? void 0 : owner;
  const scope = new Scope();
  const dispose = rootDisposer(scope, parent);
  parent?.add(dispose);
  try {
    return scope.setup(() => setup(dispose));
  } catch (error) {
    dispose();
    throw error;
  }
}
function isTracking() {
  return active !== void 0;
}
function createDependency() {
  return new Dependency();
}
var Dependency = class {
  get empty() {
    return this.subscribers === void 0;
  }
  // Text + input bindings often share a source. Keep that pair inline even across re-runs.
  subscribers;
  track(observer = active) {
    const current = this.subscribers;
    if (!observer)
      return;
    if (!current)
      this.subscribers = observer;
    else if (current === observer || this.second === observer)
      return;
    else if (current instanceof Set) {
      if (current.has(observer))
        return;
      current.add(observer);
    } else if (!this.second)
      this.second = observer;
    else {
      this.subscribers = /* @__PURE__ */ new Set([current, this.second, observer]);
      this.second = void 0;
    }
    observer.link(this);
  }
  remove(sub) {
    const current = this.subscribers;
    if (current === sub) {
      if (this.second) {
        this.subscribers = this.second;
        this.second = void 0;
      } else
        this.subscribers = void 0;
    } else if (this.second === sub)
      this.second = void 0;
    else if (current instanceof Set) {
      current.delete(sub);
      if (current.size === 1)
        this.subscribers = current.values().next().value;
    }
  }
  notify(except) {
    const current = this.subscribers;
    if (current instanceof Set) {
      for (const sub of current)
        if (sub !== except)
          sub.invalidate();
    } else {
      const second = this.second;
      if (current !== except)
        current?.invalidate();
      if (second !== except)
        second?.invalidate();
    }
  }
};
var Cell = class extends Dependency {
  current;
  peek() {
    return this.current;
  }
  constructor(current) {
    super();
    this.current = current;
  }
  get value() {
    this.track();
    return this.current;
  }
  set value(next) {
    this.write(next);
  }
  // A control already showing the new value can skip its own notification.
  write(next, except) {
    if (Object.is(this.current, next))
      return;
    this.current = next;
    this.notify(except);
  }
};
function signal(initial) {
  return new Cell(initial);
}
var Observer = class extends Scope {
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
    else {
      const i = this.used ?? 0;
      (this.rest ??= [])[i] = dep;
      this.used = i + 1;
    }
  }
  unlink() {
    this.firstDep?.remove(this);
    this.secondDep?.remove(this);
    this.firstDep = this.secondDep = void 0;
    const deps = this.rest;
    if (deps) {
      for (let i = 0; i < this.used; i++) {
        deps[i].remove(this);
        deps[i] = void 0;
      }
      if (deps.length > 128 && this.used < deps.length / 4)
        this.rest = void 0;
      this.used = 0;
    }
  }
  reset() {
    this.unlink();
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
    if (!this.stopped)
      this.track();
  }
};
var Reaction = class extends Observer {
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
  stop() {
    this.fn = void 0;
    super.stop();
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
  stop() {
    this.cached = void 0;
    super.stop();
  }
  invalidate() {
    if (this.dirty)
      return;
    this.dirty = true;
    this.cached = void 0;
    this.unlink();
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
      if (this.dirty)
        this.unlink();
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
    const result = this.cached;
    if (this.stopped)
      this.cached = void 0;
    return result;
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
  insert(parent, before = null, sole = false) {
    this.start();
    if (typeof this.initial === "string") {
      if (sole && this.initial) {
        parent.textContent = this.initial;
        if (this.firstDep)
          this.text = parent.firstChild;
        this.initial = void 0;
        return;
      }
      this.initial = this.text = document.createTextNode(this.initial);
    }
    const content = this.initial;
    if (Array.isArray(content)) {
      if (content.length >= 32)
        append(parent, fragment(content), before);
      else
        for (const child of content) {
          if (!before && child instanceof Node)
            parent.appendChild(child);
          else
            append(parent, child, before);
        }
    } else
      append(parent, content, before);
    this.initial = void 0;
  }
  execute() {
    const value = this.read();
    if (!this.firstDep && !this.text && !this.startNode && this instanceof Expression) {
      this.initial = value;
      this.release();
      return;
    }
    const simple = typeof value === "string" || typeof value === "number" || typeof value === "bigint";
    if (simple && !this.startNode) {
      const next = String(value);
      if (!this.text)
        this.initial = next;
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
  constructor(getter) {
    super();
    if (getter)
      this.getter = getter;
  }
  // Keep the first signal text read off the general tracking path.
  insertSource(parent, source) {
    this.source = source;
    if (source instanceof Cell) {
      const value = source.peek();
      if (typeof value === "string" || typeof value === "number") {
        source.track(this);
        this.text = parent.appendChild(document.createTextNode(String(value)));
        return;
      }
    }
    this.insert(parent, null, true);
  }
  read() {
    const read = this.getter;
    return read ? read() : this.source.value;
  }
  release() {
    this.getter = void 0;
    this.source = void 0;
    if (!this.hasTasks)
      this.stop();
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
  else {
    const node = child instanceof Node ? child : document.createTextNode(String(child));
    if (before)
      parent.insertBefore(node, before);
    else
      parent.appendChild(node);
  }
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
    const result = view();
    const content = result instanceof Node ? result : fragment([result]);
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
  return isTracking() ? untrack(view, props) : view(props);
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
var FieldBinding = class extends Reaction {
  node;
  key;
  source;
  event;
  constructor(node, key, source) {
    super();
    this.node = node;
    this.key = key;
    this.source = source;
    this.event = key === "checked" || node.tagName === "SELECT" ? "change" : "input";
    this.start();
    if (!this.stopped)
      node.addEventListener(this.event, this);
  }
  read() {
    const src = this.source;
    return Array.isArray(src) ? src[0]() : src.value;
  }
  execute() {
    const node = this.node, value = this.read();
    if (this.key === "checked") {
      if (node.checked !== Boolean(value))
        node.checked = Boolean(value);
    } else {
      const next = String(value ?? "");
      if (node.value !== next)
        node.value = next;
    }
  }
  handleEvent() {
    const node = this.node;
    const next = this.key === "checked" ? node.checked : typeof this.read() === "number" ? Number(node.value) : node.value;
    const src = this.source;
    if (Array.isArray(src))
      src[1](next);
    else if (typeof next === "string" && src instanceof Cell)
      src.write(next, this);
    else
      src.value = next;
  }
  stop() {
    this.node.removeEventListener(this.event, this);
    super.stop();
  }
};
function element(tag, data, children, svg = false) {
  const node = typeof tag !== "string" ? tag : svg ? document.createElementNS(svgNS, tag) : document.createElement(tag);
  if (children === null) {
    new Expression().insertSource(node, data);
    return node;
  }
  if (typeof children === "function")
    new Expression(children).insert(node, null, true);
  else
    for (const child of children)
      append(node, child);
  const props = data;
  if (!props)
    return node;
  for (const key in props) {
    if (!Object.hasOwn(props, key))
      continue;
    const value = props[key];
    if (key.startsWith("bind:")) {
      new FieldBinding(node, key.slice(5), value);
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

// packages/store/dist/deep.js
var proxies = /* @__PURE__ */ new WeakMap();
var RAW = /* @__PURE__ */ Symbol();
function raw(value) {
  if (value !== null && typeof value === "object" && RAW in value) {
    const target = value[RAW];
    if (target && typeof target === "object" && proxies.get(target) === value)
      return target;
  }
  return value;
}
var mutators = /* @__PURE__ */ new Map();
for (const method of [
  Array.prototype.push,
  Array.prototype.pop,
  Array.prototype.shift,
  Array.prototype.unshift,
  Array.prototype.splice
]) {
  mutators.set(method, function(...args) {
    return untrack(() => Reflect.apply(method, this, args));
  });
}
function indexFrom(key, min, max) {
  if (typeof key !== "string")
    return false;
  const n = Number(key);
  return Number.isInteger(n) && n >= min && n < max && String(n) === key;
}
var Entry = class extends Dependency {
  key;
  constructor(key) {
    super();
    this.key = key;
  }
  get(key) {
    return this.key === key ? this : void 0;
  }
};
var Fields = class {
  values;
  present;
  shape;
  budget = 32;
  deleted;
  // Unbounded, changing queries (even for missing properties) must not grow the maps forever.
  track(kind, key) {
    let map = this[kind];
    if (!map) {
      this[kind] = map = new Entry(key);
      map.track();
      return;
    }
    if (map instanceof Entry) {
      if (map.key === key || map.empty) {
        map.key = key;
        map.track();
        return;
      }
      const first = map;
      this[kind] = map = /* @__PURE__ */ new Map();
      map.set(first.key, first);
    }
    let dep = map.get(key);
    if (!dep) {
      if (--this.budget === 0) {
        for (const fields of [this.values, this.present]) {
          if (!(fields instanceof Map))
            continue;
          for (const [name, slot] of fields)
            if (slot.empty)
              fields.delete(name);
        }
        this.budget = Math.max(32, this.size);
      }
      map.set(key, dep = createDependency());
    }
    dep.track();
  }
  get size() {
    return (this.values instanceof Entry ? 1 : this.values?.size ?? 0) + (this.present instanceof Entry ? 1 : this.present?.size ?? 0);
  }
  forget(key) {
    if (!(this.values instanceof Map && this.values.has(key)) && !(this.present instanceof Map && this.present.has(key)))
      return;
    if (!this.deleted) {
      this.deleted = [];
      queueMicrotask(() => {
        for (const deleted of this.deleted) {
          if (this.values instanceof Map && this.values.get(deleted)?.empty)
            this.values.delete(deleted);
          if (this.present instanceof Map && this.present.get(deleted)?.empty)
            this.present.delete(deleted);
        }
        this.deleted = void 0;
      });
    }
    this.deleted.push(key);
  }
};
var Handler = class extends Dependency {
  field;
  watch(key) {
    if (this.field === key) {
      this.track();
    } else if (this.empty && !this.fields?.values?.get(key)) {
      this.child = this.wrapped = void 0;
      this.field = key;
      this.track();
    } else {
      const fields = this.fields ??= new Fields();
      fields.track("values", key);
    }
  }
  trigger(key) {
    if (this.field === key) {
      if (this.child)
        this.child = this.wrapped = void 0;
      this.notify();
    } else
      this.fields?.values?.get(key)?.notify();
  }
  get(target, key, receiver) {
    if (key === RAW)
      return receiver === proxies.get(target) ? target : void 0;
    const value = Reflect.get(target, key, receiver);
    if (this.child === value && value !== void 0 && this.field === key && Object.isExtensible(target)) {
      if (isTracking())
        this.track();
      return this.wrapped;
    }
    if (typeof value === "function" && Array.isArray(target) && mutators.has(value) && !Object.hasOwn(target, key))
      return mutators.get(value);
    const repeat = this.field !== void 0;
    if (isTracking()) {
      if (!repeat) {
        this.field = key;
        this.track();
      } else
        this.watch(key);
    }
    if (value === null || typeof value !== "object")
      return value;
    const desc = Reflect.getOwnPropertyDescriptor(target, key);
    if (desc && !desc.configurable && desc.writable === false)
      return value;
    const wrapped = reactive(value);
    if (repeat && this.field === key && desc?.configurable && desc.writable !== void 0) {
      this.child = value;
      this.wrapped = wrapped;
    }
    return wrapped;
  }
  defineProperty(target, key, desc) {
    if (this.field === key)
      this.child = this.wrapped = void 0;
    return Reflect.defineProperty(target, key, desc);
  }
  has(target, key) {
    if (key === RAW)
      return true;
    if (isTracking()) {
      const fields = this.fields ??= new Fields();
      fields.track("present", key);
    }
    return Reflect.has(target, key);
  }
  ownKeys(target) {
    if (isTracking()) {
      const fields = this.fields ??= new Fields();
      (fields.shape ??= createDependency()).track();
    }
    return Reflect.ownKeys(target);
  }
  set(target, key, input, receiver) {
    const value = raw(input);
    if (receiver !== proxies.get(target))
      return Reflect.set(target, key, value, receiver);
    const desc = Reflect.getOwnPropertyDescriptor(target, key);
    if (desc?.writable && key !== "length") {
      if (Object.is(raw(desc.value), value))
        return true;
      if (!Reflect.set(target, key, value))
        return false;
      this.trigger(key);
      return true;
    }
    const length = Array.isArray(target) ? target.length : -1;
    const ok = Reflect.set(target, key, value, receiver);
    if (length >= 0) {
      const next = target.length;
      if (next !== length) {
        this.trigger("length");
        if (next < length)
          this.truncate(next, length);
      }
      if (key === "length")
        return ok;
    }
    if (!ok)
      return false;
    const added = !desc && Object.hasOwn(target, key);
    if (added || desc?.set || !Object.is(raw(desc?.value), value))
      this.trigger(key);
    if (added) {
      this.fields?.present?.get(key)?.notify();
      this.fields?.shape?.notify();
    }
    return true;
  }
  deleteProperty(target, key) {
    const had = Object.hasOwn(target, key);
    if (!Reflect.deleteProperty(target, key))
      return false;
    if (had) {
      this.trigger(key);
      const fields = this.fields;
      fields?.present?.get(key)?.notify();
      fields?.shape?.notify();
      fields?.forget(key);
    }
    return true;
  }
  truncate(length, oldLength) {
    if (this.field !== void 0 && indexFrom(this.field, length, oldLength))
      this.trigger(this.field);
    const fields = this.fields;
    if (!fields)
      return;
    fields.shape?.notify();
    if (oldLength - length < fields.size) {
      for (let i = length; i < oldLength; i++) {
        const key = String(i);
        fields.values?.get(key)?.notify();
        fields.present?.get(key)?.notify();
        fields.forget(key);
      }
      return;
    }
    for (const map of [fields.values, fields.present]) {
      if (!map)
        continue;
      if (map instanceof Entry) {
        if (indexFrom(map.key, length, oldLength))
          map.notify();
        continue;
      }
      for (const [key, dep] of map) {
        if (indexFrom(key, length, oldLength)) {
          dep.notify();
          fields.forget(key);
        }
      }
    }
  }
};
function reactive(value) {
  const cached = proxies.get(value);
  if (cached)
    return cached;
  if (raw(value) !== value)
    return value;
  const proto = Object.getPrototypeOf(value);
  if (proto !== null && proto !== Object.prototype && !Array.isArray(value))
    return value;
  const proxy = new Proxy(value, new Handler());
  proxies.set(value, proxy);
  return proxy;
}

// packages/store/dist/index.js
function createStore(initial) {
  const state = {};
  const fields = /* @__PURE__ */ new Map();
  const defaults = { ...initial };
  for (const key of Object.keys(defaults)) {
    const field = signal(defaults[key]);
    fields.set(key, field);
    Object.defineProperty(state, key, { enumerable: true, get: () => field.value });
  }
  function patch(values) {
    for (const key of Object.keys(values)) {
      const field = fields.get(key);
      if (!field)
        throw new Error("Bingo store: unknown field " + String(key));
      field.value = values[key];
    }
  }
  return { state: Object.freeze(state), patch, reset: () => patch(defaults) };
}
var MutableRecord = class {
  data;
  dep = createDependency();
  constructor(data) {
    this.data = data;
  }
  get value() {
    this.dep.track();
    return this.data;
  }
  mutate(write) {
    try {
      write(this.data);
    } finally {
      this.dep.notify();
    }
  }
};
function mutable(data) {
  return new MutableRecord(data);
}
export {
  Dependency,
  For,
  component,
  computed,
  createDependency,
  createRoot,
  createStore,
  derived,
  effect,
  element,
  flushSync,
  fragment,
  isTracking,
  lazy,
  listBlock,
  mount,
  mutable,
  nextTick,
  onCleanup,
  reactive,
  signal,
  template,
  untrack
};
