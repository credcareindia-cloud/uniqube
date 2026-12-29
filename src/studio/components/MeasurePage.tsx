import { useEffect, useState } from 'react'
import { loadPdf, renderPdfPage } from '../lib/pdfAnalyze'
import { useAppStore } from '../store'

export function MeasurePage({ onBack }: { onBack: () => void }) {
  const target = useAppStore((s) => s.measureTarget)
  const documents = useAppStore((s) => s.documents)
  const measurements = useAppStore((s) => s.measurements)
  const doc = documents.find((item) => item.id === target?.fileId) ?? null
  const [image, setImage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setImage(null)
    setError(null)
    if (!target) {
      setError('No page is selected for measurement. Open a drawing and choose Measure this page.')
      return
    }
    if (!doc) {
      setError('The drawing for this measurement is not in this project.')
      return
    }
    if (!doc.file || doc.file.size === 0) {
      setError('This drawing file is not stored. Add the PDF again, then measure.')
      return
    }
    const stored = doc.analysis?.pages.find((page) => page.pageNumber === target.pageNumber)?.imageDataUrl
    if (stored) {
      setImage(stored)
      return
    }
    void loadPdf(doc.file)
      .then(async (pdf) => {
        const url = await renderPdfPage(pdf, target.pageNumber, 1400)
        await pdf.cleanup()
        if (!cancelled) setImage(url)
      })
      .catch((reason) => {
        if (!cancelled) setError(reason instanceof Error ? reason.message : 'Could not open this page for measurement.')
      })
    return () => {
      cancelled = true
    }
  }, [doc, target])

  const pageMeasurements = measurements.filter((item) => item.fileId === target?.fileId && item.pageNumber === target?.pageNumber)

  return (
    <main className="doc-page measure-page" data-measure="1">
      <header>
        <h1>Measure</h1>
        <p>
          {doc && target ? `${doc.name}, page ${target.pageNumber}.` : 'Measurement view.'} This page shows the selected sheet and the measurements already taken on it.
        </p>
        <button type="button" className="os-btn" onClick={onBack}>
          Back to Documents
        </button>
      </header>
      {error ? <p className="os-error">{error}</p> : null}
      {image ? <img src={image} alt={doc ? `${doc.name} page ${target?.pageNumber}` : 'Drawing page'} className="measure-page__sheet" /> : null}
      <section>
        <h2>Measurements on this page</h2>
        {pageMeasurements.length ? (
          <ul>
            {pageMeasurements.map((item) => (
              <li key={item.id}>
                {item.label || item.elementId} · {item.source}
              </li>
            ))}
          </ul>
        ) : (
          <p>No measurements on this page yet. Use the drawing tools after the scale is confirmed.</p>
        )}
      </section>
    </main>
  )
}
