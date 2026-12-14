// Only opt-in server renders emit these comments. Encode UTF-16 code units
// rather than code points so lone surrogates, NUL and comment delimiters are safe.
export const listStart = 'b:list'
export const listEnd = 'b:/list'
export const rowStart = 'b:row:'
export const rowEnd = 'b:/row'

export function rowKey(key: PropertyKey) {
  if (typeof key !== 'number' && typeof key !== 'string') return 'x'
  const value = String(key)
  let result = typeof key === 'number' ? 'n' : 's'
  for (let i = 0; i < value.length; i++) {
    result += value.charCodeAt(i).toString(16).padStart(4, '0')
  }
  return result
}
