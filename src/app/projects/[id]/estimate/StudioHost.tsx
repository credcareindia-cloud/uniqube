import { useEffect } from 'react'
import App from '@/studio/App'
import { studioDocumentCss, type StudioMount } from '@/studio/embed'
import { RequestEstimateSync } from '@/components/estimation/RequestEstimateBanner'

export function StudioHost(props: StudioMount) {
  const css = studioDocumentCss()
  useEffect(() => {
    const style = document.createElement('style')
    style.dataset.uqStudio = '1'
    style.textContent = css
    document.head.append(style)
    return () => style.remove()
  }, [css])

  return (
    <div className="studio-root flex h-full min-h-0 flex-col">
      <RequestEstimateSync />
      <div className="min-h-0 flex-1">
        <App embed={props} />
      </div>
    </div>
  )
}
