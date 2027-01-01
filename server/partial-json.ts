/**
 * Best-effort parse of JSON that is still being streamed.
 * Returns the longest prefix that forms a valid document, or undefined.
 * The last array element or property may be missing, never wrong.
 */
export function parsePartial(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // Still streaming.
  }
  const stack: string[] = []
  const cuts: { at: number; close: string }[] = []
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{' || c === '[') {
      stack.push(c === '{' ? '}' : ']')
      cuts.push({ at: i + 1, close: closers(stack) })
    } else if (c === '}' || c === ']') {
      stack.pop()
      cuts.push({ at: i + 1, close: closers(stack) })
    } else if (c === ',') cuts.push({ at: i, close: closers(stack) })
  }
  for (let i = cuts.length - 1; i >= 0; i--) {
    try {
      return JSON.parse(text.slice(0, cuts[i].at) + cuts[i].close)
    } catch {
      // Cut further back.
    }
  }
  return undefined
}

const closers = (stack: string[]) => [...stack].reverse().join('')
