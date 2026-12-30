import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, getToolName, isToolUIPart, lastAssistantMessageIsCompleteWithToolCalls, type UIMessage } from 'ai'
import { ArrowUp, Check, FileText, Loader2, Square, SquarePen, TriangleAlert, Undo2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ChatMarkdown } from '@/studio/components/ChatMarkdown'
import { apiJson, apiUrl, studioAuthHeaders } from '@/studio/lib/api'
import { FOCUS } from '../Inspector'
import { KIND_NAME, marksOf, type Design } from '../model'
import { readChat, saveChat } from '../store'
import type { Editor } from '../useEditor'
import { describeDesign } from './describe'
import type { Area } from './drawingView'
import { applyTool, type ToolInputs, type ToolName } from './tools'

type ModelInfo = { id: string; label: string; note?: string; engine: 'cloud' | 'local'; ready: boolean; reason?: string | null }
/** `attached` holds element ids, because marks change when the design does. */
type Meta = { attached?: string[]; names?: string[] }
type Message = UIMessage<Meta>
type Output = { report?: string; image?: string; note?: string; answer?: string }

const MODEL_KEY = 'uq-design-ai-model'
const MAX_STEPS = 40
const SEND_MESSAGES = 30
/** Pictures of the drawing in one request. More makes it slower without making it better. */
const MAX_LOOKS = 10

export const askKey = (design: string) => `uq-design-ask:${design}`

const kindsOf = (design: Design) => new Map(design.items.flatMap((item): Array<[string, string]> => (item.kind === 'wall' ? [[item.id, KIND_NAME.wall], ...item.openings.map((row): [string, string] => [row.id, KIND_NAME[row.kind]])] : [[item.id, KIND_NAME[item.kind]]])))

/** What the model gets: attached elements by their marks of this moment, and the pictures of this request only. */
function forModel(messages: Message[], design: Design): Message[] {
  const marks = marksOf(design)
  let pictures = MAX_LOOKS
  return messages
    .slice(-SEND_MESSAGES)
    .reverse()
    .map((message): Message => {
      if (message.role === 'user') {
        pictures = 0
        const ids = message.metadata?.attached ?? []
        if (!ids.length) return message
        const known = ids.map((id) => marks.get(id)).filter(Boolean)
        const gone = ids.length - known.length
        return { ...message, parts: [{ type: 'text', text: `[Attached elements: ${known.join(', ') || 'none left'}${gone ? `, and ${gone} deleted since` : ''}]` }, ...message.parts] }
      }
      return {
        ...message,
        parts: [...message.parts].reverse().map((part) => {
          if (part.type !== 'tool-look_at_drawing' || !('output' in part) || !(part.output as Output | undefined)?.image) return part
          if (pictures-- > 0) return part
          return { ...part, output: { note: `${(part.output as Output).note ?? ''} (picture of an earlier request, not attached any more)` } } as typeof part
        }).reverse(),
      }
    })
    .reverse()
}

const forStorage = (messages: Message[]) => messages.slice(-60).map((message) => ({
  ...message,
  parts: message.parts
    .filter((part) => part.type !== 'reasoning')
    .map((part) => (part.type === 'tool-look_at_drawing' && 'output' in part && part.output ? { ...part, output: { note: (part.output as Output).note } } : part)),
}))

