import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown, Clock, Copy, ExternalLink, FileText, Loader2, Maximize2, Minimize2, Paperclip, Pencil, Plus, RotateCcw, ShieldCheck, Square, Trash2, X } from 'lucide-react'
import clsx from 'clsx'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from 'ai'
import { apiJson, apiUrl, studioAuthHeaders } from '../lib/api'
import { AI_PAGE_LABEL, noteChange, setAiOpen, showInApp, useAiDock, type AiPage } from '../lib/aiDock'
import { changedIds, cleanSources, detailOf, isWrite, labelOf, pageOf, settingsField } from '../lib/aiTools'
import { syncDryCost } from '../lib/dryCost'
import { DEFAULT_LABOUR_DAY_RATE } from '../lib/labourNorms'
import { flushPersist, pullLatest } from '../lib/projectLibrary'
import { closeSettings } from '../lib/settingsDialog'
import { uploadAttachment } from '../lib/workspaceRecords'
import { useAppStore } from '../store'
import { ChatMarkdown } from './ChatMarkdown'
import { AiMark } from './AiMark'
import { GeometryProposalCard } from './GeometryProposalCard'
import { describeSelection, type GeometryProposal } from '../lib/geometrySelection'

type Engine = 'cloud' | 'local'
type Row = Record<string, any>
type ToolPart = Extract<UIMessage['parts'][number], { toolCallId: string }>

interface ModelInfo {
  id: string
  label: string
  note: string
  engine: Engine
  ready: boolean
  reason: string | null
}

interface ChatInfo {
  id: string
  title: string
  engine: Engine
  model: string
  updatedAt: string
}

interface AttachmentRef {
  documentId: string
  name: string
  mimeType: string
}

interface Session {
  id: string
  /** Set once the chat has messages: it stays on that engine. */
  engine: Engine | null
  messages: UIMessage[]
}

const MODEL_KEY = 'uq-ai-model'
const ASK_KEY = 'uq-ai-ask-only'
const chatKey = (projectId: string) => `uq-ai-chat:${projectId}`

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private window */
  }
}

const freshSession = (): Session => ({ id: crypto.randomUUID(), engine: null, messages: [] })

function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) close()
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, close])
  return ref
}

// ——— replies ———

function reasoningTitle(text: string): string {
  const titles = [...text.matchAll(/\*\*(.+?)\*\*/g)]
  return (titles.at(-1)?.[1] ?? text.trim().split('\n').at(-1) ?? '').slice(0, 140)
}

