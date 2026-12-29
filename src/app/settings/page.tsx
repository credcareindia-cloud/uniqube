import { useMemo } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Plug, Shield, User } from 'lucide-react'
import { useRBAC } from '@/contexts/RBACContext'
import ProfilePage from '@/app/profile/page'
import AdminPage from '@/app/admin/page'
import AiConnections from './AiConnections'

type SettingsTab = 'profile' | 'admin' | 'ai'

export default function SettingsPage() {
  const { hasPermission } = useRBAC()
  const canAdmin = hasPermission('admin')
  const canAi = hasPermission('estimate.view')
  const [searchParams, setSearchParams] = useSearchParams()

  const tab = useMemo<SettingsTab>(() => {
    const raw = (searchParams.get('tab') || 'profile').toLowerCase()
    if (raw === 'admin' && canAdmin) return 'admin'
    if (raw === 'ai' && canAi) return 'ai'
    return 'profile'
  }, [searchParams, canAdmin, canAi])

  if (searchParams.get('tab') === 'admin' && !canAdmin) {
    return <Navigate to="/settings?tab=profile" replace />
  }

  const setTab = (next: SettingsTab) => {
    const params = new URLSearchParams(searchParams)
    params.set('tab', next)
    setSearchParams(params, { replace: true })
  }

  return (
    <div className="w-full max-w-[1400px] mx-auto space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="uq-tabs mb-0 w-full" role="tablist" aria-label="Settings sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'profile'}
            onClick={() => setTab('profile')}
            className="uq-tab"
          >
            <User className="h-4 w-4" />
            Profile
          </button>
          {canAi && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ai'}
              onClick={() => setTab('ai')}
              className="uq-tab"
            >
              <Plug className="h-4 w-4" />
              AI connections
            </button>
          )}
          {canAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'admin'}
              onClick={() => setTab('admin')}
              className="uq-tab"
            >
              <Shield className="h-4 w-4" />
              Administration
            </button>
          )}
        </div>
      </div>

      {tab === 'profile' ? <ProfilePage /> : tab === 'ai' ? <AiConnections /> : <AdminPage />}
    </div>
  )
}
