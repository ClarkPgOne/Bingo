# Changelog

## [BingoX 1.0.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0)

BingoX 1.0.0 is the first stable release under the new version scheme. It includes a TypeScript UI runtime, a JSX compiler and a Vite starter. Use Node.js 22.18 or newer.

### Highlights

- Write component state with `let` or use explicit signals. The compiler generates targeted DOM updates.
- Render keyed lists and recursive views, bind forms and preserve compatible state during hot updates.
- Build nested routes with asynchronous guards and render asynchronous components on the server with opt-in event replay.
- Use `bingox` for the runtime or `create-bingox` for a project with the compiler, router, store and Vite plugin.

### Create an app

Create a TypeScript app with the [npm starter](https://www.npmjs.com/package/create-bingox/v/1.0.0).

```sh
npm create bingox@1.0.0 my-app
cd my-app
npm install
npm run dev
```

Use `npm install bingox@1.0.0` for the [standalone runtime](https://www.npmjs.com/package/bingox/v/1.0.0). The [release guide](docs/release.md#github-release-assets) also covers installing and verifying the GitHub downloads.

### Earlier checkouts

The `v1.0.0` tag now points to BingoX. If your local copy still points to the earlier Bingo build at `5bedd36`, use a fresh checkout. Replace `@bingo/core` imports with `bingox` and regenerate the starter to keep the bundled packages in sync.

See the [release guide](https://github.com/ClarkPgOne/bingox/blob/v1.0.0/docs/release.md) for compatibility notes, performance measurements and known limits.
