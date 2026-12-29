import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

function Screen({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={className} role="status" aria-live="polite" aria-busy="true" aria-label={label}>
      {children}
    </div>
  )
}

export function CardListSkeleton({ rows = 5, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <Screen label={label} className="w-full max-w-[1400px] mx-auto space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <article key={i} className="rounded-2xl border border-black/5 bg-white px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-1/2" />
              <Skeleton className="h-2 w-full" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-9 w-16" />
            </div>
          </div>
        </article>
      ))}
    </Screen>
  )
}

export function ProductChooserSkeleton() {
  return (
    <Screen label="Loading products" className="uq-page">
      <div className="uq-product-grid">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="uq-product-card">
            <Skeleton className="uq-skel-media" />
            <div className="px-3.5 py-3">
              <Skeleton className="h-4 w-2/3" />
            </div>
          </div>
        ))}
      </div>
    </Screen>
  )
}

export function ProjectListSkeleton({ titleWidth = '8rem' }: { titleWidth?: string }) {
  return (
    <Screen label="Loading projects" className="uq-page space-y-4">
      <div>
        <Skeleton className="h-4 w-20" />
        <Skeleton className="mt-3 h-6" style={{ width: titleWidth }} />
      </div>
      <div className="flex flex-wrap gap-4 border-b border-[var(--uq-line)] pb-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-4 w-16" />
        ))}
      </div>
      <div className="uq-project-cards xl:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <article key={i} className="uq-project-card">
            <div className="flex items-start gap-3">
              <Skeleton className="h-10 w-10 shrink-0" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Skeleton className="h-6 w-16" />
              <Skeleton className="h-6 w-14" />
              <Skeleton className="h-4 w-24" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-9 w-16" />
            </div>
          </article>
        ))}
      </div>
      <div className="uq-panel hidden xl:block">
        <div className="uq-table-wrap">
          <table className="uq-table">
            <thead>
              <tr>
                {['Project', 'Status', 'System', 'Progress', 'Estimations', 'Actions'].map((label) => (
                  <th key={label}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 6 }, (_, i) => (
                <tr key={i}>
                  <td>
                    <div className="flex items-center gap-3">
                      <Skeleton className="h-9 w-9 shrink-0" />
                      <div className="min-w-0 flex-1 space-y-2">
                        <Skeleton className="h-4 w-3/4" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    </div>
                  </td>
                  <td><Skeleton className="h-6 w-16" /></td>
                  <td><Skeleton className="h-6 w-14" /></td>
                  <td><Skeleton className="h-4 w-24" /></td>
                  <td><Skeleton className="h-8 w-28" /></td>
                  <td>
                    <div className="flex gap-2">
                      <Skeleton className="h-8 w-16" />
                      <Skeleton className="h-8 w-12" />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Screen>
  )
}

export function EstimateListSkeleton() {
  return (
    <Screen label="Loading estimates" className="uq-page space-y-4">
      <div>
        <Skeleton className="h-4 w-16" />
        <Skeleton className="mt-3 h-6 w-40" />
      </div>
      <div className="uq-project-cards xl:hidden">
        {Array.from({ length: 4 }, (_, i) => (
          <article key={i} className="uq-project-card">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-9 w-28" />
          </article>
        ))}
      </div>
      <div className="uq-panel hidden xl:block">
        <div className="space-y-0">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 border-b border-[var(--uq-line)] px-4 py-3 last:border-b-0">
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="hidden h-8 w-28 sm:block" />
              <Skeleton className="h-8 w-16" />
            </div>
          ))}
        </div>
      </div>
    </Screen>
  )
}

export function RequestListSkeleton() {
  return (
    <Screen label="Loading requests" className="space-y-3">
      {Array.from({ length: 4 }, (_, i) => (
        <article key={i} className="rounded border border-[var(--uq-line)] bg-white px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <Skeleton className="h-12 w-12 shrink-0" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap gap-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-5 w-16" />
                <Skeleton className="h-5 w-20" />
              </div>
              <Skeleton className="h-3 w-2/3" />
            </div>
            <div className="flex gap-2">
              <Skeleton className="h-9 w-20" />
              <Skeleton className="h-9 w-24" />
            </div>
          </div>
        </article>
      ))}
    </Screen>
  )
}

export function RequestDetailSkeleton() {
  return (
    <Screen label="Loading request" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="rounded border border-[var(--uq-line)] bg-white p-4 space-y-3">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-48 w-full" />
        </div>
        <div className="rounded border border-[var(--uq-line)] bg-white p-4 space-y-3">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      </div>
    </Screen>
  )
}

export function ProjectDetailSkeleton() {
  return (
    <Screen label="Loading project" className="w-full max-w-[1400px] mx-auto space-y-5">
      <div className="rounded border border-[var(--uq-line)] bg-white px-6 py-5 sm:px-8">
        <div className="flex items-center gap-4">
          <Skeleton className="h-5 w-5" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-7 w-1/2 max-w-sm" />
            <Skeleton className="h-4 w-40" />
          </div>
          <Skeleton className="hidden h-9 w-36 sm:block" />
        </div>
      </div>
      <div className="flex flex-wrap gap-3 border-b border-[var(--uq-line)] pb-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-4 w-20" />
        ))}
      </div>
      <OverviewSkeleton />
    </Screen>
  )
}

export function OverviewSkeleton() {
  return (
    <Screen label="Loading overview" className="space-y-4">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className="rounded border border-[var(--uq-line)] bg-white p-5 space-y-3">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-8 w-16" />
            <Skeleton className="h-3 w-2/3" />
          </div>
        ))}
      </div>
      <div className="rounded border border-[var(--uq-line)] bg-white p-5 space-y-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
        <Skeleton className="h-3 w-2/3" />
      </div>
    </Screen>
  )
}

