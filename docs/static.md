# Static generation

Run the following commands from the [framework repository](../README.md#run-the-playground) to build the Paper Trail product example for a static host. The build renders all three covers in advance. Each link opens a complete HTML page even with JavaScript disabled. With JavaScript enabled the quantity calculator activates when it scrolls into view.

```sh
npm run build:static
npm run preview:static
```

Visit [the local preview](http://127.0.0.1:5176/). The preview serves the generated output in multi-page mode and returns a 404 for unknown files. It needs no request-time renderer.

## Deploy the generated site

Copy only the contents of `examples/server/dist/static/` to the public directory of a static host.

| File         | Content                                                           |
| ------------ | ----------------------------------------------------------------- |
| `index.html` | Moss green                                                        |
| `clay.html`  | Burnt clay                                                        |
| `ink.html`   | Midnight ink                                                      |
| `assets/`    | Hashed styles, the page loader and the deferred calculator module |

Serve the files over HTTP or HTTPS with the appropriate JavaScript and CSS content types. Configure `index.html` as the directory index. Relative URLs work both at the domain root and under a directory such as `/catalog/`. Keep the trailing slash on directory URLs. Rebuild after content changes and deploy the HTML and assets together. No server bundle, source files or Vite manifest are needed on the host.

## Add a page

Add a cover with an ID, filename and display name to `finishes` in [the server entry](../examples/server/src/entry-server.tsx). Both the static page list and the cover links use that data. Give every page a unique lowercase filename made from letters, numbers and interior hyphens followed by `.html`. Keep exactly one `index.html`. The [generator](../examples/server/static.mjs) validates every name before writing pages. It joins the escaped HTML sections from the same stream used by [request-time rendering](server.md) and places them into the built page shell. Request-time pages continue using the `finish` query parameter.

## Verify a build

```sh
npm run test:static
node scripts/static-smoke.mjs --all
```

The first command builds and checks Chromium. The second reuses the build and exercises Chromium, Firefox and WebKit. The checks mount the generated site under `/catalog/`, navigate every cover with scripts disabled, verify missing files return 404 and confirm the calculator loads once and reuses the original output element.
