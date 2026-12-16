# Compiler diagnostics

The [starter](getting-started.md#create-an-app) bundles the compiler into its Vite plugin. The direct `@bingox/compiler` imports below are for tooling developed in the [framework workspace](../README.md#run-the-playground).

The compiler throws on the first failure. A build tool or editor can use `toDiagnostic` from `@bingox/compiler` to show a concise message and a repair hint. Use the stable `code` for program logic. Message wording can change.

```ts
import { compile, toDiagnostic } from '@bingox/compiler'

try {
  compile('function Page() { const n = 0; return <input bind:value={n}/> }', {
    filename: 'src/Page.tsx',
  })
} catch (error) {
  const report = toDiagnostic(error)
  console.log(JSON.stringify(report))
  if (report.code === 'BINGO_BINDING') {
    console.log('Use a writable field for a two-way binding.')
  }
}
```

For this example, changing `const n = 0` to `let n = 0` makes the input writable. If the value is display-only, use `value={n}`.

## Report format

Every `CompilerDiagnostic` has a string `code`, a short `message`, a suggested `hint` and a `filename`. Where available, `line` starts at 1 and `column` starts at 0, matching Babel. Both refer to the source construct associated with the error. Add one to the column for a one-based editor display. An optional second argument to `toDiagnostic(error, filename)` overrides the displayed filename.

The original compiler error retains its Babel code, message, stack and source frame. Its `diagnostic` property holds the structured report. Serialize the report alone to omit the stack and frame from logs. The compiler does not apply suggested edits or perform TypeScript type checking.

## Codes

| Code | Suggested repair |
| --- | --- |
| `BINGO_FORM_BINDING` | Use one [extended form binding](forms.md) on a compatible control without a competing value. |
| `BINGO_COMPONENT_BINDING` | Bind a writable target to one model name and remove competing props or update listeners. |
| `BINGO_PROP_BINDING` | Treat props as read-only. Emit an update or use a writable signal. |
| `BINGO_CONTEXT_READ` | Declare a read as `const value = Token.use()` and request updates with `Token.useSetter()` when the provider grants them. |
| `BINGO_COMMUNICATION` | Call `emit` or `expose` in a component with zero or one props parameter. |
| `BINGO_EXPOSE` | Expose one handle directly in the component setup body. |
| `BINGO_BINDING` | Use `bind:value` or `bind:checked` with a component-local `let` or a writable property. |
| `BINGO_DERIVED_BINDING` | Bind the input to writable source state or display the derived value with `value={total}`. |
| `BINGO_DERIVED_WRITE` | Change the inputs of the calculation instead of assigning to its result. |
| `BINGO_DESTRUCTURE` | Destructure into temporary names, then assign to reactive variables individually. |
| `BINGO_SPREAD` | Replace JSX spread attributes with explicit attributes. |
| `BINGO_ATTRIBUTE` | Supply a value for an empty attribute expression. |
| `BINGO_EVENT` | Pass a callback in braces to a camelCase event such as `onClick`. |
| `BINGO_REF` | Pass a callback such as `ref={captureNode}`. |
| `BINGO_TAG` | Use a supported tag or component name. |
| `BINGO_CHILD` | Render child expressions in braces without a JSX spread. |
| `BINGO_SYNTAX` | Check the parser location, matching JSX tags and delimiters. |
| `BINGO_COMPILE` | Inspect the underlying compiler error and plugin configuration. |

These codes cover compilation. A runtime exception from a component, a failed request or an asynchronous effect is outside this API.

## Describe component exports

Use `describeComponents` in editors, documentation generators or coding assistants. It parses a JSX or TSX source string without evaluating the module, following imports or loading Babel configuration.

```ts
import { describeComponents } from '@bingox/compiler'

const source = `export function Badge(p: { name: string, count?: number }) {
  return <strong>{p.name} {p.count}</strong>
}`
const [badge] = describeComponents(source, { filename: 'Badge.tsx' })
console.log(badge.exportName, badge.props)
```

The result is an array in export order. Each entry has `name`, `exportName`, `filename`, `line`, `column` and `props`. Coordinates use the same convention as diagnostics. Each prop has a name, its TypeScript type as source text and a `required` flag. Here `name` is required and `count` is optional.

Discovery covers local synchronous JSX functions, capitalized named exports, aliases and default exports. Inline object types and simple local interfaces and type aliases are supported. An empty array means no declared parameters or properties. A `null` contract means the tool could not resolve the props locally, for example when the type is imported, inherited or generic. Parser failures use the same diagnostic format as compilation.

### Project-wide prop types

When you already have a TypeScript project, pass its program and matching TypeScript module to resolve imported types, inherited properties and generic instantiations. The compiler has an optional TypeScript peer dependency. The default source-only path does not load it.

```ts
import * as ts from 'typescript'
import { describeComponents } from '@bingox/compiler'

const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
if (config.error) throw new Error('Cannot read tsconfig.json')
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd())
const program = ts.createProgram(parsed.fileNames, parsed.options)
const file = program.getSourceFile('src/Card.tsx')
if (!file) throw new Error('Card.tsx is missing from the project')
const cards = describeComponents(file.text, {
  filename: file.fileName,
  project: { ts, program },
})
```

Reuse the same program for multiple files. An absent file or a stale source string raises a diagnostic. The project path prints each prop's type using the checker, so optional values can include `undefined` under strict null checks. A union of prop shapes, a free type parameter or an index signature produces `null`. Check the project's own TypeScript diagnostics before consuming the metadata. Discovery still covers only JSX functions defined and exported by the supplied file.
