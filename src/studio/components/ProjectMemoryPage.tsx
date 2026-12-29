import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Download, Paperclip, Pin, PinOff, Trash2 } from 'lucide-react'
import clsx from 'clsx'
import {
  ATTACHMENT_CATEGORY_LABEL,
  MEMORY_KIND_LABEL,
  addMemory,
  deleteAttachment,
  fileSize,
  listActivity,
  listAttachments,
  listMemory,
  openAttachment,
  timeAgo,
  updateMemory,
  uploadAttachment,
  type ActivityItem,
  type Attachment,
  type AttachmentCategory,
  type Importance,
  type MemoryItem,
  type MemoryKind,
} from '../lib/workspaceRecords'
import { useAppStore } from '../store'

const NOTE_KINDS: MemoryKind[] = ['decision', 'fact', 'assumption', 'risk', 'client_input', 'instruction']
const REFRESH_MS = 20_000

function Skeleton({ rows }: { rows: number }) {
  return (
    <div className="pm-skeleton" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} />
      ))}
    </div>
  )
}

function Byline({ author, via, at }: { author: string; via: 'app' | 'mcp'; at: string }) {
  return (
    <span className="pm-byline">
      {via === 'mcp' && <b className="pm-ai">AI</b>}
      {author} · {timeAgo(at)}
    </span>
  )
}

function QuestionCard({ item, onAnswer }: { item: MemoryItem; onAnswer: (answer: string) => Promise<void> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <li className={clsx('pm-card', 'pm-card--question', (item.importance === 'high' || item.importance === 'critical') && 'is-urgent')}>
      <div className="pm-card__head">
        <strong>{item.title}</strong>
        {item.importance !== 'normal' && <span className={`pm-chip pm-chip--${item.importance}`}>{item.importance}</span>}
      </div>
      {item.body && <p className="pm-card__body">{item.body}</p>}
      <Byline author={item.author} via={item.via} at={item.createdAt} />
      <form
        className="pm-answer"
        onSubmit={(event) => {
          event.preventDefault()
          if (!text.trim()) return
          setBusy(true)
          void onAnswer(text.trim()).finally(() => setBusy(false))
        }}
      >
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Answer for the team and the agents" aria-label={`Answer: ${item.title}`} />
        <button type="submit" className="os-btn os-btn--primary" disabled={busy || !text.trim()}>
          {busy ? 'Saving…' : 'Answer'}
        </button>
      </form>
    </li>
  )
}

