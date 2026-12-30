import { lazy, Suspense, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import ClassicPage from './page'

/**
 * Chooses between the classic page and the new site twin.
 *
 * To go back to the classic page for good: point App.tsx at '@/app/production/page' again,
 * then delete this file and the `site` folder. Nothing else depends on them.
 */
const SitePage = lazy(() => import('./site/SitePage'))
const KEY = 'uq-production-view'

function saved() {
  try {
    return window.localStorage.getItem(KEY) === 'classic'
  } catch {
    return false
  }
}

export default function ProductionEntry() {
  const [params, setParams] = useSearchParams()
  const [classic, setClassic] = useState(saved)
  const choose = (next: boolean) => {
    setClassic(next)
    try {
      window.localStorage.setItem(KEY, next ? 'classic' : 'new')
    } catch {
      // The choice still holds until the page is closed.
    }
  }
  // The classic page opens single machines and the plant tour itself.
  if (!classic && !params.get('camera') && !params.get('machine')) {
    return (
      <Suspense fallback={<p className="p-6 text-sm text-[var(--uq-muted)]" role="status">Loading the factory.</p>}>
        <SitePage onClassic={() => choose(true)} />
      </Suspense>
    )
  }
  return (
    <div className="relative h-full min-h-full">
      <ClassicPage />
      <button
        type="button"
        onClick={() => {
          choose(false)
          setParams(params.get('shed') ? { shed: params.get('shed')! } : {}, { replace: true })
        }}
        className="fixed bottom-5 right-5 z-40 rounded-md bg-[var(--uq-ink)] px-4 py-2.5 text-[13px] font-semibold text-white shadow-lg hover:bg-[var(--uq-navy-2)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
      >
        Switch to new view
      </button>
    </div>
  )
}
