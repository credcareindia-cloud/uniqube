import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, KeyRound, Link2, Plug, Trash2 } from 'lucide-react'
import { authenticatedFetch } from '@/utils/authenticatedFetch'

type Connection = {
  id: string
  kind: 'personal' | 'oauth'
  label: string
  prefix: string
  clientId: string | null
  createdAt: string
  lastUsedAt: string | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authenticatedFetch(`/api/ai-access${path}`, init)
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body?.error?.message || body?.message || body?.error || `Request failed (${res.status})`)
  return body as T
}

function when(iso: string | null) {
  if (!iso) return 'never'
  const date = new Date(iso)
  return date.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function CopyField({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-stretch gap-2 min-w-0">
      <code className="flex-1 min-w-0 overflow-x-auto whitespace-pre rounded-xl bg-[#010127] text-white/90 px-3 py-2.5 text-xs leading-relaxed">
        {value}
      </code>
      <button
        type="button"
        aria-label={`Copy ${label}`}
        onClick={() => {
          void navigator.clipboard.writeText(value)
          setCopied(true)
          window.setTimeout(() => setCopied(false), 1500)
        }}
        className="shrink-0 inline-flex items-center justify-center w-10 rounded-xl border border-black/10 bg-white hover:border-[#fdaa48]"
      >
        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4 text-slate-600" />}
      </button>
    </div>
  )
}

export default function AiConnections() {
  const [mcpUrl, setMcpUrl] = useState('')
  const [connections, setConnections] = useState<Connection[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [creating, setCreating] = useState(false)
  const [fresh, setFresh] = useState<{ token: string; label: string } | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [info, list] = await Promise.all([call<{ mcpUrl: string }>('/info'), call<{ tokens: Connection[] }>('/tokens')])
      setMcpUrl(info.mcpUrl)
      setConnections(list.tokens)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load AI connections')
      setConnections((c) => c ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    const name = label.trim()
    if (!name) return
    setCreating(true)
    try {
      const made = await call<{ token: string }>('/tokens', { method: 'POST', body: JSON.stringify({ label: name }) })
      setFresh({ token: made.token, label: name })
      setLabel('')
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not create the token')
    } finally {
      setCreating(false)
    }
  }

  const revoke = async (id: string) => {
    try {
      await call(`/tokens/${id}`, { method: 'DELETE' })
      setConfirmId(null)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not revoke')
    }
  }

  const token = fresh?.token ?? '<your token>'
  const url = mcpUrl || '…'
  const personal = connections?.filter((c) => c.kind === 'personal') ?? []
  const apps = connections?.filter((c) => c.kind === 'oauth') ?? []

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-[var(--uq-offwhite)] border border-black/5 p-4 sm:p-6 space-y-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-[#010127] text-[#fdaa48] flex items-center justify-center shrink-0">
            <Plug className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[var(--uq-ink)]">Connect AI tools to UniQube estimates</h2>
            <p className="text-sm text-[var(--uq-muted)] mt-1 max-w-3xl">
              Claude, ChatGPT, Cursor and other assistants can read project drawings, estimates and memory, check rates, raise questions
              for the team, attach files and prepare offer drafts. They work with your permissions. Prices they add stay unconfirmed and
              offers stay drafts until someone on the team confirms them in UniQube.
            </p>
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-[var(--uq-muted)]">Server URL</p>
          {mcpUrl ? <CopyField value={mcpUrl} label="server URL" /> : <div className="h-10 rounded-xl bg-slate-200 animate-pulse" />}
        </div>
      </section>

      {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-3xl bg-[var(--uq-offwhite)] border border-black/5 p-4 sm:p-6 space-y-4 min-w-0">
          <div>
            <h3 className="font-semibold text-[var(--uq-ink)] flex items-center gap-2">
              <Link2 className="h-4 w-4" /> Claude, ChatGPT (sign in with UniQube)
            </h3>
            <p className="text-sm text-[var(--uq-muted)] mt-1">No token needed. The tool opens UniQube and asks you to approve it.</p>
          </div>
          <ol className="list-decimal pl-5 space-y-2 text-sm text-[var(--uq-ink)]">
            <li>
              <strong>Claude</strong> (web or desktop): Settings › Connectors › Add custom connector. Name it UniQube and paste the server URL.
            </li>
            <li>
              <strong>ChatGPT</strong>: Settings › Apps &amp; Connectors › Advanced › turn on developer mode, then Create. Paste the server URL
              and choose OAuth.
            </li>
            <li>Approve the request on the UniQube page that opens.</li>
          </ol>
        </section>

        <section className="rounded-3xl bg-[var(--uq-offwhite)] border border-black/5 p-4 sm:p-6 space-y-4 min-w-0">
          <div>
            <h3 className="font-semibold text-[var(--uq-ink)] flex items-center gap-2">
              <KeyRound className="h-4 w-4" /> Claude Code, Cursor (personal token)
            </h3>
            <p className="text-sm text-[var(--uq-muted)] mt-1">Create a token for each tool. It is shown once; revoke it here at any time.</p>
          </div>
          <form
            className="flex flex-col sm:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              void create()
            }}
          >
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Token name, e.g. Claude Code on my laptop"
              maxLength={80}
              className="flex-1 min-w-0 rounded-xl border border-black/10 bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#fdaa48]"
            />
            <button
              type="submit"
              disabled={creating || !label.trim()}
              className="uq-btn inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40"
            >
              {creating ? 'Creating…' : 'Create token'}
            </button>
          </form>
          {fresh && (
            <div className="rounded-2xl border border-[#fdaa48] bg-[#fdaa48]/10 p-3 space-y-2">
              <p className="text-sm font-semibold text-[var(--uq-ink)]">
                Token for “{fresh.label}”. Copy it now: it will not be shown again.
              </p>
              <CopyField value={fresh.token} label="token" />
            </div>
          )}
          <div className="space-y-3">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--uq-muted)]">Claude Code</p>
              <CopyField
                label="Claude Code command"
                value={`claude mcp add --transport http uniqube ${url} --header "Authorization: Bearer ${token}"`}
              />
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--uq-muted)]">Cursor (~/.cursor/mcp.json)</p>
              <CopyField
                label="Cursor config"
                value={JSON.stringify({ mcpServers: { uniqube: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2)}
              />
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-3xl bg-[var(--uq-offwhite)] border border-black/5 p-4 sm:p-6 space-y-3">
        <h3 className="font-semibold text-[var(--uq-ink)]">Your connections</h3>
        {connections === null ? (
          <div className="space-y-2" aria-busy="true">
            {[0, 1].map((i) => (
              <div key={i} className="h-14 rounded-2xl bg-slate-200/70 animate-pulse" />
            ))}
          </div>
        ) : personal.length + apps.length === 0 ? (
          <p className="text-sm text-[var(--uq-muted)]">No AI tools are connected yet.</p>
        ) : (
          <ul className="space-y-2">
            {[...apps, ...personal].map((c) => (
              <li
                key={c.id}
                className="rounded-2xl border border-black/5 bg-[var(--uq-offwhite-card)] px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2"
              >
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--uq-ink)] truncate">
                    {c.label}
                    <span className="ml-2 uq-pill bg-white border border-black/10 text-[11px] text-[var(--uq-muted)]">
                      {c.kind === 'oauth' ? 'Signed-in app' : `Token ${c.prefix}…`}
                    </span>
                  </p>
                  <p className="text-xs text-[var(--uq-muted)]">
                    Added {when(c.createdAt)} · Last used {when(c.lastUsedAt)}
                  </p>
                </div>
                {confirmId === c.id ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void revoke(c.id)}
                      className="px-3 py-1.5 rounded-xl text-sm font-semibold bg-red-600 text-white"
                    >
                      Revoke
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="px-3 py-1.5 rounded-xl text-sm border border-black/10">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmId(c.id)}
                    className="self-start sm:self-auto inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-sm border border-black/10 text-slate-700 hover:border-red-200 hover:text-red-700"
                  >
                    <Trash2 className="h-4 w-4" /> Revoke
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