export function ProjectMemoryPage({ projectId }: { projectId: string }) {
  const [memory, setMemory] = useState<MemoryItem[] | null>(null)
  const [files, setFiles] = useState<Attachment[] | null>(null)
  const [activity, setActivity] = useState<ActivityItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<MemoryKind | 'all'>('all')
  const [draft, setDraft] = useState<{ kind: MemoryKind; title: string; body: string; importance: Importance; pinned: boolean }>({
    kind: 'decision',
    title: '',
    body: '',
    importance: 'normal',
    pinned: false,
  })
  const [adding, setAdding] = useState(false)
  const [upload, setUpload] = useState<{ file: File | null; category: AttachmentCategory; remarks: string }>({ file: null, category: 'supplier_quote', remarks: '' })
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    try {
      const [m, f, a] = await Promise.all([listMemory(projectId), listAttachments(projectId), listActivity(projectId, 60)])
      setMemory(m)
      setFiles(f)
      setActivity(a)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load project memory')
    }
  }, [projectId])

  useEffect(() => {
    setMemory(null)
    setFiles(null)
    setActivity(null)
    void load()
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load()
    }, REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [load])

  const questions = useMemo(() => (memory ?? []).filter((m) => m.kind === 'question' && m.status === 'open'), [memory])
  const projectContext = useAppStore((s) => s.projectContext)
  const documents = useAppStore((s) => s.documents)
  const unresolved = useMemo(() => {
    const items: string[] = []
    if (!projectContext.client.trim()) items.push('Client is not entered. This is still open; no decision has been recorded.')
    if (!projectContext.commercials.commercialsReviewedAt) items.push('Commercial method and percentages are still provisional. Review them in Settings; this page does not treat them as decided.')
    if (!documents.some((doc) => doc.status === 'ready')) items.push('No drawing has been read in this estimate yet. A text brief is not a measured takeoff.')
    const floorsGfa = projectContext.floors.reduce((sum, floor) => sum + (floor.areaM2 ?? 0), 0)
    if (!(floorsGfa > 0) && (projectContext.measured?.footprintM2 ?? 0) > 0) items.push('Floor areas are not typed. A measured footprint exists and still needs confirmation before it is treated as stated GFA.')
    return items
  }, [projectContext, documents])
  const answered = useMemo(() => (memory ?? []).filter((m) => m.kind === 'question' && m.status === 'resolved'), [memory])
  const notes = useMemo(
    () => (memory ?? []).filter((m) => m.kind !== 'question' && (filter === 'all' || m.kind === filter)),
    [memory, filter],
  )

  const patch = async (item: MemoryItem, change: Parameters<typeof updateMemory>[2]) => {
    try {
      const next = await updateMemory(projectId, item.id, change)
      setMemory((list) => (list ?? []).map((m) => (m.id === item.id ? next : m)).filter((m) => !m.archived))
      void listActivity(projectId, 60).then(setActivity).catch(() => undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save')
    }
  }

  return (
    <div className="uq-page pm">
      <div className="pm-head">
        <div>
          <h1>Project memory</h1>
          <p>
            What the team and connected AI agents know about this project. Agents read it before they advise, and leave questions here when only
            the team can decide.
          </p>
        </div>
        {questions.length > 0 && <span className="pm-count">{questions.length} open question{questions.length === 1 ? '' : 's'}</span>}
      </div>
      {error && <p className="projects__error">{error}</p>}

      <div className="pm-grid">
        <div className="pm-col">
          <section className="pm-panel pm-panel--questions" aria-labelledby="pm-questions">
            <h2 id="pm-questions">Questions for the team</h2>
            {unresolved.length ? (
              <ul className="pm-list">
                {unresolved.map((text) => (
                  <li key={text} className="pm-card pm-card--question">
                    <strong>Still unresolved on this estimate</strong>
                    <p className="pm-card__body">{text}</p>
                  </li>
                ))}
              </ul>
            ) : null}
            {memory == null ? (
              <Skeleton rows={2} />
            ) : questions.length === 0 ? (
              <p className="pm-empty">No open questions recorded. Unresolved estimate items above are not decisions.</p>
            ) : (
              <ul className="pm-list">
                {questions.map((item) => (
                  <QuestionCard key={item.id} item={item} onAnswer={(answer) => patch(item, { answer })} />
                ))}
              </ul>
            )}
            {answered.length > 0 && (
              <details className="pm-answered">
                <summary>{answered.length} answered</summary>
                <ul className="pm-list">
                  {answered.map((item) => (
                    <li key={item.id} className="pm-card">
                      <strong>{item.title}</strong>
                      <p className="pm-card__body">{item.answer}</p>
                      <span className="pm-byline">
                        Answered by {item.answeredBy} · {item.answeredAt ? timeAgo(item.answeredAt) : ''}
                      </span>
                      <div className="pm-card__actions">
                        <button type="button" className="os-btn" onClick={() => void patch(item, { status: 'open' })}>
                          Reopen
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>

          <section className="pm-panel pm-panel--memory" aria-labelledby="pm-memory">
            <h2 id="pm-memory">Notes</h2>
            <div className="pm-filters" role="group" aria-label="Filter notes">
              {(['all', ...NOTE_KINDS] as const).map((kind) => (
                <button key={kind} type="button" className={clsx('pm-filter', filter === kind && 'is-on')} onClick={() => setFilter(kind)}>
                  {kind === 'all' ? 'All' : MEMORY_KIND_LABEL[kind]}
                </button>
              ))}
            </div>
            <form
              className="pm-add"
              onSubmit={(event) => {
                event.preventDefault()
                if (!draft.title.trim()) return
                setAdding(true)
                void addMemory(projectId, { ...draft, title: draft.title.trim(), body: draft.body.trim() })
                  .then((item) => {
                    setMemory((list) => [item, ...(list ?? [])])
                    setDraft((d) => ({ ...d, title: '', body: '', pinned: false, importance: 'normal' }))
                    void listActivity(projectId, 60).then(setActivity).catch(() => undefined)
                  })
                  .catch((e) => setError(e instanceof Error ? e.message : 'Could not save'))
                  .finally(() => setAdding(false))
              }}
            >
              <div className="pm-add__row">
                <select value={draft.kind} onChange={(e) => setDraft((d) => ({ ...d, kind: e.target.value as MemoryKind }))} aria-label="Kind">
                  {NOTE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {MEMORY_KIND_LABEL[kind]}
                    </option>
                  ))}
                </select>
                <input value={draft.title} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} placeholder="What should everyone remember?" aria-label="Title" maxLength={200} />
              </div>
              <textarea value={draft.body} onChange={(e) => setDraft((d) => ({ ...d, body: e.target.value }))} rows={2} placeholder="Detail and source (optional)" aria-label="Detail" />
              <div className="pm-add__row">
                <select value={draft.importance} onChange={(e) => setDraft((d) => ({ ...d, importance: e.target.value as Importance }))} aria-label="Importance">
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
                <label className="pm-check">
                  <input type="checkbox" checked={draft.pinned} onChange={(e) => setDraft((d) => ({ ...d, pinned: e.target.checked }))} /> Pin
                </label>
                <button type="submit" className="os-btn os-btn--primary" disabled={adding || !draft.title.trim()}>
                  {adding ? 'Saving…' : 'Save note'}
                </button>
              </div>
            </form>
            {memory == null ? (
              <Skeleton rows={4} />
            ) : notes.length === 0 ? (
              <p className="pm-empty">Nothing recorded yet.</p>
            ) : (
              <ul className="pm-list">
                {notes.map((item) => (
                  <li key={item.id} className={clsx('pm-card', item.pinned && 'is-pinned')}>
                    <div className="pm-card__head">
                      <span className={`pm-chip pm-chip--kind`}>{MEMORY_KIND_LABEL[item.kind]}</span>
                      {item.importance !== 'normal' && <span className={`pm-chip pm-chip--${item.importance}`}>{item.importance}</span>}
                      <strong>{item.title}</strong>
                    </div>
                    {item.body && <p className="pm-card__body">{item.body}</p>}
                    <div className="pm-card__foot">
                      <Byline author={item.author} via={item.via} at={item.createdAt} />
                      <div className="pm-card__actions">
                        <button type="button" className="pm-icon" title={item.pinned ? 'Unpin' : 'Pin'} aria-label={item.pinned ? 'Unpin' : 'Pin'} onClick={() => void patch(item, { pinned: !item.pinned })}>
                          {item.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                        </button>
                        <button type="button" className="pm-icon" title="Archive" aria-label="Archive" onClick={() => void patch(item, { archived: true })}>
                          <Archive size={14} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <div className="pm-col">
          <section className="pm-panel pm-panel--files" aria-labelledby="pm-files">
            <h2 id="pm-files">Files with remarks</h2>
            <form
              className="pm-upload"
              onSubmit={(event) => {
                event.preventDefault()
                if (!upload.file || !upload.remarks.trim()) return
                setUploading(true)
                void uploadAttachment(projectId, upload.file, upload.category, upload.remarks.trim())
                  .then((file) => {
                    setFiles((list) => [file, ...(list ?? [])])
                    setUpload((u) => ({ ...u, file: null, remarks: '' }))
                    if (fileInput.current) fileInput.current.value = ''
                  })
                  .catch((e) => setError(e instanceof Error ? e.message : 'Could not store the file'))
                  .finally(() => setUploading(false))
              }}
            >
              <label className="pm-file">
                <Paperclip size={14} />
                <span>{upload.file ? upload.file.name : 'Choose a file'}</span>
                <input ref={fileInput} type="file" onChange={(e) => setUpload((u) => ({ ...u, file: e.target.files?.[0] ?? null }))} />
              </label>
              <select value={upload.category} onChange={(e) => setUpload((u) => ({ ...u, category: e.target.value as AttachmentCategory }))} aria-label="Category">
                {(Object.keys(ATTACHMENT_CATEGORY_LABEL) as AttachmentCategory[]).map((key) => (
                  <option key={key} value={key}>
                    {ATTACHMENT_CATEGORY_LABEL[key]}
                  </option>
                ))}
              </select>
              <input value={upload.remarks} onChange={(e) => setUpload((u) => ({ ...u, remarks: e.target.value }))} placeholder="Remarks: what it is and why it matters" aria-label="Remarks" />
              <button type="submit" className="os-btn os-btn--primary" disabled={uploading || !upload.file || !upload.remarks.trim()}>
                {uploading ? 'Storing…' : 'Store'}
              </button>
            </form>
            {files == null ? (
              <Skeleton rows={2} />
            ) : files.length === 0 ? (
              <p className="pm-empty">No files kept yet. Supplier quotes and calculations from agents appear here.</p>
            ) : (
              <ul className="pm-list">
                {files.map((file) => (
                  <li key={file.id} className="pm-card pm-card--file">
                    <div className="pm-card__head">
                      <span className="pm-chip pm-chip--kind">{ATTACHMENT_CATEGORY_LABEL[file.category] ?? file.category}</span>
                      <strong className="pm-file__name">{file.name}</strong>
                      <span className="pm-muted">{fileSize(file.size)}</span>
                    </div>
                    {file.remarks && <p className="pm-card__body">{file.remarks}</p>}
                    <div className="pm-card__foot">
                      <Byline author={file.author} via={file.via} at={file.createdAt} />
                      <div className="pm-card__actions">
                        <button type="button" className="pm-icon" title="Download" aria-label={`Download ${file.name}`} onClick={() => void openAttachment(projectId, file).catch((e) => setError(e.message))}>
                          <Download size={14} />
                        </button>
                        <button
                          type="button"
                          className="pm-icon"
                          title="Delete"
                          aria-label={`Delete ${file.name}`}
                          onClick={() => {
                            if (!window.confirm(`Delete ${file.name}?`)) return
                            void deleteAttachment(projectId, file.id)
                              .then(() => setFiles((list) => (list ?? []).filter((f) => f.id !== file.id)))
                              .catch((e) => setError(e instanceof Error ? e.message : 'Could not delete'))
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="pm-panel pm-panel--activity" aria-labelledby="pm-activity">
            <h2 id="pm-activity">Activity</h2>
            {activity == null ? (
              <Skeleton rows={5} />
            ) : activity.length === 0 ? (
              <p className="pm-empty">No changes recorded yet.</p>
            ) : (
              <ol className="pm-activity">
                {activity.map((item) => (
                  <li key={item.id}>
                    <span className="pm-activity__text">
                      {item.via === 'mcp' && <b className="pm-ai">AI</b>}
                      {item.summary}
                    </span>
                    <span className="pm-muted">
                      {item.actor} · {timeAgo(item.at)}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
