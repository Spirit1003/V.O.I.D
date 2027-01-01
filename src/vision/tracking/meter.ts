import type { Effort } from './policy.ts'

const KEPT = 240

/** Measures what following things costs, on the computer it runs on. Read it in the console with `voidMetrics()`. */
export class Meter {
  effort: Effort = 'balanced'
  #series: Record<string, number[]> = {}
  #counts: Record<string, number> = {}

  add(name: string, value: number) {
    const s = (this.#series[name] ??= [])
    s.push(value)
    if (s.length > KEPT) s.shift()
  }
  count(name: string, by = 1) { this.#counts[name] = (this.#counts[name] ?? 0) + by }

  read() {
    const round = (v: number) => Math.round(v * 10) / 10
    const times = Object.fromEntries(Object.entries(this.#series).map(([name, values]) => {
      const v = [...values].sort((a, b) => a - b)
      return [name, { typical: round(v[v.length >> 1]), slow: round(v[Math.floor(v.length * 0.95)]), n: v.length }]
    }))
    const { usedJSHeapSize } = (performance as { memory?: { usedJSHeapSize: number } }).memory ?? {}
    return { effort: this.effort, ...times, ...this.#counts, heapMB: usedJSHeapSize ? Math.round(usedJSHeapSize / 1e6) : null }
  }
  reset() {
    this.#series = {}
    this.#counts = {}
  }
}
