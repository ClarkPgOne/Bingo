import type { Plugin } from 'vite'
import { compile } from '@bingo/compiler'

/** Run before Vite's TS transform. Preserve raw imports for source viewers. */
export default function bingo(): Plugin {
  return {
    name: 'bingo:jsx',
    enforce: 'pre',
    transform(source, id) {
      const [filename, query = ''] = id.split('?')
      if (
        !/\.[jt]sx$/.test(filename) ||
        filename.includes('/node_modules/') ||
        /(?:^|&)(raw|url|worker|sharedworker)(?:&|$)/.test(query)
      )
        return null
      const output = compile(source, { filename })
      if (new URLSearchParams(query).has('compiled'))
        return { code: 'export default ' + JSON.stringify(output.code), map: null }
      return output
    },
  }
}
