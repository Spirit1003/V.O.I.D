import type { Api, SourceState, Spent } from '../../shared/types.ts'

/** One job done by one service, as it happened during this look. */
export interface Job extends Api {
  state: SourceState
  detail?: string
  /** Milliseconds from the start of the look. */
  started: number
  /** How long it took, once it is over. */
  took?: number
  /** Set for AI models only. */
  spent?: Spent
}

export interface Service { name: string; gives: string[]; state: SourceState; detail?: string; took?: number }

/** A job that starts again keeps its place in the list. */
export function trackJob(jobs: Job[], event: Partial<Api> & Pick<Api, 'id' | 'name'> & { state: SourceState; detail?: string; spent?: Spent; ms: number }): Job[] {
  const { id, name, gives = '', state, detail, spent, ms } = event
  const before = jobs.find((j) => j.id === id)
  const started = state === 'working' || !before ? ms : before.started
  const job: Job = { id, name, gives: gives || before?.gives || '', state, detail, started, took: state === 'working' ? undefined : ms - started, spent: spent ?? before?.spent }
  return before ? jobs.map((j) => (j === before ? job : j)) : [...jobs, job]
}

/** What the look cost: calls to a model, and the tokens they reported. The databases are free. */
export function costOf(jobs: Job[]) {
  const calls = jobs.filter((j) => j.id.startsWith('ai-') && j.state !== 'working')
  const sum = (side: keyof Spent) => calls.reduce((n, j) => n + (j.spent?.[side] ?? 0), 0)
  return { calls: calls.length, in: sum('in'), out: sum('out') }
}

const URGENCY: SourceState[] = ['failed', 'partial', 'working', 'ok', 'empty']

/** One line per service, with trouble first. A failed job is never hidden behind another one that worked. */
export function servicesOf(jobs: Job[]): Service[] {
  const byName = new Map<string, Job[]>()
  for (const j of jobs) byName.set(j.name, [...(byName.get(j.name) ?? []), j])
  return [...byName].map(([name, own]): Service => {
    const has = (state: SourceState) => own.some((j) => j.state === state)
    const trouble = own.find((j) => j.state === 'failed') ?? own.find((j) => j.state === 'partial')
    const state = has('working') ? 'working' : trouble ? (own.every((j) => j.state === 'failed') ? 'failed' : 'partial') : has('ok') ? 'ok' : 'empty'
    return {
      name, state, gives: [...new Set(own.map((j) => j.gives).filter(Boolean))],
      detail: trouble?.detail ?? own.find((j) => j.detail)?.detail,
      took: state === 'working' ? undefined : Math.max(...own.map((j) => j.took ?? 0)),
    }
  }).sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state))
}
