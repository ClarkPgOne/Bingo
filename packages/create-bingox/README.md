# Create a BingoX app

Use Node.js 22.18 or newer and a new lowercase folder name.

```sh
npm create bingox@1.1.0 my-app
cd my-app
npm install
npm run dev
```

Edit `src/main.tsx`. Run `npm run build` to check the types and create a production bundle in `dist/`.

The template includes a versioned copy of the BingoX runtime, router, store and Vite plugin. Keep the `vendor/` folder with your source. The project uses local dependencies for those packages and downloads its build tools during installation.

[Guide](https://github.com/ClarkPgOne/bingox/blob/main/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/main/LICENSE)
