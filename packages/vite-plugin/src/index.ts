import type { Plugin } from 'vite'
import { compile, toDiagnostic } from '@bingox/compiler'
import { hotId, hotSource } from './hot.js'

/** Run before Vite's TS transform. Preserve raw imports for source viewers. */
export default function bingo(
  options: {
    automatic?: boolean
    /** Set to false to keep 1.0 setup snapshots for destructured component props. */
    reactiveProps?: boolean
    hot?: boolean
    server?: boolean
    hydrate?: boolean | ((filename: string) => boolean)
    debug?: boolean | ((filename: string) => boolean)
  } = {},
): Plugin {
  let hot = false
  let dev = false
  let projectRoot = ''
  return {
    configResolved(config) {
      projectRoot = config.root ? config.root.replaceAll('\\', '/').replace(/\/$/, '') + '/' : ''
      dev = config.command === 'serve' && !config.isProduction && config.mode !== 'test'
      hot = dev && options.hot === true && config.server.hmr !== false
    },
    name: 'bingo:jsx',
    enforce: 'pre',
    resolveId(id) {
      if (hot && id === hotId) return '\0' + hotId
    },
    load(id) {
      if (hot && id === '\0' + hotId) return hotSource
    },
    transform(source, id, context) {
      const [filename, query = ''] = id.split('?')
      if (
        !/\.[jt]sx$/.test(filename) ||
        filename.includes('/node_modules/') ||
        /(?:^|&)(raw|url|worker|sharedworker)(?:&|$)/.test(query)
      )
        return null
      const compiled = new URLSearchParams(query).has('compiled')
      let output
      try {
        // Draft identifiers must survive relocation and distinguish sibling packages.
        const moduleName =
          projectRoot && filename.startsWith(projectRoot)
            ? filename.slice(projectRoot.length)
            : filename
        output = compile(source, {
          filename: moduleName,
          automatic: options.automatic,
          reactiveProps: options.reactiveProps,
          debug:
            dev &&
            !context?.ssr &&
            !compiled &&
            (typeof options.debug === 'function'
              ? options.debug(filename)
              : options.debug === true),
          server: options.server === true && context?.ssr === true && !compiled,
          hydrate:
            !context?.ssr &&
            !compiled &&
            (typeof options.hydrate === 'function'
              ? options.hydrate(filename)
              : options.hydrate === true),
          hot: hot && !context?.ssr && !compiled,
          hotRuntime: hotId,
        })
        if (output.map && moduleName !== filename)
          output.map.sources = output.map.sources.map((source) =>
            source === moduleName ? filename : source,
          )
      } catch (error) {
        const d = toDiagnostic(error, filename)
        this.error(
          { message: '[' + d.code + '] ' + d.message + '\n' + d.hint },
          d.line === undefined ? undefined : { line: d.line, column: d.column ?? 0 },
        )
      }
      if (compiled) return { code: 'export default ' + JSON.stringify(output.code), map: null }
      return output
    },
  }
}
