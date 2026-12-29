import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Eye } from 'lucide-react'
import { useRBAC } from '@/contexts/RBACContext'
import { TableSkeleton } from '@/components/ui/Skeletons'
import { estimationSystem } from '@/estimation/systems'
import { estimationHref, productAllowsEstimateSystem, readProjectProduct } from '@/products'
import {
  loadProjectEstimationSnapshot,
  projectOnSystemList,
  systemShortLabel,
  type ProjectEstimationSnapshot,
} from '@/estimation/activeSystems'

function initials(name?: string) {
  const parts = (name || 'P').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

function shortDate(iso?: string) {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}

export default function SystemEstimatesPage() {
  const { system: systemId } = useParams<{ system: string }>()
  const system = estimationSystem(systemId)
  const { userProjects, isLoading, refreshUserProjects } = useRBAC()
  const [snapshots, setSnapshots] = useState<Map<string, ProjectEstimationSnapshot>>(new Map())
  const [snapshotsLoading, setSnapshotsLoading] = useState(false)

  useEffect(() => {
    refreshUserProjects()
  }, [refreshUserProjects])

  const allTenders = useMemo(
    () => userProjects.filter((project) => (project.stage ?? 'PROJECT') === 'TENDER'),
    [userProjects],
  )

  useEffect(() => {
    if (!system || allTenders.length === 0) {
      setSnapshots(new Map())
      return
    }
    let cancelled = false
    setSnapshotsLoading(true)
    Promise.all(
      allTenders.map(async (project) => {
        try {
          const snapshot = await loadProjectEstimationSnapshot(project.id)
          return [String(project.id), snapshot] as const
        } catch {
          return [String(project.id), { systems: [] as ProjectEstimationSnapshot['systems'], bySystem: {}, studioActive: false, quoteRequestId: null }] as const
        }
      }),
    )
      .then((entries) => {
        if (!cancelled) setSnapshots(new Map(entries))
      })
      .finally(() => {
        if (!cancelled) setSnapshotsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [allTenders, system])

  const tenders = useMemo(() => {
    if (!system) return []
    return allTenders
      .filter((project) => {
        const product = readProjectProduct(project)
        if (!productAllowsEstimateSystem(product, system.id)) return false
        const snap = snapshots.get(String(project.id))
        return snap ? projectOnSystemList(snap, system.id) : false
      })
      .sort(
        (a, b) =>
          new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime(),
      )
  }, [allTenders, snapshots, system])

  if (!system) {
    return (
      <div className="w-full max-w-[900px] mx-auto text-center py-16">
        <h1 className="text-xl font-semibold text-[var(--uq-ink)]">That estimation system is not available</h1>
        <Link to={estimationHref()} className="mt-4 inline-flex text-sm font-semibold text-[var(--uq-ink)] underline">
          Back to estimation
        </Link>
      </div>
    )
  }

  const listBusy = isLoading || snapshotsLoading

  return (
    <div className="uq-page space-y-4">
      <div>
        <Link to={estimationHref()} className="inline-flex items-center gap-1 text-sm font-semibold text-[var(--uq-muted)] hover:text-[var(--uq-ink)]">
          <ArrowLeft className="h-4 w-4" />
          Estimation
        </Link>
        <p className="uq-page-kicker mt-3">Estimation</p>
        <h1 className="uq-page-title">{system.title}</h1>
        <p className="uq-page-lead">
          Existing estimates opened with this build system. New work starts from the product selected in Projects.
        </p>
      </div>

      {listBusy ? (
        <div className="uq-panel">
          <TableSkeleton columns={3} rows={5} label="Loading estimates" />
        </div>
      ) : tenders.length === 0 ? (
        <div className="uq-empty">
          <h3 className="text-lg font-semibold text-[var(--uq-ink)] mb-2">No {system.title.toLowerCase()} estimates yet</h3>
          <p className="text-[var(--uq-muted)] max-w-md mx-auto">
            Open a request for this product, then start the estimate from that request.
          </p>
          <Link
            to="/estimation/requests"
            className="uq-btn mt-6 inline-flex items-center rounded-lg px-4 py-2 text-sm font-semibold"
          >
            Go to requests
          </Link>
        </div>
      ) : (
        <div className="uq-panel">
          <div className="uq-table-wrap">
            <table className="uq-table">
              <thead>
                <tr>
                  <th>Tender</th>
                  <th>Systems</th>
                  <th>Updated</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tenders.map((project) => {
                  const snap = snapshots.get(String(project.id))
                  const systemPills = snap?.systems ?? []
                  return (
                    <tr key={project.id}>
                      <td>
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-9 w-9 rounded-lg bg-[var(--uq-navy)] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {initials(project.name)}
                          </div>
                          <div className="min-w-0">
                            <div className="uq-row-title truncate">
                              {project.displayNumber != null && (
                                <span className="mr-2 text-[11px] font-semibold text-[var(--uq-muted)]">
                                  #{String(project.displayNumber).padStart(2, '0')}
                                </span>
                              )}
                              {project.name}
                            </div>
                            <div className="uq-row-sub truncate">{project.description || 'Tender'}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <span className="uq-pill bg-[var(--uq-yellow-soft)] text-[var(--uq-ink)] border border-[var(--uq-yellow)]/50">
                            {system.title}
                          </span>
                          {systemPills
                            .filter((id) => id !== system.id)
                            .map((id) => (
                              <span key={id} className="uq-pill bg-white text-[var(--uq-ink)] border border-[var(--uq-line)]">
                                Also {systemShortLabel(id)}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap text-[var(--uq-muted)]">
                        {shortDate(project.updatedAt || project.createdAt) || '—'}
                      </td>
                      <td>
                        <Link
                          to={system.estimatePath(String(project.id))}
                          className="uq-btn inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-semibold"
                        >
                          <Eye className="h-4 w-4" />
                          Open estimate
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}