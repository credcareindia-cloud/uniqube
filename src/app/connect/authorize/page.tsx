import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { QubeCharacter } from '@/components/ui/QubeCharacter'
import { useAuth } from '@/contexts/AuthContext'
import { authenticatedFetch } from '@/utils/authenticatedFetch'

type RequestInfo = {
  clientName: string
  clientUri: string | null
  redirectHost: string
  scopes: string[]
  expired: boolean
}

async function readError(res: Response) {
  const body = await res.json().catch(() => ({}))
  return body?.error?.message || body?.message || (typeof body?.error === 'string' ? body.error : '') || `Request failed (${res.status})`
}

export default function ConnectAuthorizePage() {
  const [params] = useSearchParams()
  const requestId = params.get('request') || ''
  const { user } = useAuth()
  const [info, setInfo] = useState<RequestInfo | null>(null)
  const [error, setError] = useState<string | null>(requestId ? null : 'This link is missing its connection request. Start the connection again from your AI tool.')
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)

  useEffect(() => {
    if (!requestId) return
    let cancelled = false
    authenticatedFetch(`/api/ai-access/oauth/requests/${encodeURIComponent(requestId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await readError(res))
        return res.json() as Promise<RequestInfo>
      })
      .then((data) => {
        if (!cancelled) setInfo(data)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the request')
      })
    return () => {
      cancelled = true
    }
  }, [requestId])

  const decide = async (decision: 'approve' | 'deny') => {
    setBusy(decision)
    try {
      const res = await authenticatedFetch(`/api/ai-access/oauth/requests/${encodeURIComponent(requestId)}/${decision}`, { method: 'POST' })
      if (!res.ok) throw new Error(await readError(res))
      const { redirectTo } = (await res.json()) as { redirectTo: string }
      window.location.assign(redirectTo)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
      setBusy(null)
    }
  }

  return (
    <div className="min-h-screen bg-[var(--uq-content,#f4f1ea)] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl bg-white border border-black/5 shadow-sm p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-6">
          <div className="h-10 w-10 rounded-full bg-[#010127] flex items-center justify-center overflow-hidden">
            <img src="/uniQube.png" alt="" className="h-8 w-8 object-contain" />
          </div>
          <p className="font-bold tracking-wide text-[#010127]">UNIQUBE</p>
        </div>

        {error ? (
          <div className="space-y-3">
            <h1 className="text-lg font-semibold text-[var(--uq-ink)]">This connection cannot continue</h1>
            <p className="text-sm text-[var(--uq-muted)]">{error}</p>
          </div>
        ) : !info ? (
          <div className="flex justify-center py-6">
            <QubeCharacter moment="auto" size={120} caption />
          </div>
        ) : info.expired ? (
          <div className="space-y-3">
            <h1 className="text-lg font-semibold text-[var(--uq-ink)]">This request has expired</h1>
            <p className="text-sm text-[var(--uq-muted)]">Start the connection again from {info.clientName}.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div>
              <h1 className="text-xl font-semibold text-[var(--uq-ink)]">Connect {info.clientName} to UniQube?</h1>
              <p className="text-sm text-[var(--uq-muted)] mt-1">
                Signed in as <strong className="text-[var(--uq-ink)]">{user?.email}</strong>
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--uq-offwhite)] border border-black/5 p-4 space-y-2 text-sm text-[var(--uq-ink)]">
              <p className="flex items-center gap-2 font-semibold">
                <ShieldCheck className="h-4 w-4 text-[#fdaa48]" /> With your permissions it will be able to
              </p>
              <ul className="list-disc pl-5 space-y-1 text-[var(--uq-muted)]">
                <li>read projects, drawings, estimates, rates and project memory</li>
                <li>add notes, questions, files and proposed prices (left unconfirmed)</li>
                <li>prepare offer drafts; issuing an offer stays in UniQube</li>
              </ul>
            </div>
            {info.redirectHost && <p className="text-xs text-[var(--uq-muted)]">After you answer you will return to {info.redirectHost}.</p>}
            <div className="flex flex-col-reverse sm:flex-row gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide('deny')}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold border border-black/10 text-slate-700 disabled:opacity-50"
              >
                {busy === 'deny' ? 'Declining…' : 'Decline'}
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void decide('approve')}
                className="uq-btn flex-1 px-4 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50"
              >
                {busy === 'approve' ? 'Connecting…' : 'Allow'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
