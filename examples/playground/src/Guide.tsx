import { Copy, Source } from './ui'
const code = `import { mount, derived } from 'bingox'

function Counter() {
  let count = 0
  const double = derived(() => count * 2)

  return (
    <button onClick={() => count++}>
      {count} × 2 = {double}
    </button>
  )
}

mount(Counter, '#app')`

const setup = `npm create bingox@latest my-app
cd my-app
npm install
npm run dev`

function Snippet(p: { source: string }) {
  return (
    <div class="snippet">
      <Source text={p.source} />
      <Copy text={p.source} />
    </div>
  )
}
export function Guide() {
  return (
    <main class="container guide">
      <div class="intro">
        <div>
          <h1>
            Guide<span class="period">.</span>
          </h1>
          <p>Build a standalone BingoX app from scratch.</p>
        </div>
      </div>
      <div class="guide-grid">
        <article class="panel">
          <small>01 / Setup</small>
          <h2>Create a project</h2>
          <p>
            Use Node.js 22.18 or newer. Run these commands where you want to create a new{' '}
            <code>my-app</code> folder. Keep <code>vendor/</code> with the project. It contains the
            runtime, store, router and Vite plugin.
          </p>
          <Snippet source={setup} />
          <p>
            Open the local URL printed in your terminal. Edit <code>src/main.tsx</code> to see the
            heading change while preserving the counter. Run <code>npm run build</code> to check
            types and build the app.
          </p>
        </article>
        <article class="panel">
          <small>02 / Reactivity</small>
          <h2>Try your first component</h2>
          <p>
            Replace the contents of the entry file with this code. The component runs once. Each
            click updates only the text nodes that depend on the count.
          </p>
          <Snippet source={code} />
        </article>
      </div>
      <article class="panel rules">
        <h2>Writing components</h2>
        <p>
          <code>let</code> Declare state at the top level of a component function whose name starts
          with a capital letter. Assign a new value to update it. Use <code>reactive</code> from{' '}
          <code>@bingox/store</code> to edit nested properties directly.
        </p>
        <p>
          <code>derived</code> Use a top-level <code>const</code> for a read-only derived value. In
          plain TypeScript modules, use <code>signal</code> and <code>computed</code> directly.
        </p>
        <p>
          <code>nextTick</code> BingoX batches state changes made in the same turn. Use{' '}
          <code>await nextTick()</code> before reading the updated DOM.
        </p>
        <p>
          <code>'use bingox'</code> Add this directive to a component or file to track local object
          and array literals, infer simple calculations and reuse rows in keyed array maps. Try the
          Cart example and compare the source with its compiled output.
        </p>
        <p>
          <code>npm install bingox</code> adds the runtime to an existing project for explicit
          signals and effects. The starter above includes the compiler for JSX.
        </p>
        <a href="#/">Back to examples →</a>
      </article>
    </main>
  )
}
