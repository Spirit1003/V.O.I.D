import { useEffect } from 'react'
import type { Archetype } from '../intel/archetypes.ts'

/** Whom to look as. Switching rearranges what is already known, so it is instant and costs nothing. */
export function ModeBar({ all, current, onChange }: { all: Archetype[]; current: string; onChange: (id: string) => void }) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.ctrlKey || e.metaKey || e.altKey) return
      const chosen = all[Number(e.key) - 1]
      if (chosen) onChange(chosen.id)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [all, onChange])
  return (
    <div className={`modes ${all.length > 5 ? 'many' : ''}`} data-ui role="group" aria-label="Look as">
      {all.map(({ id, name, aim, description }, i) => (
        <button key={id} type="button" aria-pressed={id === current} title={`${description || name} (${i + 1})`} onClick={() => onChange(id)}>
          <b>{name}</b><span>{aim}</span>
        </button>
      ))}
    </div>
  )
}
