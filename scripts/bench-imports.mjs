// Frozen compilers recognize their original import names when specializing JSX.
// Only adapt package specifiers. The benchmark data stays identical.
export function legacyImports(source) {
  const imports = /^([ \t]*import\s+[^;'"\x60]+?\s+from\s+)(['"])(bingox|@bingox\/[\w-]+)\2/gm
  return source.replace(imports, (_, prefix, quote, name) => {
    const legacy = name === 'bingox' ? '@bingo/core' : name.replace('@bingox/', '@bingo/')
    return prefix + quote + legacy + quote
  })
}
