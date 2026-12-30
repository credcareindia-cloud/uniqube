import { getApiUrl } from '@/config/api'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { WASM_PATH } from './geometry'
import { designToIfc } from './ifc'
import { wallType, type Design } from './model'
import { download, fileName } from './store'

export function downloadIfc(design: Design) {
  download(`${fileName(design.name)}.ifc`, designToIfc(design), 'application/x-step')
}

export function downloadDesign(design: Design) {
  download(`${fileName(design.name)}.uqdesign.json`, JSON.stringify(design), 'application/json')
}

/** Fragments is the format the project viewer opens. Converted here, in the browser. */
export async function downloadFragments(design: Design) {
  const { IfcImporter } = await import('@thatopen/fragments')
  const importer = new IfcImporter()
  importer.wasm = { path: WASM_PATH, absolute: true }
  const bytes = await importer.process({ bytes: new TextEncoder().encode(designToIfc(design)) })
  download(`${fileName(design.name)}.frag`, new Uint8Array(bytes), 'application/octet-stream')
}

export function buildSystemOf(design: Design): 'LGS' | 'PRECAST' | 'HYBRID' {
  let steel = false
  let heavy = false
  for (const item of design.items) {
    if (item.kind !== 'wall') continue
    if (wallType(item.type).section) steel = true
    else heavy = true
  }
  return steel && heavy ? 'HYBRID' : heavy ? 'PRECAST' : 'LGS'
}

export type CreatedProject = { id: string | number; name: string }

/** Sends the design through the same upload as any IFC, so panels, levels and the viewer all work. */
export async function createProject(design: Design, form: { name: string; description: string }, onProgress: (message: string) => void, signal: AbortSignal): Promise<CreatedProject> {
  const body = new FormData()
  body.append('projectName', form.name.trim())
  body.append('projectDescription', form.description.trim())
  body.append('projectStatus', 'ACTIVE')
  body.append('product', design.product)
  body.append('buildSystem', buildSystemOf(design))
  body.append('file_0', new File([designToIfc(design)], `${fileName(form.name)}.ifc`, { type: 'application/x-step' }))
  body.append('category_0', 'other')

  onProgress('Uploading the model')
  const response = await authenticatedFetch(getApiUrl('multi-file-upload'), { method: 'POST', body, signal })
  const started = await response.json().catch(() => null)
  if (!response.ok || !started?.jobId) throw new Error(started?.error || started?.message || `The upload was refused (${response.status}).`)

  for (let misses = 0; ; ) {
    await new Promise((resolve) => window.setTimeout(resolve, 1000))
    signal.throwIfAborted()
    const status = await authenticatedFetch(getApiUrl(`multi-file-status/${started.jobId}`), { signal }).catch(() => null)
    if (!status?.ok) {
      misses += 1
      if (misses > 10) throw new Error('The project is still being processed. Check the projects list in a minute.')
      continue
    }
    misses = 0
    const job = await status.json()
    if (job.status === 'completed' && job.projectData) return job.projectData
    if (job.status === 'failed') throw new Error(job.error || 'The model could not be processed.')
    onProgress(job.message || 'Preparing the model')
  }
}