export function DesignChat({ editor, attached, onAttached, onOpenPdf }: { editor: Editor; attached: string[]; onAttached: (ids: string[]) => void; onOpenPdf: () => void }) {
  const id = editor.saved.id
  const [models, setModels] = useState<ModelInfo[] | null>(null)
  const [problem, setProblem] = useState('')
  const [picked, setPicked] = useState(() => localStorage.getItem(MODEL_KEY) ?? '')
  const model = models?.find((row) => row.id === picked && row.ready) ?? models?.find((row) => row.ready) ?? null
  const [draft, setDraft] = useState('')
  const [group, setGroup] = useState('')
  const [stored] = useState(() => readChat<Message>(id))

  useEffect(() => {
    let live = true
    apiJson<{ models: ModelInfo[] }>('/api/ai/models').then(
      (body) => live && setModels(body.models),
      (error) => {
        if (!live) return
        setModels([])
        setProblem(error instanceof Error ? error.message : 'UniQube AI could not be reached.')
      },
    )
    return () => {
      live = false
    }
  }, [])

  /* The stream calls back between renders, so what it needs is read from here. */
  const now = useRef({ editor, model, level: editor.level, group, marks: new Map<string, string>() as ReadonlyMap<string, string>, stopped: false, looks: 0 })
  now.current.editor = editor
  now.current.model = model
  now.current.level = editor.level

  const transport = useMemo(
    () => new DefaultChatTransport<Message>({
      api: apiUrl('/api/ai/design'),
      headers: studioAuthHeaders,
      prepareSendMessagesRequest: ({ messages }) => {
        const { editor: open, level } = now.current
        const design = open.live.current
        now.current.marks = marksOf(design)
        return {
          body: {
            model: now.current.model?.id,
            messages: forModel(messages, design),
            design: describeDesign(design, level, open.selection),
            drawing: Boolean(design.drawings?.some((row) => row.level === level)),
          },
        }
      },
      fetch: async (input, init) => {
        const response = await fetch(input, init)
        if (response.ok) return response
        const body = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error || (response.status === 429 ? 'Too many requests. Wait a minute and try again.' : 'UniQube AI did not answer. Try again.'))
      },
    }),
    [],
  )

  const runTool = async (name: string, input: unknown): Promise<Output> => {
    const { editor: open, level, marks } = now.current
    const design = open.live.current
    if (name === 'look_at_drawing' || name === 'scale_drawing') {
      const drawing = design.drawings?.find((row) => row.level === level)
      if (!drawing) return { note: 'There is no drawing under this level.' }
      const { drawingView, rescale } = await import('./drawingView')
      if (name === 'look_at_drawing') {
        now.current.looks += 1
        if (now.current.looks > MAX_LOOKS) return { note: 'No more pictures for this request. Finish with what you have seen, and tell the person what you could not check.' }
        const view = await drawingView(open.live.current, drawing, input as Area)
        return { ...view, note: `${view.note} ${MAX_LOOKS - now.current.looks} more looks left.` }
      }
      const next = rescale(drawing, input as Parameters<typeof rescale>[1])
      if (!next) return { report: 'Those two points do not give a usable scale.' }
      const latest = open.live.current
      open.apply({ ...latest, drawings: latest.drawings?.map((row) => (row.id === drawing.id ? next : row)) }, now.current.group)
      return { report: `The drawing is now at 1:${Math.round((next.mmPerPt * 72) / 25.4)}. The page covers x ${Math.round(next.origin[0])} to ${Math.round(next.origin[0] + next.width * next.mmPerPt)}, y ${Math.round(next.origin[1] - next.height * next.mmPerPt)} to ${Math.round(next.origin[1])}.` }
    }
    const result = applyTool(design, name as ToolName, input as ToolInputs[ToolName], { level, marks })
    open.apply(result.design, now.current.group)
    if (result.level && result.level !== level) {
      open.setLevel(result.level)
      now.current.level = result.level
    }
    if (result.selection) {
      open.setTool('select')
      open.setSelection(new Set(result.selection))
    }
    return { report: result.report }
  }

  const { messages, setMessages, sendMessage, regenerate, addToolOutput, stop, status, error, clearError } = useChat<Message>({
    id,
    messages: stored,
    transport,
    throttle: 60,
    sendAutomaticallyWhen: (options) => {
      if (now.current.stopped || !lastAssistantMessageIsCompleteWithToolCalls(options)) return false
      return (options.messages.at(-1)?.parts.filter((part) => part.type === 'step-start').length ?? 0) < MAX_STEPS
    },
    onToolCall: ({ toolCall }) => {
      const { toolName: tool, toolCallId, input } = toolCall
      if (tool === 'ask_user' || now.current.stopped) return
      // Not awaited: the stream must go on while a page is being drawn.
      void runTool(tool, input).then(
        (output) => addToolOutput({ tool: tool as never, toolCallId, output: output as never }),
        (reason) => addToolOutput({ tool: tool as never, toolCallId, state: 'output-error', errorText: reason instanceof Error ? reason.message : 'That did not work.' }),
      )
    },
  })
  const last = messages.at(-1)
  const waiting = last?.role === 'assistant' ? last.parts.find((part) => part.type === 'tool-ask_user' && 'state' in part && part.state === 'input-available') : undefined
  const streaming = status === 'submitted' || status === 'streaming'
  const unfinished = !now.current.stopped && !error && last?.role === 'assistant' && last.parts.some((part) => isToolUIPart(part) && part.type !== 'tool-ask_user' && part.state === 'input-available')
  const busy = streaming || unfinished
  const steps = last?.role === 'assistant' ? last.parts.filter((part) => part.type === 'step-start').length : 0
  const paused = !busy && !waiting && steps >= MAX_STEPS && last !== undefined && last.parts.at(-1)?.type !== 'text'

  useEffect(() => {
    if (!streaming) saveChat(id, forStorage(messages))
  }, [id, messages, streaming])
  const stopRef = useRef(stop)
  stopRef.current = stop
  useEffect(() => () => void stopRef.current(), [])

  const marks = useMemo(() => marksOf(editor.saved), [editor.saved])
  const kinds = useMemo(() => kindsOf(editor.saved), [editor.saved])
  const chips = attached.filter((row) => marks.has(row))

  const send = (text: string, ids: string[] = chips) => {
    const body = text.trim()
    if (!body || busy) return
    if (!model) {
      setProblem(models?.[0]?.reason ?? 'No AI model is ready on the server.')
      return
    }
    setProblem('')
    clearError()
    stick.current = true
    now.current.stopped = false
    setDraft('')
    onAttached([])
    const names = ids.map((row) => `${kinds.get(row)} ${marks.get(row)}`)
    if (waiting && 'toolCallId' in waiting) {
      void addToolOutput({ tool: 'ask_user' as never, toolCallId: waiting.toolCallId, output: { answer: names.length ? `${body} (about ${names.join(', ')})` : body } as never })
      return
    }
    const next = `ai-${Date.now()}`
    now.current.group = next
    now.current.looks = 0
    setGroup(next)
    void sendMessage({ text: body, metadata: ids.length ? { attached: ids, names } : undefined })
  }

  // A request that came with the design, such as reading a scanned drawing, starts by itself.
  const sendRef = useRef(send)
  sendRef.current = send
  const ready = Boolean(model)
  useEffect(() => {
    if (!ready) return
    const key = askKey(id)
    const text = sessionStorage.getItem(key)
    if (!text) return
    sessionStorage.removeItem(key)
    sendRef.current(text, [])
  }, [id, ready, editor.saved.drawings])

  const log = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  useLayoutEffect(() => {
    if (stick.current && log.current) log.current.scrollTop = log.current.scrollHeight
  }, [messages, busy, error, problem])
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (!box.current) return
    box.current.style.height = 'auto'
    box.current.style.height = `${Math.min(box.current.scrollHeight, 160)}px`
  }, [draft])
  // Adding an element is followed by saying what to do with it.
  const count = attached.length
  const before = useRef(count)
  useEffect(() => {
    if (count > before.current) box.current?.focus()
    before.current = count
  }, [count])

  const hasDrawing = Boolean(editor.saved.drawings?.some((row) => row.level === editor.level))
  const starters = !editor.saved.items.length
    ? hasDrawing ? ['Build the model from this drawing'] : ['A two-bedroom apartment of about 90 m² with an open kitchen', 'A site office 12 x 6 m with a meeting room and two toilets']
    : [...(hasDrawing ? ['Compare the model with the drawing and correct it'] : []), 'Check the plan for mistakes and fix them', 'Add a bedroom with its own bathroom on the right side', 'Add a second floor with the same layout']
  const note = error?.message || problem

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={log}
        role="log"
        aria-label="Chat with UniQube AI"
        className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4"
        onScroll={(event) => {
          const node = event.currentTarget
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80
        }}
      >
        {messages.length === 0 && !busy && (
          <div>
            <h2 className="text-base font-semibold text-[var(--uq-ink)]">Say what to build</h2>
            <p className="mt-1 text-[13px] leading-snug text-[var(--uq-muted)]">UniQube AI draws it in the plan and in 3D. To change one thing, click it in the drawing and press Add to chat.</p>
            <div className="mt-3 space-y-1.5">
              {starters.map((text) => (
                <button key={text} type="button" onClick={() => send(text)} className={cn('block w-full rounded-lg border border-black/15 px-3 py-2 text-left text-[13px] leading-snug text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}>{text}</button>
              ))}
              <button type="button" onClick={onOpenPdf} className={cn('flex w-full items-center gap-2 rounded-lg border border-black/15 px-3 py-2 text-left text-[13px] text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}><FileText className="h-4 w-4 shrink-0" />Open a PDF drawing</button>
            </div>
          </div>
        )}
        {messages.map((message, i) => (message.role === 'user' ? (
          <div key={message.id} className="ml-6 rounded-2xl rounded-br-md bg-[#eef0f4] px-3 py-2 text-[13.5px] leading-snug text-[var(--uq-ink)]">
            {message.metadata?.names?.length ? <p className="mb-1 text-[12px] font-semibold text-[var(--uq-muted)]">{message.metadata.names.join(', ')}</p> : null}
            <p className="whitespace-pre-wrap break-words">{message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')}</p>
          </div>
        ) : (
          <Reply key={message.id} message={message} live={busy && i === messages.length - 1} onAnswer={(text) => send(text)} />
        )))}
        {busy && last?.role === 'user' && <Working text="Thinking" />}
        {paused && <button type="button" onClick={() => send('Continue')} className={cn('rounded-lg border border-black/15 px-3 py-1.5 text-[13px] font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}>Continue</button>}
        {!busy && group && editor.group === group && (
          <button type="button" onClick={editor.undo} className={cn('inline-flex items-center gap-1.5 rounded-lg border border-black/15 px-3 py-1.5 text-[13px] font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}><Undo2 className="h-4 w-4" />Undo these changes</button>
        )}
        {note && !busy && (
          <div role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-800">
            <p>{note}</p>
            {error && last && (
              <button
                type="button"
                className={cn('mt-1 font-semibold underline', FOCUS)}
                onClick={() => {
                  now.current.stopped = false
                  clearError()
                  // A reply that broke off keeps what it already did; only a missing reply is asked for again.
                  if (last.role === 'user') void regenerate()
                  else send('Continue')
                }}
              >
                Try again
              </button>
            )}
          </div>
        )}
      </div>

      <form
        className="border-t border-black/10 p-3"
        onSubmit={(event) => {
          event.preventDefault()
          send(draft)
        }}
      >
        <div className="rounded-xl border border-black/20 bg-white focus-within:outline focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-[var(--uq-orange)]">
          {chips.length > 0 && (
            <ul aria-label="Attached elements" className="flex flex-wrap gap-1.5 px-2.5 pt-2.5">
              {chips.map((row) => (
                <li key={row} className="inline-flex items-center gap-1 rounded-md bg-[var(--uq-yellow-soft)] py-0.5 pl-2 pr-1 text-[12.5px] font-semibold text-[var(--uq-ink)]">
                  {kinds.get(row)} {marks.get(row)}
                  <button type="button" aria-label={`Remove ${marks.get(row)}`} onClick={() => onAttached(attached.filter((other) => other !== row))} className={cn('rounded p-0.5 hover:bg-black/10', FOCUS)}><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          )}
          <textarea
            ref={box}
            rows={2}
            value={draft}
            aria-label="Message UniQube AI"
            placeholder={waiting ? 'Pick an answer above, or type your own' : chips.length ? 'What should change?' : 'Describe what to build or change'}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              send(draft)
            }}
            className="block w-full resize-none bg-transparent px-3 pt-2.5 text-[13.5px] leading-snug text-[var(--uq-ink)] outline-none placeholder:text-[var(--uq-muted)]"
          />
          <div className="flex items-center gap-1.5 p-2">
            <select
              aria-label="AI model"
              value={model?.id ?? ''}
              disabled={busy || !models?.length}
              onChange={(event) => {
                setPicked(event.target.value)
                localStorage.setItem(MODEL_KEY, event.target.value)
              }}
              className={cn('h-8 min-w-0 max-w-[150px] truncate rounded-lg bg-transparent px-1.5 text-[12.5px] text-[var(--uq-muted)] hover:bg-[#f4f5f8]', FOCUS)}
            >
              {!model && <option value="">{models ? 'No model ready' : 'Loading'}</option>}
              {models?.map((row) => <option key={row.id} value={row.id} disabled={!row.ready}>{row.label}{row.ready ? '' : ' (not ready)'}</option>)}
            </select>
            {messages.length > 0 && !busy && (
              <button
                type="button"
                title="New chat. The design stays as it is."
                aria-label="New chat"
                onClick={() => {
                  clearError()
                  setProblem('')
                  setMessages([])
                }}
                className={cn('inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--uq-muted)] hover:bg-[#f4f5f8]', FOCUS)}
              >
                <SquarePen className="h-4 w-4" />
              </button>
            )}
            {busy ? (
              <button
                type="button"
                aria-label="Stop"
                title="Stop"
                onClick={() => {
                  now.current.stopped = true
                  void stop()
                  setMessages((rows) => [...rows])
                }}
                className={cn('ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--uq-ink)] text-white', FOCUS)}
              >
                <Square className="h-3 w-3" fill="currentColor" />
              </button>
            ) : (
              <button type="submit" aria-label="Send" title="Send" disabled={!draft.trim()} className={cn('uq-btn ml-auto inline-flex h-8 w-8 items-center justify-center rounded-lg disabled:opacity-40', FOCUS)}><ArrowUp className="h-4 w-4" /></button>
            )}
          </div>
        </div>
        <p className="mt-1.5 text-[12px] leading-snug text-[var(--uq-muted)]">Check sizes before you use them. The AI does not do structural design.</p>
      </form>
    </div>
  )
}

/* ---------- replies ---------- */

const Working = ({ text }: { text: string }) => (
  <p role="status" className="flex items-center gap-2 text-[13px] text-[var(--uq-muted)]"><Loader2 className="h-3.5 w-3.5 animate-spin text-[#c46a00] motion-reduce:animate-none" />{text}</p>
)

const many = (count: number | undefined, one: string, more = `${one}s`) => (count === 1 ? `1 ${one}` : `${count ?? ''} ${more}`.trim())
const LABELS: Record<string, [doing: string, done: (input: Record<string, unknown[]>) => string]> = {
  add_walls: ['Drawing walls', (input) => `Added ${many(input.walls?.length, 'wall')}`],
  add_rooms: ['Drawing rooms', (input) => `Added ${many(input.rooms?.length, 'room')}`],
  add_openings: ['Placing doors and windows', (input) => `Added ${many(input.openings?.length, 'opening')}`],
  add_floors: ['Adding the floor', () => 'Added the floor'],
  add_roof: ['Adding the roof', () => 'Added the roof'],
  add_members: ['Adding columns and beams', (input) => `Added ${many((input.columns?.length ?? 0) + (input.beams?.length ?? 0), 'member')}`],
  change_elements: ['Making changes', (input) => `Changed ${many(input.changes?.length, 'element')}`],
  move_elements: ['Moving', (input) => `Moved ${many(input.marks?.length, 'element')}`],
  copy_elements: ['Copying', (input) => `Copied ${many(input.marks?.length, 'element')}`],
  delete_elements: ['Deleting', (input) => `Deleted ${many(input.marks?.length, 'element')}`],
  edit_level: ['Changing levels', () => 'Changed the levels'],
  name_rooms: ['Naming rooms', (input) => `Named ${many(input.rooms?.length, 'room')}`],
  set_design: ['Changing settings', () => 'Changed the settings'],
  get_quantities: ['Reading quantities', () => 'Read the quantities'],
  show: ['Showing it', () => 'Showed it in the drawing'],
  look_at_drawing: ['Looking at the drawing', () => 'Looked at the drawing'],
  scale_drawing: ['Correcting the scale', () => 'Corrected the drawing scale'],
}

function Reply({ message, live, onAnswer }: { message: Message; live: boolean; onAnswer: (text: string) => void }) {
  const { parts } = message
  const end = parts.at(-1)
  const quiet = live && (!end || end.type === 'reasoning' || end.type === 'step-start' || (isToolUIPart(end) && end.state !== 'input-streaming' && end.state !== 'input-available'))
  return (
    <div className="space-y-2 text-[13.5px] leading-relaxed text-[var(--uq-ink)]">
      {parts.map((part, i) => {
        if (part.type === 'text') return part.text.trim() ? <div key={i} className="break-words [&_li]:ml-4 [&_li]:list-disc [&_ol_li]:list-decimal [&_p+p]:mt-2 [&_strong]:font-semibold [&_table]:block [&_table]:overflow-x-auto [&_ul]:my-1"><ChatMarkdown text={part.text} /></div> : null
        if (!isToolUIPart(part)) return null
        const name = getToolName(part)
        const input = (part.input ?? {}) as Record<string, unknown[]>
        if (name === 'ask_user') {
          const question = part.input as { question?: string; options?: string[] } | undefined
          const answer = part.state === 'output-available' ? (part.output as Output).answer : undefined
          return (
            <div key={i}>
              <p>{question?.question}</p>
              {answer ? <p className="mt-1 text-[13px] text-[var(--uq-muted)]">You answered: {answer}</p> : (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {question?.options?.map((option) => option && <button key={option} type="button" disabled={part.state !== 'input-available'} onClick={() => onAnswer(option)} className={cn('rounded-lg border border-black/20 px-3 py-1.5 text-left text-[13px] font-semibold hover:bg-[#f4f5f8] disabled:opacity-50', FOCUS)}>{option}</button>)}
                </div>
              )}
            </div>
          )
        }
        const label = LABELS[name] ?? ['Working', () => 'Done']
        // A run of looks reads as one line.
        const looked = (row: Message['parts'][number]) => row.type === 'tool-look_at_drawing' && 'state' in row && row.state === 'output-available'
        if (looked(part) && parts.slice(i + 1).find((row) => row.type !== 'step-start' && row.type !== 'reasoning')?.type === part.type) return null
        if (part.state === 'output-available') return <p key={i} className="flex items-center gap-1.5 text-[13px] text-[var(--uq-muted)]"><Check className="h-3.5 w-3.5 shrink-0 text-[#c46a00]" />{label[1](input)}</p>
        if (part.state === 'output-error') return <p key={i} className="flex items-start gap-1.5 text-[13px] text-[var(--uq-muted)]"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{label[0]} did not work: {part.errorText}</p>
        return live ? <Working key={i} text={label[0]} /> : <p key={i} className="text-[13px] text-[var(--uq-muted)]">{label[0]} was stopped</p>
      })}
      {quiet && <Working text="Thinking" />}
    </div>
  )
}
