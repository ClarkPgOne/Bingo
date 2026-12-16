# Changelog

## [BingoX 1.1.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0)

BingoX 1.1.0 ships a TypeScript runtime and a Vite starter. Use Node.js 22.18 or newer.

### What changed

- Import the runtime from `bingox`. The `create-bingox` starter includes the JSX compiler, router, store and Vite plugin.
- The compiler specializes recursive views, shares compatible subscriptions and recognizes more calculations in automatic mode.
- Nested routes support asynchronous guards. Hot updates preserve compatible keyed component state.
- Server rendering supports nested asynchronous children and opt-in event replay.
- The playground keeps navigation on screen at narrow widths. CI checks seven mobile widths and compares production builds on three browser engines.

### Create an app

Download `create-bingox-1.1.0.tgz` from the [release assets](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0). In the download directory, run these commands in Bash or Zsh.

```sh
npm exec --yes --package="$PWD/create-bingox-1.1.0.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

For an existing application that uses explicit signals, download the runtime and run `npm install ./bingox-1.1.0.tgz`. To verify both downloads, place both archives and `SHA256SUMS` in one directory and run `shasum -a 256 -c SHA256SUMS`.

### Upgrading from Bingo

The original Bingo 1.1.0 source is preserved at [`bingo-v1.1.0`](https://github.com/ClarkPgOne/bingox/tree/bingo-v1.1.0). If your checkout still points `v1.1.0` at `5331c59`, use a fresh checkout of [BingoX v1.1.0](https://github.com/ClarkPgOne/bingox/tree/v1.1.0). Update imports from `@bingo/core` to `bingox` and regenerate the starter so the vendored packages match.

Read the [release guide](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/release.md) for compatibility notes, benchmark results and known limitations.

## [Bingo 1.0.0](https://github.com/ClarkPgOne/bingox/tree/v1.0.0)

The first stable version shipped the JSX compiler, reactive runtime, developer tools and portable local packages. See the [original guide](https://github.com/ClarkPgOne/bingox/blob/v1.0.0/docs/release.md).
