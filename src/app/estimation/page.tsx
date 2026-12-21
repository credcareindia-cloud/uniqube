import { Link } from 'react-router-dom'
import { ESTIMATION_SYSTEMS } from '@/estimation/systems'

export default function EstimationPickerPage() {
  return (
    <div className="w-full max-w-[1280px] mx-auto">
      <div className="mb-6 sm:mb-8">
        <h1 className="text-2xl font-semibold text-[var(--uq-ink)]">Estimation</h1>
        <p className="mt-1 text-sm text-[var(--uq-muted)]">
          Choose the build system. Each one opens its own estimate, with quantities, factory time and rates that match how that system is made.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-5">
        {ESTIMATION_SYSTEMS.map((system) => (
          <Link
            key={system.id}
            to={`/estimation/${system.id}`}
            className="group block rounded-[22px] bg-white p-2.5 shadow-[0_10px_30px_rgba(1,1,39,0.08)] ring-1 ring-black/5 transition hover:-translate-y-0.5 hover:shadow-[0_16px_36px_rgba(1,1,39,0.12)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]"
          >
            <div className="relative">
              <span className="absolute left-1/2 top-0 z-10 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--uq-orange)] shadow-sm" aria-hidden />
              <img
                src={system.image}
                alt=""
                className="h-[168px] w-full rounded-[16px] object-cover sm:h-[150px] xl:h-[132px]"
              />
            </div>
            <div className="px-2 pb-3 pt-3">
              <h2 className="flex items-start gap-1.5 text-[13px] font-extrabold leading-snug tracking-wide text-[var(--uq-ink)] xl:text-[12px]">
                <span className="text-[var(--uq-orange)]" aria-hidden>/</span>
                <span>{system.title}</span>
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-slate-500">{system.summary}</p>
            </div>
          </Link>
        ))}
      </div>
    </div>
  )
}
