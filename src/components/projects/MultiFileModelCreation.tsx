import { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { Upload, FileText, CheckCircle, AlertCircle, Loader2, AlertTriangle, X, Trash2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { getApiUrl } from '@/config/api'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { useNotifications } from '@/hooks/useNotifications'
import { ProcessingSkeleton } from '@/components/ui/Skeletons'
import type { BuildSystem, ProjectStage } from '@/services/api'
import { PRODUCTS, type ProductId } from '@/products'

interface MultiFileModelCreationProps {
  onProjectCreated?: (project: any) => void
  onClose?: () => void
  /**
   * Attach the model to this project rather than creating a new one.
   *
   * This is how a tender gets its first model: the project already exists and was
   * named when the estimate was raised, so the name and build system are fixed and
   * only the files are collected here.
   */
  existingProject?: { id: number; name: string; buildSystem?: BuildSystem }
  defaultProduct?: ProductId | null
}

interface SelectedFile {
  id: string
  file: File
  category: 'structure' | 'mep' | 'electrical' | 'other'
}

interface UploadStatus {
  status: 'idle' | 'uploading' | 'processing' | 'success' | 'error'
  message?: string
  progress?: number
  project?: any
}

interface ProcessingStatus {
  id?: string // Backend returns 'id'
  jobId?: string // Frontend uses 'jobId' for polling
  status: 'processing' | 'completed' | 'failed'
  progress: number
  message: string
  projectData?: any
  error?: string
}

const STAGE_OPTIONS: { value: ProjectStage; label: string }[] = [
  { value: 'TENDER', label: 'Tender' },
  { value: 'PROJECT', label: 'Project' },
]

const BUILD_SYSTEM_OPTIONS: { value: BuildSystem; label: string }[] = [
  { value: 'LGS', label: 'LGS' },
  { value: 'PRECAST', label: 'Precast' },
  { value: 'HYBRID', label: 'Hybrid' },
]

async function uploadProjectDocuments(projectId: number | string | undefined, files: File[]) {
  if (!projectId || files.length === 0) return
  for (const file of files) {
    const body = new FormData()
    body.set('name', file.name)
    body.set('category', 'DRAWINGS')
    body.set('file', file, file.name)
    const res = await authenticatedFetch(getApiUrl(`documents/${projectId}`), { method: 'POST', body })
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      throw new Error(data.error || data.message || `Could not upload ${file.name}`)
    }
  }
}

const FILE_CATEGORIES = {
  structure: { label: 'Structure', color: 'bg-blue-100 text-blue-800', icon: '🏗️' },
  mep: { label: 'MEP (Plumbing)', color: 'bg-green-100 text-green-800', icon: '🔧' },
  electrical: { label: 'Electrical', color: 'bg-yellow-100 text-yellow-800', icon: '⚡' },
  other: { label: 'Other', color: 'bg-gray-100 text-gray-800', icon: '📁' }
}

export function MultiFileModelCreation({
  onProjectCreated,
  onClose,
  existingProject,
  defaultProduct = null,
}: MultiFileModelCreationProps) {
  const { refetch } = useNotifications()
  const [formData, setFormData] = useState({
    projectName: existingProject?.name ?? '',
    projectDescription: '',
    projectStatus: 'ACTIVE' as const,
    buildSystem: existingProject?.buildSystem ?? ('LGS' as BuildSystem),
    product: (defaultProduct ?? '') as ProductId | '',
    // Attaching a model to an existing tender is always a project-stage action.
    stage: (existingProject ? 'PROJECT' : 'TENDER') as ProjectStage,
  })
  const [selectedFiles, setSelectedFiles] = useState<SelectedFile[]>([])
  const [documentFiles, setDocumentFiles] = useState<File[]>([])
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>({ status: 'idle' })
  const [dragActive, setDragActive] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)

  const isTenderCreate = !existingProject && formData.stage === 'TENDER'

  // Processing status (same as single file upload)
  const [processingStatus, setProcessingStatus] = useState<ProcessingStatus | null>(null)
  const [showProcessingModal, setShowProcessingModal] = useState(false)
  const [processingInBackground, setProcessingInBackground] = useState(false)

  // Only block navigation during the actual file upload; backend processing is background-safe
  const isProcessing = uploadStatus.status === 'uploading'

  // Prevent page navigation during upload only
  useEffect(() => {
    if (isProcessing) {
      const handleBeforeUnload = (e: BeforeUnloadEvent) => {
        e.preventDefault()
        e.returnValue = 'Upload in progress. Are you sure you want to leave?'
        return e.returnValue
      }

      window.addEventListener('beforeunload', handleBeforeUnload)
      return () => window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [isProcessing])

  // Poll for multi-file processing status (matching single file pattern)
  useEffect(() => {
    let interval: NodeJS.Timeout
    if (processingStatus && processingStatus.status === 'processing') {
      console.log('🔄 Starting background polling for multi-file processing status...', processingStatus.jobId)
      console.log('🔍 Processing status object:', processingStatus)
      interval = setInterval(async () => {
        try {
          const response = await fetch(getApiUrl(`multi-file-status/${processingStatus.jobId || processingStatus.id}`), {
            headers: {
              'Authorization': `Bearer ${localStorage.getItem('auth_token')}`
            }
          })

          console.log('🔍 Polling status for jobId:', processingStatus.jobId, 'Response status:', response.status)

          if (response.ok) {
            const status = await response.json()
            console.log('📊 Processing status update:', status)
            console.log('🔍 Job status:', status.status, 'Progress:', status.progress, 'Message:', status.message)

            // Update processing status (same as single file upload - direct assignment)
            console.log('🔄 Updating processing status:', status)
            setProcessingStatus(status)

            if (status.status === 'completed') {
              console.log('✅ Processing completed! Project created successfully')

              // Project created successfully!
              setUploadStatus({
                status: 'success',
                message: 'Project created successfully!',
                project: status.projectData
              })

              // Backend automatically creates success notification
              // Refetch notifications immediately to show the new notification
              refetch().catch(err => console.error('Failed to refetch notifications:', err))

              // Conditional redirect based on user choice
              if (!processingInBackground) {
                // User didn't click "Continue in Background" - redirect to project
                console.log('🔄 Redirecting to project page (user stayed on modal)...')
                if (onProjectCreated && status.projectData) {
                  void uploadProjectDocuments(status.projectData.id, documentFiles).finally(() => {
                    onProjectCreated(status.projectData)
                  })
                }
              } else {
                // User clicked "Continue in Background" - no redirect, just notification
                console.log('📱 No redirect (user chose to continue in background)')
                console.log('🔔 Notification will appear in navbar/sidebar from backend')
              }

              // Reset background processing state
              setProcessingInBackground(false)

              // Stop polling since processing is complete
              clearInterval(interval)
            } else if (status.status === 'failed') {
              setUploadStatus({
                status: 'error',
                message: status.error || 'Processing failed'
              })
              setShowProcessingModal(false)
              setProcessingInBackground(false)

              // Backend automatically creates failure notification
              // Refetch notifications immediately to show the failure notification
              refetch().catch(err => console.error('Failed to refetch notifications:', err))

              clearInterval(interval)
            }
          } else {
            console.error('❌ Failed to fetch processing status:', response.status, response.statusText)
            const errorText = await response.text()
            console.error('❌ Error response:', errorText)

            if (response.status === 404) {
              console.warn('⚠️ Job not found - it may have been completed and cleaned up')
              // Stop polling if job not found
              clearInterval(interval)
            }
          }
        } catch (err) {
          console.error('Failed to check processing status:', err)
        }
      }, 1000) // Poll every 1 second for smoother progress updates
    }

    return () => {
      if (interval) {
        console.log('🛑 Stopping polling interval')
        clearInterval(interval)
      }
    }
  }, [processingStatus?.jobId, processingStatus?.id, processingStatus?.status]) // Match single file pattern - depend on both ID formats and status

  // Auto-detect file category based on filename
  const detectFileCategory = (filename: string): SelectedFile['category'] => {
    const name = filename.toLowerCase()
    if (name.includes('mep') || name.includes('plumb') || name.includes('hvac') || name.includes('pipe')) {
      return 'mep'
    }
    if (name.includes('elect') || name.includes('power') || name.includes('light')) {
      return 'electrical'
    }
    if (name.includes('struct') || name.includes('frame') || name.includes('beam') || name.includes('column')) {
      return 'structure'
    }
    return 'other'
  }

  const handleFileChange = (files: FileList) => {
    const newFiles: SelectedFile[] = Array.from(files).map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      file,
      category: detectFileCategory(file.name)
    }))

    setSelectedFiles(prev => [...prev, ...newFiles])

    // Auto-generate project name from first file if empty
    if (!existingProject && !formData.projectName && newFiles.length > 0) {
      const baseName = newFiles[0].file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ')
      const capitalizedName = baseName.charAt(0).toUpperCase() + baseName.slice(1)
      setFormData(prev => ({ ...prev, projectName: capitalizedName }))
    }
  }

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)

    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files)
    }
  }

  const removeFile = (fileId: string) => {
    setSelectedFiles(prev => prev.filter(f => f.id !== fileId))
  }

  const updateFileCategory = (fileId: string, category: SelectedFile['category']) => {
    setSelectedFiles(prev => prev.map(f =>
      f.id === fileId ? { ...f, category } : f
    ))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    if (!formData.projectName.trim()) {
      alert('Please provide a project name')
      return
    }
    if (!existingProject && !formData.product) {
      alert('Please select a product')
      return
    }

    // Tender: create the project record only. No model — that comes later from
    // Project Details when the job is won.
    if (isTenderCreate) {
      try {
        setUploadStatus({ status: 'uploading', progress: 0, message: 'Creating tender…' })
        const res = await authenticatedFetch(getApiUrl('projects'), {
          method: 'POST',
          body: JSON.stringify({
            name: formData.projectName.trim(),
            description: formData.projectDescription.trim() || undefined,
            buildSystem: formData.buildSystem,
            product: formData.product,
            status: 'PLANNING',
          }),
        })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) {
          throw new Error(body.error || body.message || `Failed to create tender (${res.status})`)
        }
        await uploadProjectDocuments(body.id, documentFiles)
        setUploadStatus({ status: 'success', project: body, message: 'Tender created' })
        onProjectCreated?.(body)
        onClose?.()
      } catch (err) {
        setUploadStatus({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to create tender',
        })
      }
      return
    }

    if (selectedFiles.length === 0) {
      alert('Please select at least one IFC file')
      return
    }

    try {
      setUploadStatus({ status: 'uploading', progress: 0 })

      const formDataToSend = new FormData()
      formDataToSend.append('projectName', formData.projectName.trim())
      formDataToSend.append('projectDescription', formData.projectDescription.trim())
      formDataToSend.append('projectStatus', formData.projectStatus)
      formDataToSend.append('buildSystem', formData.buildSystem)
      if (formData.product) formDataToSend.append('product', formData.product)
      if (existingProject) {
        formDataToSend.append('projectId', String(existingProject.id))
      }

      // Add files with their categories
      selectedFiles.forEach((selectedFile, index) => {
        formDataToSend.append(`file_${index}`, selectedFile.file)
        formDataToSend.append(`category_${index}`, selectedFile.category)
      })

      // Use XMLHttpRequest for upload progress tracking (same as single file upload)
      const result = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest()

        // Track upload progress (with fallback for missing e.total)
        let lastProgressUpdate = 0
        xhr.upload.addEventListener('progress', (e) => {
          // Calculate total size from all selected files as fallback
          const totalSize = selectedFiles.reduce((sum, f) => sum + f.file.size, 0)
          const total = (e.total && e.total > 0) ? e.total : totalSize
          const loaded = e.loaded || 0
          const percentComplete = Math.max(0, Math.min(100, Math.round((loaded / total) * 100)))

          // Throttle updates to avoid overwhelming React (update every 1% or every 100ms)
          const now = Date.now()
          if (percentComplete !== lastProgressUpdate && (percentComplete % 1 === 0 || now - lastProgressUpdate > 100)) {
            console.log(`📤 Upload progress: ${percentComplete}% (${loaded}/${total} bytes)`)
            lastProgressUpdate = percentComplete

            // Force immediate state updates with visual feedback
            setUploadProgress(percentComplete)
            setUploadStatus({
              status: 'uploading',
              message: `Uploading files... ${percentComplete}%`,
              progress: percentComplete
            })

            // Debug: Force DOM update by finding progress bar and updating directly
            setTimeout(() => {
              const progressBars = document.querySelectorAll('[style*="width:"]')
              progressBars.forEach(bar => {
                if (bar.parentElement?.classList.contains('bg-slate-100')) {
                  (bar as HTMLElement).style.width = `${percentComplete}%`
                }
              })
            }, 0)
          }
        })

        xhr.addEventListener('load', () => {
          console.log('📥 Upload complete! Status:', xhr.status)
          if (xhr.status >= 200 && xhr.status < 300) {
            // Ensure 100% is shown before switching to processing
            setUploadProgress(100)
            setUploadStatus({ status: 'uploading', message: 'Uploading files...', progress: 100 })
            console.log('📊 Response received:', xhr.response)
            resolve(xhr.response)
          } else {
            console.error('❌ Upload failed with status:', xhr.status)
            reject(new Error(`Upload failed with status ${xhr.status}`))
          }
        })

        xhr.addEventListener('error', () => {
          console.error('❌ Network error during upload')
          reject(new Error('Upload failed'))
        })
        xhr.addEventListener('abort', () => {
          console.warn('⏹️ Upload aborted by user')
          reject(new Error('Upload aborted'))
        })

        xhr.open('POST', getApiUrl('multi-file-upload'))
        xhr.responseType = 'json'

        // Add authentication token to request
        const token = localStorage.getItem('auth_token')
        if (token) {
          xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        }

        xhr.send(formDataToSend)
      })
      console.log('✅ Multi-file upload started:', result)

      // Check if we have a valid jobId before starting polling
      if (result.jobId) {
        console.log('🔄 Starting processing with jobId:', result.jobId)
        console.log('📊 Initial job status:', result.status, 'progress:', result.progress)
        console.log('📊 Full result object:', result)

        // Start processing status polling (matching single file pattern)
        setProcessingStatus({
          jobId: result.jobId,
          status: 'processing',
          progress: result.progress || 10,
          message: result.message || 'Processing files...'
        })

        setShowProcessingModal(true)
        setUploadStatus({
          status: 'processing',
          message: 'Processing files...',
          progress: result.progress || 0
        })
      } else {
        console.error('❌ No jobId returned from multi-file upload:', result)
        throw new Error('No job ID returned from server')
      }
    } catch (error) {
      console.error('Error creating project:', error)
      setUploadStatus({
        status: 'error',
        message: error instanceof Error ? error.message : 'Failed to create project'
      })
    }
  }

  const resetForm = () => {
    setFormData({
      projectName: '',
      projectDescription: '',
      projectStatus: 'ACTIVE',
      buildSystem: 'LGS',
      product: (defaultProduct ?? '') as ProductId | '',
      stage: 'TENDER'
    })
    setSelectedFiles([])
    setDocumentFiles([])
    setUploadStatus({ status: 'idle' })
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes'
    const k = 1024
    const sizes = ['Bytes', 'KB', 'MB', 'GB']
    const i = Math.floor(Math.log(bytes) / Math.log(k))
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i]
  }

  const modalContent = (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-end justify-center p-0 sm:items-center sm:p-4 z-[9999]">
      <Card className="max-w-2xl w-full max-h-[92dvh] overflow-y-auto rounded-t border-slate-200 bg-white shadow-lg sm:rounded">
        <CardContent className="p-4 sm:p-6">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                {existingProject
                  ? 'Upload model'
                  : isTenderCreate
                    ? 'Create tender'
                    : 'Create project'}
              </h2>
            </div>
            {onClose && (
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                disabled={isProcessing}
                className="flex min-h-11 min-w-11 items-center justify-center gap-2"
                title={isProcessing ? 'Cannot close during upload/processing' : 'Close'}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          {uploadStatus.status === 'idle' && (
            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Project Details */}
              <div className="space-y-4">
                {existingProject ? (
                  <div className="rounded border border-slate-200 bg-slate-50 px-4 py-3">
                    <div className="text-xs uppercase tracking-wide text-slate-500">
                      Attaching the model to
                    </div>
                    <div className="text-sm font-semibold text-slate-900">
                      {existingProject.name}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Once the model is processed this moves from tender to project stage.
                    </p>
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">
                        Project Name *
                      </label>
                      <input
                        type="text"
                        value={formData.projectName}
                        onChange={(e) =>
                          setFormData((prev) => ({ ...prev, projectName: e.target.value }))
                        }
                        className="w-full px-4 py-3 bg-white border border-slate-300 rounded text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent transition-all"
                        placeholder="Enter project name"
                        required
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-slate-700 mb-2">
                        Stage *
                      </label>
                      <select
                        value={formData.stage}
                        onChange={(e) =>
                          setFormData((prev) => ({
                            ...prev,
                            stage: e.target.value as ProjectStage,
                          }))
                        }
                        className="w-full px-4 py-3 bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent transition-all"
                      >
                        {STAGE_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div className={existingProject ? 'hidden' : undefined}>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Description
                  </label>
                  <textarea
                    value={formData.projectDescription}
                    onChange={(e) => setFormData(prev => ({ ...prev, projectDescription: e.target.value }))}
                    className="w-full px-4 py-3 bg-white border border-slate-300 rounded text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent transition-all resize-none"
                    placeholder="Enter project description (optional)"
                    rows={3}
                  />
                </div>

                <div className={existingProject ? 'hidden' : undefined}>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Product *
                  </label>
                  <select
                    value={formData.product}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, product: e.target.value as ProductId | '' }))
                    }
                    className="w-full px-4 py-3 bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent transition-all"
                    required
                  >
                    <option value="">Select a product</option>
                    {PRODUCTS.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={existingProject ? 'hidden' : undefined}>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Build system *
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {BUILD_SYSTEM_OPTIONS.map((option) => {
                      const selected = formData.buildSystem === option.value
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setFormData(prev => ({ ...prev, buildSystem: option.value }))}
                          aria-pressed={selected}
                          className={`text-left p-3 rounded border-2 transition-colors ${selected
                              ? 'border-[var(--uq-orange)] bg-[var(--uq-orange-soft)]'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                        >
                          <div className="text-sm font-semibold text-slate-900">{option.label}</div>
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Status field removed - projects default to ACTIVE */}
                {/* <div>
                  <label className="block text-sm font-medium text-slate-700 mb-2">
                    Status
                  </label>
                  <select
                    value={formData.projectStatus}
                    onChange={(e) => setFormData(prev => ({ ...prev, projectStatus: e.target.value as any }))}
                    className="w-full px-4 py-3 bg-white border border-slate-300 rounded text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-500 focus:border-transparent transition-all"
                  >
                    <option value="PLANNING">Planning</option>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                  </select>
                </div> */}
              </div>

              {/* File Upload — only for project stage (or attaching to an existing tender) */}
              {!isTenderCreate && (
                <>
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-2">
                      IFC Model Files *
                    </label>
                    <div
                      className={`relative border-2 border-dashed rounded p-8 transition-all ${dragActive
                          ? 'border-slate-500 bg-slate-100'
                          : selectedFiles.length > 0
                            ? 'border-green-500 bg-green-50'
                            : 'border-slate-300 bg-slate-50'
                        }`}
                      onDragEnter={handleDrag}
                      onDragLeave={handleDrag}
                      onDragOver={handleDrag}
                      onDrop={handleDrop}
                    >
                      <input
                        type="file"
                        accept=".frag,.ifc"
                        multiple
                        onChange={(e) => e.target.files && handleFileChange(e.target.files)}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />

                      <div className="text-center">
                        {selectedFiles.length > 0 ? (
                          <div className="space-y-3">
                            <CheckCircle className="h-12 w-12 text-green-600 mx-auto" />
                            <div className="text-slate-900 font-semibold text-lg">
                              {selectedFiles.length} file{selectedFiles.length !== 1 ? 's' : ''} selected
                            </div>
                            <div className="text-slate-600">
                              {selectedFiles.reduce((total, f) => total + f.file.size, 0) > 0 &&
                                formatFileSize(selectedFiles.reduce((total, f) => total + f.file.size, 0))
                              }
                            </div>
                            <Badge variant="success">Ready for Upload</Badge>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <Upload className="h-12 w-12 text-slate-400 mx-auto" />
                            <div className="text-slate-900 font-semibold text-lg">Drop your IFC files here</div>
                            <div className="text-slate-600">or click to browse</div>
                            <Badge variant="secondary">Accepted: .IFC Files Only</Badge>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {selectedFiles.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-medium text-slate-700">Selected Files</h3>
                      <div className="space-y-2 max-h-60 overflow-y-auto">
                        {selectedFiles.map((selectedFile) => (
                          <div key={selectedFile.id} className="flex items-center justify-between p-3 bg-slate-50 rounded">
                            <div className="flex items-center space-x-3 flex-1">
                              <FileText className="h-5 w-5 text-slate-400" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm font-medium text-slate-900 truncate">
                                  {selectedFile.file.name}
                                </p>
                                <p className="text-xs text-slate-500">
                                  {formatFileSize(selectedFile.file.size)}
                                </p>
                              </div>
                              <select
                                value={selectedFile.category}
                                onChange={(e) => updateFileCategory(selectedFile.id, e.target.value as SelectedFile['category'])}
                                className="text-xs px-2 py-1 border border-slate-300 rounded"
                              >
                                {Object.entries(FILE_CATEGORIES).map(([key, cat]) => (
                                  <option key={key} value={key}>
                                    {cat.icon} {cat.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => removeFile(selectedFile.id)}
                              className="ml-2 text-slate-400 hover:text-slate-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {!existingProject && (
                <div className="space-y-2">
                  <label className="block text-sm font-medium text-slate-700">
                    Drawings and documents
                  </label>
                  <label className="relative flex min-h-11 cursor-pointer flex-wrap items-center gap-3 rounded border border-dashed border-slate-300 bg-slate-50 px-4 py-3">
                    <input
                      type="file"
                      multiple
                      accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.dxf,.ifc,.doc,.docx,.xls,.xlsx,.zip,.txt"
                      onChange={(e) => setDocumentFiles(Array.from(e.target.files ?? []))}
                      className="sr-only"
                    />
                    <span className="text-sm font-medium text-slate-900">Add drawings and documents</span>
                    <span className="ml-auto rounded bg-[#010127] px-3 py-1.5 text-xs font-semibold text-white">Choose files</span>
                  </label>
                  {documentFiles.length > 0 && (
                    <p className="text-xs text-slate-500">
                      {documentFiles.length} document{documentFiles.length === 1 ? '' : 's'} selected
                    </p>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-col-reverse gap-3 pt-4 sm:flex-row sm:space-x-3">
                <Button
                  type="submit"
                  disabled={
                    !formData.projectName.trim() ||
                    (!existingProject && !formData.product) ||
                    (!isTenderCreate && selectedFiles.length === 0)
                  }
                  className="flex-1 flex items-center justify-center gap-2"
                >
                  <FileText className="h-4 w-4" />
                  {existingProject
                    ? 'Upload model'
                    : isTenderCreate
                      ? 'Create tender'
                      : 'Create project with model'}
                </Button>

                {onClose && (
                  <Button
                    variant="outline"
                    onClick={onClose}
                  >
                    Cancel
                  </Button>
                )}
              </div>
            </form>
          )}

          {/* Minimal Upload Status */}
          {uploadStatus.status === 'uploading' && (
            <div className="space-y-4">
              {/* Clean Status Header */}
              <div className="flex items-center justify-center space-x-3 p-4 bg-slate-50 rounded">
                <Loader2 className="h-6 w-6 text-slate-600 animate-spin" />
                <span className="text-slate-900 font-medium">
                  {uploadStatus.message || 'Uploading model...'}
                </span>
              </div>

              {/* Minimal Progress Bar */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-500">Progress</span>
                  <span className="text-slate-900 font-medium">{uploadStatus.progress || 0}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2">
                  <div
                    className="h-full bg-slate-600 rounded-full transition-all duration-300"
                    style={{ width: `${uploadStatus.progress || 0}%` }}
                  />
                </div>
                {selectedFiles.length > 0 && (
                  <div className="text-center text-slate-500 text-xs">
                    {selectedFiles.length} files selected
                  </div>
                )}
              </div>
            </div>
          )}


          {/* Success/Error States */}
          {uploadStatus.status === 'success' && (
            <div className="space-y-4">
              <div className="flex items-center space-x-3 p-4 bg-slate-50 rounded">
                <CheckCircle className="h-6 w-6 text-slate-600" />
                <span className="text-slate-900 font-medium">{uploadStatus.message}</span>
              </div>

              {uploadStatus.project && (
                <div className="p-4 bg-slate-50 rounded">
                  <h3 className="text-slate-900 font-medium mb-2">Project Created</h3>
                  <div className="text-slate-600 text-sm space-y-1">
                    <p><span className="font-medium">Name:</span> {uploadStatus.project.name}</p>
                    <p><span className="font-medium">ID:</span> {uploadStatus.project.id}</p>
                  </div>
                </div>
              )}

              <div className="flex space-x-3">
                <Button
                  onClick={() => window.location.href = `/projects/${uploadStatus.project?.id}`}
                  className="flex-1"
                >
                  View Project
                </Button>

                <Button
                  variant="outline"
                  onClick={resetForm}
                >
                  Create Another
                </Button>
              </div>
            </div>
          )}

          {uploadStatus.status === 'error' && (
            <div className="space-y-4">
              <div className="flex items-center space-x-3 p-4 bg-slate-50 rounded">
                <AlertCircle className="h-6 w-6 text-slate-600" />
                <span className="text-slate-900 font-medium">{uploadStatus.message}</span>
              </div>

              <Button
                variant="outline"
                onClick={resetForm}
                className="w-full border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                Try Again
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )

  // Processing Modal for real-time status updates (copied from single file upload)
  const processingModal = showProcessingModal && processingStatus && (
    <div className="fixed inset-0 bg-slate-900/20 backdrop-blur-sm flex items-center justify-center z-50">
      <Card className="w-full max-w-md mx-4 bg-white border border-slate-200 shadow-xl">
        <CardContent className="p-6">
          <div className="text-center space-y-4">
            {/* Icon with File Count Badge */}
            <div className="flex items-center justify-center mb-2">
              {processingStatus.status === 'processing' && (
                <ProcessingSkeleton />
              )}
              {processingStatus.status === 'completed' && (
                <CheckCircle className="h-12 w-12 text-green-600" />
              )}
              {processingStatus.status === 'failed' && (
                <AlertCircle className="h-12 w-12 text-red-600" />
              )}
            </div>

            {/* Adaptive Messaging */}
            <div className="space-y-2">
              <h3 className="text-lg font-semibold text-slate-900">
                {processingStatus.status === 'processing' && (
                  selectedFiles.length === 1
                    ? 'Processing Your Model'
                    : `Processing ${selectedFiles.length} Models`
                )}
                {processingStatus.status === 'completed' && 'Project Created'}
                {processingStatus.status === 'failed' && 'Processing Failed'}
              </h3>

              {processingStatus.status === 'processing' && (
                <p className="text-slate-600 text-sm">
                  {selectedFiles.length === 1
                    ? 'Analyzing your IFC file and preparing your project. This usually takes a few minutes.'
                    : `Analyzing ${selectedFiles.length} IFC files and preparing your project. This may take a few minutes.`
                  }
                </p>
              )}

              {processingStatus.status === 'completed' && (
                <p className="text-slate-600 text-sm">
                  {selectedFiles.length === 1
                    ? 'Your project is ready to explore.'
                    : `Your project with ${selectedFiles.length} models is ready to explore.`
                  }
                </p>
              )}

              {processingStatus.status === 'failed' && (
                <p className="text-slate-600 text-sm">
                  {processingStatus.error || 'Something went wrong during processing.'}
                </p>
              )}
            </div>

            {/* Clean Overall Progress */}
            {(processingStatus.status === 'processing' || processingStatus.status === 'completed') && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-slate-500">Progress</span>
                  <span className="text-slate-900 font-medium">{processingStatus.progress}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-3">
                  <div
                    className="h-full bg-slate-600 rounded-full transition-all duration-500 ease-out"
                    style={{ width: `${processingStatus.progress}%` }}
                    data-progress={processingStatus.progress}
                  />
                </div>
                {/* Simple status message */}
                <div className="text-center text-xs text-slate-500">
                  {processingStatus.message || 'Processing...'}
                </div>
              </div>
            )}

            {/* Success state */}
            {processingStatus.status === 'completed' && (
              <div className="text-slate-500 text-xs">
                Redirecting to projects page...
              </div>
            )}

            {/* Error state */}
            {processingStatus.status === 'failed' && (
              <Button
                variant="outline"
                onClick={() => {
                  setShowProcessingModal(false)
                  setProcessingStatus(null)
                  resetForm()
                }}
                className="w-full border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                Try Again
              </Button>
            )}

            {/* Background option */}
            {processingStatus.status === 'processing' && (
              <Button
                variant="outline"
                onClick={() => {
                  setShowProcessingModal(false)
                  setProcessingInBackground(true)
                  // Keep processing in background
                }}
                className="w-full border-slate-200 text-slate-600 hover:bg-slate-50"
              >
                Continue in Background
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  )

  return createPortal(
    <>
      {/* Only show the main modal if processing modal is not active and not processing in background */}
      {!showProcessingModal && !processingInBackground && modalContent}
      {processingModal}
    </>,
    document.body
  )
}
