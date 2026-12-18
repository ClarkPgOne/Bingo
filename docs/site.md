# Documentation site

From the [framework repository](../README.md#run-the-playground), build a static copy of the README, the guides in `docs/`, the contribution and security policies, and the interactive playground.

```sh
npm run build:site
npm run preview:site
```

Visit [the local preview](http://127.0.0.1:5177/). The documentation pages work without JavaScript. The bundled playground uses JavaScript and the matching candidate runtime. Try the [Quote demo](interactive-state.md) to edit and restore an order. The site and playground use local assets, system fonts and relative URLs. The build includes the [MIT license](../LICENSE). Source links open GitHub and require network access.

## Deployment

Publish only the contents of `dist/site/` on any static host, including a GitHub Pages project path. Enable directory indexes for both the site and `playground/`. No history fallback or application server is required. Building locally does not publish the site.

## Authoring and checks

Use lowercase file names with hyphens, a level-one heading and relative Markdown links to existing guides. New guides join the Project navigation unless assigned to a group in [the site builder](../scripts/site.mjs). The builder escapes raw HTML, preserves text alternatives for images and renders a limited set of Markdown elements. It rejects unsupported URL schemes.

Run `npm run test:site` to rebuild, check internal links and section anchors, and exercise the documentation and playground in Chromium under a nested path.
