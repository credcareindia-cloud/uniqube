import type { ReactNode } from 'react'
import clsx from 'clsx'
import { openSettings, settingsFieldFor } from '../lib/settingsDialog'
import { useAutoRun } from '../lib/autoRun'
import { useAppStore } from '../store'

export function EngineHead({ title, facts, children }: { title: string; facts: string[]; children?: ReactNode }) {
  return (
    <header className="agents-chat__head mep__head">
      <div>
        <h2>{title}</h2>
        <span>{facts.join(' · ')}</span>
      </div>
      {children ? <div className="mep__actions">{children}</div> : null}
    </header>
  )
}

export function EngineTabs<T extends string>({ tabs, value, onChange }: { tabs: Array<[id: T, label: string]>; value: T; onChange: (id: T) => void }) {
  return (
    <nav className="fe__tabs">
      {tabs.map(([id, label]) => (
        <button key={id} type="button" className={clsx(value === id && 'is-on')} aria-current={value === id ? 'page' : undefined} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
    </nav>
  )
}

export interface Note {
  id: string
  text: string
  serious?: boolean
}

/** What the estimator should know about these figures. The serious ones stay open. */
export function EngineNotes({ notes }: { notes: Note[] }) {
  if (!notes.length) return null
  const serious = notes.filter((note) => note.serious)
  const rest = notes.filter((note) => !note.serious)
  const row = (note: Note) => {
    const field = settingsFieldFor(note.text)
    return (
      <li key={note.id}>
        {note.text}
        {field ? (
          <button type="button" onClick={() => openSettings(field)}>
            Change
          </button>
        ) : null}
      </li>
    )
  }
  return (
    <div className="engine-notes">
      {serious.length ? <ul className="is-serious">{serious.map(row)}</ul> : null}
      {rest.length ? (
        <details>
          <summary>
            {rest.length} {rest.length === 1 ? 'note' : 'notes'} on these figures
          </summary>
          <ul>{rest.map(row)}</ul>
        </details>
      ) : null}
    </div>
  )
}

/** Shown while a page loads, while the first run is going, and before there is a plan. */
export function EngineWait({ title, error, loading }: { title: string; error?: string | null; loading: boolean }) {
  const running = useAutoRun((s) => s.status === 'running')
  const hasPdf = useAppStore((s) => s.documents.length > 0)
  if (error) return <p className="projects__error">{error}</p>
  if (!loading && !running) {
    return (
      <div className="agents-chat agents-chat--soon">
        <h2>{title}</h2>
        <p>{hasPdf ? 'The quantities appear here once a floor plan has been read.' : 'Add the floor plan PDF on the Documents page. The quantities are worked out by themselves.'}</p>
      </div>
    )
  }
  return (
    <div className="fe" aria-busy="true" aria-label={`Loading ${title}`}>
      <div className="fe__body engine-skeleton">
        <div className="fe__plan">
          <span className="engine-skeleton__plan" />
        </div>
        <div className="fe__side">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} style={{ width: `${94 - ((i * 13) % 38)}%` }} />
          ))}
        </div>
      </div>
    </div>
  )
}

export const qtyText = (value: number, unit: string) =>
  `${value.toLocaleString('en-AE', { maximumFractionDigits: unit === 'nr' ? 0 : value < 10 ? 2 : 1 })} ${unit.replace('m2', 'm²').replace('m3', 'm³')}`
