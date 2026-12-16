# VS Code snippets

BingoX Snippets inserts complete examples into JSX and TSX files. The extension contributes only snippets. It has no activation script, language server, network access or automatic project edits. It does not install the BingoX framework, change TypeScript settings or provide diagnostics.

## Install locally

Build the local package from the workspace root with Node.js and Python 3 available.

```sh
npm run build:editor
```

In VS Code, open the Extensions view and choose **Install from VSIX…** from the menu. Pick the versioned file in `dist/editor/`. The package is a local, unsigned build. It is not published to a marketplace.

For project-only snippets, skip the extension and copy `dist/editor/bingox.code-snippets` to `.vscode/bingox.code-snippets` in your application. Use one installation method to avoid duplicate suggestions. Remove that file or uninstall the extension to remove its suggestions.

## Insert an example

Open an empty file in **JavaScript React** or **TypeScript React** language mode. Run **Insert Snippet** from the Command Palette and choose a BingoX example. You can also type a prefix and invoke completions. Press Tab to move between fields. Keep component names capitalized. The snippets include imports where needed, so merge existing imports when inserting them into an existing module.

| Prefix       | Example                                                |
| ------------ | ------------------------------------------------------ |
| `bg-counter` | [Local state](guide.md) and a button                   |
| `bg-list`    | [Automatic state](automatic.md) and keyed rows         |
| `bg-derived` | A derived calculation and a numeric input              |
| `bg-form`    | [Committed text and multiple selection](forms.md)      |
| `bg-router`  | [Hash routing](router.md) with a path parameter        |
| `bg-ssr`     | [Server entry](server.md) for a server-compiled module |
| `bg-cleanup` | Browser timer cleanup on component disposal            |

Use the client examples with the BingoX Vite plugin. Mount the exported component from your application entry. Run `npm run test:editor` to verify the local archive, compare it with the standalone file and compile the default expansions for JSX and TSX. This check does not launch VS Code.