/** Everything the agent did between two pieces of text, folded to one line. */
function Steps({ parts, live }: { parts: UIMessage['parts']; live: boolean }) {
  const [open, setOpen] = useState(false)
  const tools = parts.filter(isToolUIPart)
  const last = parts.at(-1)
  const failed = tools.filter((part) => part.state === 'output-error').length
  let line = 'Thinking'
  if (live && last && isToolUIPart(last)) {
    const done = last.state.startsWith('output')
    line = [labelOf(getToolName(last), last.input, done), detailOf(getToolName(last), last.input)].filter(Boolean).join(': ')
  } else if (live && last?.type === 'reasoning') {
    line = reasoningTitle(last.text) || 'Thinking'
  } else if (tools.length === 1) {
    line = [labelOf(getToolName(tools[0]), tools[0].input, true), detailOf(getToolName(tools[0]), tools[0].input)].filter(Boolean).join(': ')
  } else if (tools.length) {
    line = `Worked through ${tools.length} steps`
  } else line = 'Thought it through'
  return (
    <div className={clsx('ai-steps', live && 'is-live')}>
      <button type="button" className="ai-steps__head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {live ? <AiMark live size={14} /> : <Check size={14} aria-hidden />}
        <span>{line}</span>
        {!live && failed > 0 && <em>{failed} retried</em>}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <ol className="ai-steps__list">
          {parts.map((part, index) => {
            if (part.type === 'reasoning') {
              const text = part.text.replace(/\*\*/g, '').trim()
              return text ? <li key={index} className="is-thought">{text}</li> : null
            }
            if (!isToolUIPart(part)) return null
            const error = part.state === 'output-error'
            return (
              <li key={part.toolCallId} className={clsx(error && 'is-error')}>
                <strong>{labelOf(getToolName(part), part.input, part.state === 'output-available')}</strong>
                {detailOf(getToolName(part), part.input) && <span>{detailOf(getToolName(part), part.input)}</span>}
                {error && <span>{part.errorText.replace(/line(Id)? "?ai-[\w-]+"?,?/g, 'line').slice(0, 220)}</span>}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

function Question({ part, onAnswer, open }: { part: ToolPart; onAnswer: (text: string) => void; open: boolean }) {
  const input = (part.input ?? {}) as { question?: string; options?: string[] }
  if (!input.question) return null
  return (
    <div className="ai-ask">
      <p>{input.question}</p>
      {open && (
        <div>
          {(input.options ?? []).filter((option) => typeof option === 'string').map((option) => (
            <button key={option} type="button" onClick={() => onAnswer(option)}>
              {option}
            </button>
          ))}
        </div>
      )}
      {open && <span>Or type your own answer below.</span>}
    </div>
  )
}

function GeometryProposals({ parts }: { parts: UIMessage['parts'] }) {
  const proposals = parts.flatMap((part) => {
    if (!isToolUIPart(part) || part.state !== 'output-available' || getToolName(part) !== 'propose_geometry_change') return []
    const output = part.output as GeometryProposal | undefined
    return output?.status === 'proposed' ? [output] : []
  })
  if (!proposals.length) return null
  return (
    <>
      {proposals.map((proposal, index) => (
        <GeometryProposalCard key={`${proposal.selectionKey}-${index}`} proposal={proposal} />
      ))}
    </>
  )
}

/** One card per page the reply changed. Opens that page at the change. */
function Artifacts({ parts }: { parts: UIMessage['parts'] }) {
  const cards = new Map<AiPage, { ids: string[]; count: number }>()
  for (const part of parts) {
    if (!isToolUIPart(part) || part.state !== 'output-available') continue
    const page = pageOf(getToolName(part))
    if (!page) continue
    const card = cards.get(page) ?? { ids: [], count: 0 }
    const ids = changedIds(part.output).filter((id) => !card.ids.includes(id))
    card.ids.push(...ids)
    card.count += page === 'boq' || page === 'dry_cost' ? Math.max(ids.length, getToolName(part).startsWith('remove') ? 1 : 0) : 1
    cards.set(page, card)
  }
  if (!cards.size) return null
  return (
    <div className="ai-cards">
      {[...cards].map(([page, card]) => (
        <button key={page} type="button" className="ai-card" onClick={() => showInApp({ page, itemIds: card.ids }, true)}>
          <FileText size={17} aria-hidden />
          <span>
            <strong>{AI_PAGE_LABEL[page]}</strong>
            <small>{page === 'boq' || page === 'dry_cost' ? `${card.count} ${page === 'boq' ? 'line' : 'row'}${card.count === 1 ? '' : 's'} changed` : page === 'offer' ? 'Draft updated' : 'Details updated'}</small>
          </span>
          <em>Open</em>
        </button>
      ))}
    </div>
  )
}

function Sources({ parts }: { parts: UIMessage['parts'] }) {
  const sources = cleanSources(parts.flatMap((part) => (part.type === 'source-url' ? [{ url: part.url, title: part.title }] : [])))
  if (!sources.length) return null
  return (
    <details className="ai-sources">
      <summary>
        {sources.length} source{sources.length === 1 ? '' : 's'} <ChevronDown size={14} aria-hidden />
      </summary>
      <ul>
        {sources.map((source) => (
          <li key={source.url}>
            <a href={source.url} target="_blank" rel="noopener noreferrer">
              <span>{source.title}</span>
              <small>{source.host}</small>
              <ExternalLink size={13} aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </details>
  )
}

function textOf(message: UIMessage) {
  return message.parts
    .flatMap((part) => (part.type === 'text' && part.text.trim() ? [part.text] : []))
    .join('\n\n')
    .trim()
}

function Assistant({ message, live, isLast, onAnswer, onRetry }: { message: UIMessage; live: boolean; isLast: boolean; onAnswer: (text: string) => void; onRetry: () => void }) {
  const [copied, setCopied] = useState(false)
  // Neighbouring tool calls and thoughts become one folded block; text and questions stay in the open.
  const blocks: Array<{ kind: 'steps'; parts: UIMessage['parts'] } | { kind: 'text'; text: string } | { kind: 'ask'; part: ToolPart }> = []
  for (const part of message.parts) {
    if (part.type === 'text') {
      if (part.text.trim()) blocks.push({ kind: 'text', text: part.text })
    } else if (isToolUIPart(part) && getToolName(part) === 'ask_user') {
      blocks.push({ kind: 'ask', part })
    } else if (isToolUIPart(part) || (part.type === 'reasoning' && part.text.trim())) {
      const last = blocks.at(-1)
      if (last?.kind === 'steps') last.parts.push(part)
      else blocks.push({ kind: 'steps', parts: [part] })
    }
  }
  const text = textOf(message)
  // The words come from the model, the changes from the tools. If the reply talks of changes and none were made, say so.
  const wrote = message.parts.some((part) => isToolUIPart(part) && part.state === 'output-available' && isWrite(getToolName(part)))
  const claims = !wrote && /\b(added|updated|changed|removed|corrected|saved|unconfirmed)\b/i.test(text)
  return (
    <article className="ai-msg ai-msg--ai">
      {blocks.map((block, index) => {
        const tail = live && index === blocks.length - 1
        if (block.kind === 'text') return <ChatMarkdown key={index} text={block.text} />
        if (block.kind === 'ask') return <Question key={index} part={block.part} open={isLast && !live} onAnswer={onAnswer} />
        return <Steps key={index} parts={block.parts} live={tail} />
      })}
      {live && !blocks.length && <Waiting />}
      {!live && (
        <>
          <GeometryProposals parts={message.parts} />
          <Artifacts parts={message.parts} />
          {claims && <p className="ai-nochange">Nothing in the estimate was changed in this reply.</p>}
          <Sources parts={message.parts} />
          <div className="ai-msg__tools">
            {text && (
              <button
                type="button"
                aria-label="Copy the reply"
                title="Copy"
                onClick={() => {
                  void navigator.clipboard.writeText(text).then(() => {
                    setCopied(true)
                    window.setTimeout(() => setCopied(false), 1500)
                  })
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
            )}
            {isLast && (
              <button type="button" aria-label="Try again" title="Try again" onClick={onRetry}>
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </>
      )}
    </article>
  )
}

function Waiting() {
  return (
    <div className="ai-steps is-live">
      <span className="ai-steps__head">
        <AiMark live size={14} />
        <span>Thinking</span>
      </span>
    </div>
  )
}

function User({ message }: { message: UIMessage }) {
  const files = ((message.metadata as Row | undefined)?.attachments ?? []) as AttachmentRef[]
  const geometry = (message.metadata as Row | undefined)?.geometrySelection as { region?: { label?: string }; stage?: string } | undefined
  return (
    <article className="ai-msg ai-msg--user">
      {files.length > 0 && (
        <div className="ai-files">
          {files.map((file) => (
            <span key={file.documentId}>
              <FileText size={13} aria-hidden /> {file.name}
            </span>
          ))}
        </div>
      )}
      {geometry?.region?.label ? (
        <div className="ai-files">
          <span>
            {geometry.stage === 'super_structure' ? 'Super structure' : 'Sub structure'}: {geometry.region.label}
          </span>
        </div>
      ) : null}
      <p>{textOf(message)}</p>
    </article>
  )
}

// ——— following the agent through the app ———

/** Turns tool calls into what the person sees: the page opens, the row is drawn, the change is marked. */
function useAgentEffects(messages: UIMessage[], initial: UIMessage[]) {
  const seen = useRef(new Map<string, string>())
  const queue = useRef<{ page: AiPage | null; ids: string[]; calls: string[]; field?: string } | null>(null)
  const timer = useRef(0)
  const settingsTimer = useRef(0)

  useEffect(() => {
    for (const message of initial) for (const part of message.parts) if (isToolUIPart(part)) seen.current.set(part.toolCallId, 'old')
  }, [initial])

  const flush = useCallback(async () => {
    const job = queue.current
    queue.current = null
    if (!job) return
    await pullLatest().catch(() => undefined)
    noteChange()
    useAiDock.setState((s) => ({ pending: s.pending.filter((row) => !job.calls.includes(row.id)), ...(job.page === 'offer' ? { offerPreview: null } : {}) }))
    if (!job.page) return
    showInApp({ page: job.page, itemIds: job.ids, field: job.field })
    if (job.page === 'settings' && useAiDock.getState().followed) {
      window.clearTimeout(settingsTimer.current)
      settingsTimer.current = window.setTimeout(() => {
        // Leave it open when the person started using it.
        if (!document.activeElement?.closest('.settings-dialog')) closeSettings()
      }, 4000)
    }
  }, [])

  useEffect(() => {
    const last = messages.at(-1)
    if (last?.role !== 'assistant') return
    for (const part of last.parts) {
      if (!isToolUIPart(part)) continue
      const id = part.toolCallId
      const before = seen.current.get(id)
      if (before === 'old' || before === 'output-available' || before === 'output-error') continue
      const name = getToolName(part)
      const input = (part.input ?? {}) as Row
      const page = pageOf(name)
      if ((name === 'create_offer_draft' || name === 'update_offer_draft') && !part.state.startsWith('output')) {
        const { subject, coverNote } = input
        if (subject || coverNote) useAiDock.setState({ offerPreview: { ...(subject ? { subject: String(subject) } : {}), ...(coverNote ? { coverNote: String(coverNote) } : {}) } })
      }
      if (before === part.state) continue
      seen.current.set(id, part.state)

      if (name === 'open_page') {
        if (part.state === 'output-available') showInApp({ page: input.page, itemIds: input.itemId ? [String(input.itemId)] : [], documentId: input.documentId, pageNumber: input.pageNumber })
        continue
      }
      if (!isWrite(name)) continue

      if (part.state === 'input-streaming' || part.state === 'input-available') {
        const activity = [labelOf(name, input, false), detailOf(name, input)].filter(Boolean).join(': ')
        useAiDock.setState((s) => ({
          editing: true,
          activity,
          activityPage: page,
          pending:
            page === 'boq' && !name.startsWith('remove')
              ? [...s.pending.filter((row) => row.id !== id), { id, page, text: detailOf(name, input) || 'Writing a line', ...(input.lineId ? { replaces: String(input.lineId) } : {}) }]
              : s.pending,
        }))
        if (page && page !== 'settings' && !before) showInApp({ page, itemIds: page === 'boq' ? [input.lineId ? String(input.lineId) : id] : page === 'offer' ? ['offer-letter'] : [] })
      } else if (part.state === 'output-error') {
        useAiDock.setState((s) => ({ pending: s.pending.filter((row) => row.id !== id), ...(page === 'offer' ? { offerPreview: null } : {}) }))
      } else if (part.state === 'output-available') {
        const waiting = queue.current
        const ids = changedIds(part.output)
        queue.current = {
          page: page ?? waiting?.page ?? null,
          ids: waiting && waiting.page === page ? [...waiting.ids, ...ids] : ids,
          calls: [...(waiting?.calls ?? []), id],
          field: page === 'settings' ? settingsField(name, input) : waiting?.field,
        }
        window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => void flush(), 250)
      }
    }
  }, [messages, flush])

  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      window.clearTimeout(settingsTimer.current)
    },
    [],
  )
}

// ——— one conversation ———

const STARTERS: Array<{ text: string; cloudOnly?: boolean }> = [
  { text: 'Fill the BOQ from the door and window schedule in the drawings' },
  { text: 'Check the bill for duplicates and missing rates' },
  { text: 'Find current UAE rates for the lines without a price, with links', cloudOnly: true },
  { text: 'Prepare a draft offer from this estimate' },
]

function Thread({
  projectId,
  screen,
  session,
  model,
  picker,
  onSent,
}: {
  projectId: string
  screen: string
  session: Session
  model: ModelInfo | null
  picker: ReactNode
  onSent: (engine: Engine) => void
}) {
  const [draft, setDraft] = useState('')
  const [files, setFiles] = useState<AttachmentRef[]>([])
  const [uploading, setUploading] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [askOnly, setAskOnly] = useState(() => read(ASK_KEY) === '1')
  const [away, setAway] = useState(false)
  const chatPage = useAppStore((s) => s.chatPage)
  const clearChatPage = useAppStore((s) => s.clearChatPage)
  const chatGeometry = useAppStore((s) => s.chatGeometry)
  const clearChatGeometry = useAppStore((s) => s.clearChatGeometry)
  const log = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const picking = useRef<HTMLInputElement>(null)
  const latest = useRef({ model, askOnly, screen })
  latest.current = { model, askOnly, screen }

  const transport = useMemo(
    () =>
      new DefaultChatTransport<UIMessage>({
        api: apiUrl(`/api/ai/projects/${projectId}/chat`),
        headers: studioAuthHeaders,
        prepareSendMessagesRequest: ({ messages, id }) => ({
          body: {
            chatId: id,
            model: latest.current.model?.id,
            canEdit: !latest.current.askOnly,
            screen: latest.current.screen,
            message: messages.filter((m) => m.role === 'user').at(-1),
          },
        }),
        // Server errors arrive as {"error": "..."}: show the sentence, not the JSON.
        fetch: async (input, init) => {
          const res = await fetch(input, init)
          if (res.ok) return res
          const body = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(body?.error || (res.status === 429 ? 'Too many requests. Wait a minute and try again.' : 'The AI chat did not answer. Try again.'))
        },
      }),
    [projectId],
  )
  const { messages, sendMessage, regenerate, stop, status, error, clearError } = useChat({ id: session.id, messages: session.messages, transport, throttle: 60 })
  const busy = status === 'submitted' || status === 'streaming' || preparing
  useAgentEffects(messages, session.messages)

  const stopRef = useRef(stop)
  stopRef.current = stop
  useEffect(() => {
    useAiDock.setState({ working: busy, stop: () => void stopRef.current() })
    if (busy) return
    const done = window.setTimeout(() => useAiDock.setState({ editing: false, activity: null, activityPage: null, pending: [], offerPreview: null }), 700)
    return () => window.clearTimeout(done)
  }, [busy])
  useEffect(
    () => () => {
      void stopRef.current()
      useAiDock.setState({ working: false, editing: false, activity: null, activityPage: null, pending: [], offerPreview: null, stop: null })
    },
    [],
  )

  // Stay at the newest text unless the person scrolled up to read.
  const stick = useRef(true)
  useLayoutEffect(() => {
    if (messages.length && stick.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy, error, problem])

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [draft])

  const prepare = async () => {
    setPreparing(true)
    setProblem(null)
    clearError()
    stick.current = true
    useAiDock.setState({ followed: true })
    try {
      const dayRate = useAppStore.getState().projectContext.commercials.labourDayRate ?? DEFAULT_LABOUR_DAY_RATE
      await Promise.race([
        Promise.all([flushPersist(), syncDryCost(projectId, dayRate).catch(() => undefined)]),
        new Promise((resolve) => window.setTimeout(resolve, 5000)),
      ])
    } finally {
      setPreparing(false)
    }
  }

  const send = async (text: string) => {
    const body = text.trim()
    if (busy || uploading || (!body && !files.length && !chatPage && !chatGeometry)) return
    if (!model?.ready) {
      setProblem(model?.reason ?? 'Choose a model first.')
      return
    }
    const attached = files
    const page = chatPage
    const geometry = chatGeometry
    setDraft('')
    setFiles([])
    clearChatPage()
    clearChatGeometry()
    await prepare()
    await flushPersist().catch(() => undefined)
    onSent(model.engine)
    void sendMessage({
      text: `${body || (geometry ? 'Look at the selected area.' : 'Look at the attached file.')}${page ? `\n\n(About ${page.fileName}, page ${page.pageNumber})` : ''}${geometry ? `\n\n(${describeSelection(geometry)})` : ''}`,
      metadata: {
        attachments: page ? [...attached, { documentId: `doc:${page.fileId}`, name: page.fileName, mimeType: 'application/pdf' }] : attached,
        ...(geometry ? { geometrySelection: geometry } : {}),
      },
    })
  }

  const attach = async (list: FileList | File[] | null) => {
    for (const file of Array.from(list ?? []).slice(0, 8)) {
      setUploading((n) => n + 1)
      try {
        const saved = await uploadAttachment(projectId, file, 'other', 'Added in the AI chat')
        setFiles((current) => [...current, { documentId: `att:${saved.id}`, name: saved.name, mimeType: saved.mimeType }])
      } catch (reason) {
        setProblem(reason instanceof Error ? reason.message : 'Could not add that file.')
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  const last = messages.at(-1)
  const local = model?.engine === 'local'
  const note = error?.message ?? problem

  return (
    <>
      <div
        className="ai-log"
        ref={log}
        onScroll={(event) => {
          const el = event.currentTarget
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80
          setAway(!stick.current)
        }}
      >
        {messages.length === 0 && !busy ? (
          <div className="ai-empty">
            <AiMark size={34} />
            <h2>What should we estimate?</h2>
            <p>I read the drawings, fill the BOQ, dry cost and offer, and show you each change as I make it.</p>
            <div>
              {STARTERS.filter((starter) => !(starter.cloudOnly && local)).map((starter) => (
                <button key={starter.text} type="button" onClick={() => void send(starter.text)}>
                  {starter.text}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message, index) =>
            message.role === 'user' ? (
              <User key={message.id} message={message} />
            ) : (
              <Assistant
                key={message.id}
                message={message}
                live={busy && index === messages.length - 1}
                isLast={index === messages.length - 1}
                onAnswer={(text) => void send(text)}
                onRetry={() => void prepare().then(() => regenerate())}
              />
            ),
          )
        )}
        {busy && last?.role !== 'assistant' && <Waiting />}
        {note && !busy && (
          <div className="ai-error" role="alert">
            <span>{note}</span>
            {last?.role === 'user' && error && (
              <button type="button" onClick={() => void prepare().then(() => regenerate())}>
                Try again
              </button>
            )}
          </div>
        )}
      </div>
      {away && (
        <button
          type="button"
          className="ai-jump"
          aria-label="Go to the newest message"
          onClick={() => {
            stick.current = true
            log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
          }}
        >
          <ArrowDown size={15} />
        </button>
      )}
      <div className="ai-foot">
        {local && (
          <p className="ai-private">
            <ShieldCheck size={16} aria-hidden />
            <span>
              <strong>Private session.</strong> This model runs on UniQube&rsquo;s own hardware. Your drawings, rates and messages are not sent to any outside AI service, and web search is off.
            </span>
          </p>
        )}
        <form
          className="ai-compose"
          onSubmit={(event) => {
            event.preventDefault()
            void send(draft)
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault()
            void attach(event.dataTransfer.files)
          }}
        >
          {(files.length > 0 || uploading > 0 || chatPage || chatGeometry) && (
            <div className="ai-files">
              {chatPage && (
                <span>
                  <FileText size={13} aria-hidden /> {chatPage.fileName}, page {chatPage.pageNumber}
                  <button type="button" aria-label={`Remove ${chatPage.fileName}`} onClick={clearChatPage}>
                    <X size={12} />
                  </button>
                </span>
              )}
              {chatGeometry && (
                <span>
                  {chatGeometry.stage === 'super_structure' ? 'Super structure' : 'Sub structure'}: {chatGeometry.region.label}
                  <button type="button" aria-label="Remove selected area" onClick={clearChatGeometry}>
                    <X size={12} />
                  </button>
                </span>
              )}
              {files.map((file) => (
                <span key={file.documentId}>
                  <FileText size={13} aria-hidden /> {file.name}
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles((current) => current.filter((f) => f !== file))}>
                    <X size={12} />
                  </button>
                </span>
              ))}
              {uploading > 0 && (
                <span>
                  <Loader2 size={13} className="ai-spin" aria-hidden /> Adding file
                </span>
              )}
            </div>
          )}
          <textarea
            ref={box}
            rows={1}
            value={draft}
            placeholder={chatGeometry ? 'Ask about the selected area' : askOnly ? 'Ask about this estimate' : 'Tell me what to fill, change or check'}
            aria-label="Message UniQube AI"
            onChange={(event) => setDraft(event.target.value)}
            onPaste={(event) => {
              if (event.clipboardData.files.length) {
                event.preventDefault()
                void attach(event.clipboardData.files)
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault()
                void send(draft)
              }
            }}
          />
          <div className="ai-compose__row">
            <button type="button" className="ai-icon" aria-label="Attach a file" title="Attach a drawing, quote or photo" onClick={() => picking.current?.click()}>
              <Paperclip size={16} />
            </button>
            <input
              ref={picking}
              type="file"
              multiple
              hidden
              accept=".pdf,image/png,image/jpeg,image/webp,.csv,.txt,.docx,.xlsx"
              onChange={(event) => {
                void attach(event.target.files)
                event.target.value = ''
              }}
            />
            <button
              type="button"
              className={clsx('ai-mode', !askOnly && 'is-on')}
              aria-pressed={!askOnly}
              disabled={busy}
              title={askOnly ? 'The AI can only read and answer' : 'The AI can change this estimate'}
              onClick={() => {
                setAskOnly(!askOnly)
                write(ASK_KEY, askOnly ? '0' : '1')
              }}
            >
              {askOnly ? <span>Ask only</span> : <><Pencil size={13} aria-hidden /> <span>Can edit</span></>}
            </button>
            {picker}
            {busy ? (
              <button type="button" className="ai-send is-stop" aria-label="Stop" onClick={() => void stop()}>
                <Square size={13} fill="currentColor" />
              </button>
            ) : (
              <button type="submit" className="ai-send" aria-label="Send" disabled={(!draft.trim() && !files.length && !chatPage && !chatGeometry) || uploading > 0}>
                <ArrowUp size={17} />
              </button>
            )}
          </div>
        </form>
        <p className="ai-fine">AI can misread a drawing. Lines stay unconfirmed until you check them.</p>
      </div>
    </>
  )
}

// ——— panel ———

function ModelPicker({ models, model, locked, onPick }: { models: ModelInfo[] | null; model: ModelInfo | null; locked: Engine | null; onPick: (model: ModelInfo) => void }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss(open, close)
  const working = useAiDock((s) => s.working)
  const group = (engine: Engine, title: string) => {
    const list = (models ?? []).filter((m) => m.engine === engine)
    if (!list.length) return null
    return (
      <div role="group" aria-label={title}>
        <h3>{title}</h3>
        {list.map((m) => (
          <button
            key={m.id}
            type="button"
            role="menuitemradio"
            aria-checked={m.id === model?.id}
            disabled={!m.ready}
            onClick={() => {
              onPick(m)
              setOpen(false)
            }}
          >
            <span>
              <strong>{m.label}</strong>
              <small>{m.ready ? m.note : m.reason}</small>
              {m.ready && locked && locked !== m.engine && <small className="is-note">Starts a new chat</small>}
            </span>
            {m.id === model?.id && <Check size={15} aria-hidden />}
          </button>
        ))}
      </div>
    )
  }
  return (
    <div className="ai-picker" ref={ref}>
      <button type="button" className="ai-picker__btn" aria-haspopup="menu" aria-expanded={open} disabled={!models || working} onClick={() => setOpen((value) => !value)}>
        {model?.engine === 'local' && <ShieldCheck size={13} aria-hidden />}
        <span>{model?.label ?? 'Model'}</span>
        <ChevronDown size={13} aria-hidden />
      </button>
      {open && (
        <div className="ai-menu ai-menu--up" role="menu">
          {group('cloud', 'Cloud, through OpenAI')}
          {group('local', 'Private, on this machine')}
        </div>
      )}
    </div>
  )
}

function History({ projectId, current, onOpen, onDeleted }: { projectId: string; current: string; onOpen: (chat: ChatInfo) => void; onDeleted: (id: string) => void }) {
  const [open, setOpen] = useState(false)
  const [chats, setChats] = useState<ChatInfo[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss(open, close)
  const working = useAiDock((s) => s.working)
  useEffect(() => {
    if (!open) return
    setError(null)
    apiJson<{ chats: ChatInfo[] }>(`/api/ai/projects/${projectId}/chats`)
      .then((body) => setChats(body.chats))
      .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not load your chats.'))
  }, [open, projectId])
  return (
    <div className="ai-history" ref={ref}>
      <button type="button" className="ai-icon" aria-label="Chat history" title={working ? 'Wait for the reply to finish' : 'Chat history'} aria-haspopup="menu" aria-expanded={open} disabled={working} onClick={() => setOpen((value) => !value)}>
        <Clock size={16} />
      </button>
      {open && (
        <div className="ai-menu" role="menu">
          <h3>Your chats on this project</h3>
          {error && <p>{error}</p>}
          {!chats && !error && (
            <div className="ai-skeleton" aria-hidden>
              <span />
              <span />
              <span />
            </div>
          )}
          {chats?.length === 0 && <p>No chats yet.</p>}
          {chats?.map((chat) => (
            <div key={chat.id} className={clsx('ai-history__row', chat.id === current && 'is-on')}>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onOpen(chat)
                }}
              >
                <strong>{chat.title}</strong>
                <small>
                  {chat.engine === 'local' ? 'Private · ' : ''}
                  {new Date(chat.updatedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                </small>
              </button>
              <button
                type="button"
                aria-label={`Delete ${chat.title}`}
                onClick={() => {
                  if (!window.confirm(`Delete the chat “${chat.title}”? The estimate keeps its changes.`)) return
                  apiJson(`/api/ai/chats/${chat.id}`, { method: 'DELETE' })
                    .then(() => {
                      setChats((list) => list?.filter((item) => item.id !== chat.id) ?? null)
                      onDeleted(chat.id)
                    })
                    .catch((reason) => setError(reason instanceof Error ? reason.message : 'Could not delete that chat.'))
                }}
              >
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

export function AiChat({ projectId, screen }: { projectId: string; screen: string }) {
  const [models, setModels] = useState<ModelInfo[] | null>(null)
  const [modelId, setModelId] = useState(() => read(MODEL_KEY))
  const [session, setSession] = useState<Session | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const full = useAiDock((s) => s.full)
  const working = useAiDock((s) => s.working)

  const begin = useCallback((next: Session) => {
    // Remembered only once it has messages: an empty chat is not saved on the server.
    write(chatKey(projectId), next.engine ? next.id : '')
    setLoadError(null)
    setSession(next)
  }, [projectId])

  const open = useCallback(
    async (id: string) => {
      setSession(null)
      try {
        const chat = await apiJson<ChatInfo & { messages: UIMessage[] }>(`/api/ai/chats/${id}`)
        begin({ id: chat.id, engine: chat.messages.length ? chat.engine : null, messages: chat.messages })
        setModelId(chat.model)
      } catch (reason) {
        if (reason instanceof Error && /not found/i.test(reason.message)) begin(freshSession())
        else setLoadError(reason instanceof Error ? reason.message : 'Could not open this chat.')
      }
    },
    [begin],
  )

  const loadModels = useCallback(() => {
    apiJson<{ models: ModelInfo[] }>('/api/ai/models')
      .then((body) => setModels(body.models))
      .catch((reason) => setLoadError(reason instanceof Error ? reason.message : 'Could not reach the AI service.'))
  }, [])

  useEffect(() => {
    loadModels()
    const last = read(chatKey(projectId))
    if (last) void open(last)
    else begin(freshSession())
  }, [projectId, open, begin, loadModels])

  const model = models?.find((m) => m.id === modelId && (!session?.engine || m.engine === session.engine)) ?? models?.find((m) => m.ready && (!session?.engine || m.engine === session.engine)) ?? null

  const pick = (next: ModelInfo) => {
    setModelId(next.id)
    write(MODEL_KEY, next.id)
    // A chat never crosses between the private model and the cloud.
    if (session?.engine && session.engine !== next.engine) begin(freshSession())
  }

  return (
    <div className="ai-chat">
      <header className="ai-head">
        <AiMark live={working} size={18} />
        <h2>UniQube AI</h2>
        <button type="button" className="ai-icon" aria-label="New chat" title={working ? 'Wait for the reply to finish' : 'New chat'} disabled={working} onClick={() => begin(freshSession())}>
          <Plus size={17} />
        </button>
        <History projectId={projectId} current={session?.id ?? ''} onOpen={(chat) => void open(chat.id)} onDeleted={(id) => id === session?.id && begin(freshSession())} />
        <button type="button" className="ai-icon" aria-label={full ? 'Make the chat smaller' : 'Expand the chat'} title={full ? 'Smaller' : 'Expand'} onClick={() => useAiDock.setState({ full: !full })}>
          {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
        </button>
        <button type="button" className="ai-icon" aria-label="Close the chat" title="Close" onClick={() => setAiOpen(false)}>
          <X size={17} />
        </button>
      </header>
      {loadError ? (
        <div className="ai-log">
          <div className="ai-error" role="alert">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => {
                setLoadError(null)
                loadModels()
                const last = read(chatKey(projectId))
                if (last) void open(last)
                else begin(freshSession())
              }}
            >
              Try again
            </button>
          </div>
        </div>
      ) : !session || !models ? (
        <div className="ai-log">
          <div className="ai-skeleton ai-skeleton--chat" aria-label="Opening the chat">
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>
      ) : (
        <Thread
          key={session.id}
          projectId={projectId}
          screen={screen}
          session={session}
          model={model}
          onSent={(engine) => {
            write(chatKey(projectId), session.id)
            setSession((current) => (current && !current.engine ? { ...current, engine } : current))
          }}
          picker={<ModelPicker models={models} model={model} locked={session.engine} onPick={pick} />}
        />
      )}
    </div>
  )
}