export function TableSkeleton({
  columns = 6,
  rows = 6,
  label = 'Loading table',
}: {
  columns?: number
  rows?: number
  label?: string
}) {
  return (
    <Screen label={label}>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex items-center gap-3 border-b border-[var(--uq-line)] px-4 py-3 last:border-b-0">
          {Array.from({ length: columns }, (_, col) => (
            <Skeleton key={col} className={col === 0 ? 'h-4 flex-[2]' : 'h-4 flex-1'} />
          ))}
        </div>
      ))}
    </Screen>
  )
}

export function PanelTableSkeleton() {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <tr key={i}>
          <td className="px-4 py-3"><Skeleton className="h-4 w-4" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-28" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-16" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-16" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
          <td className="px-4 py-3"><Skeleton className="h-5 w-16" /></td>
          <td className="px-4 py-3"><Skeleton className="h-8 w-8" /></td>
        </tr>
      ))}
    </>
  )
}

export function DocumentTableSkeleton() {
  return (
    <>
      {Array.from({ length: 5 }, (_, i) => (
        <tr key={i}>
          <td className="px-4 py-3"><Skeleton className="h-4 w-32" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-24" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-12" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
          <td className="px-4 py-3"><Skeleton className="h-4 w-20" /></td>
          <td className="px-4 py-3"><Skeleton className="ml-auto h-8 w-16" /></td>
        </tr>
      ))}
    </>
  )
}

export function UserListSkeleton() {
  return (
    <Screen label="Loading users" className="space-y-3">
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i} className="flex items-center gap-4 rounded border border-[var(--uq-line)] bg-slate-50 p-4">
          <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
          <Skeleton className="hidden h-8 w-16 sm:block" />
        </div>
      ))}
    </Screen>
  )
}

export function CardGridSkeleton({ cards = 4, label = 'Loading' }: { cards?: number; label?: string }) {
  return (
    <Screen label={label} className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="rounded border border-[var(--uq-line)] bg-white p-4 space-y-3">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-8 w-24" />
        </div>
      ))}
    </Screen>
  )
}

export function WorkspaceSkeleton() {
  return (
    <Screen label="Loading workspace" className="uq-app-shell fixed inset-0 overflow-hidden flex flex-col lg:flex-row bg-[var(--uq-content)]">
      <div className="uq-mobile-bar lg:hidden">
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-9 w-12" />
      </div>
      <aside className="hidden w-[240px] shrink-0 border-r border-[var(--uq-line)] bg-white lg:flex lg:flex-col">
        <div className="flex h-[68px] items-center justify-center border-b border-[var(--uq-line)]">
          <Skeleton className="h-10 w-16" />
        </div>
        <div className="space-y-2 p-3">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center justify-between border-b border-[var(--uq-line)] bg-white px-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-8 rounded-full" />
        </div>
        <div className="flex-1 p-4 sm:p-6">
          <ProductChooserSkeleton />
        </div>
      </main>
    </Screen>
  )
}

export function EstimateStudioSkeleton() {
  return (
    <Screen label="Loading estimate" className="flex h-screen w-screen flex-col bg-[#f4f6f8]">
      <div className="flex h-14 items-center gap-3 border-b border-[var(--uq-line)] bg-white px-4">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-40" />
        <div className="ml-auto flex gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-20" />
        </div>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="p-4">
          <Skeleton className="h-full min-h-[320px] w-full" />
        </div>
        <div className="hidden space-y-3 border-l border-[var(--uq-line)] bg-white p-4 lg:block">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-4" style={{ width: `${88 - (i % 4) * 12}%` }} />
          ))}
        </div>
      </div>
    </Screen>
  )
}

export function ConnectionSkeleton() {
  return (
    <Screen label="Loading connection" className="space-y-3 py-2">
      <Skeleton className="h-5 w-2/3" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-5/6" />
      <Skeleton className="mt-4 h-10 w-full" />
    </Screen>
  )
}

export function ReportSkeleton() {
  return (
    <Screen label="Loading report" className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:p-6">
      <Skeleton className="h-6 w-48" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-24 w-full" />
        ))}
      </div>
      <TableSkeleton columns={4} rows={6} label="Loading report rows" />
    </Screen>
  )
}

export function ModelDetailSkeleton() {
  return (
    <Screen label="Loading model" className="w-full space-y-4 p-4">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-[320px] w-full sm:h-[420px]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    </Screen>
  )
}

export function QrSkeleton() {
  return (
    <Screen label="Generating QR code" className="flex min-h-[300px] flex-col items-center justify-center gap-4">
      <Skeleton className="h-40 w-40" />
      <Skeleton className="h-4 w-32" />
    </Screen>
  )
}

export function ProcessingSkeleton() {
  return (
    <Screen label="Processing model" className="space-y-3 py-2">
      <Skeleton className="mx-auto h-10 w-10 rounded-full" />
      <Skeleton className="mx-auto h-4 w-40" />
      <Skeleton className="h-2 w-full" />
    </Screen>
  )
}

export function ViewerSkeleton() {
  return (
    <Screen label="Loading viewer" className="flex w-full max-w-sm flex-col gap-3">
      <Skeleton className="mx-auto h-5 w-40" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="mx-auto h-3 w-4/5" />
      <Skeleton className="mt-2 h-2 w-full" />
      <div className="mt-2 grid grid-cols-3 gap-2">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    </Screen>
  )
}
