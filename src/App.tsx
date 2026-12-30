import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider } from '@/contexts/AuthContext'
import { RBACProvider } from '@/contexts/RBACContext'
import { ProtectedRoute } from '@/components/auth/ProtectedRoute'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { AppLayout } from '@/components/layout/AppLayout'
import { OpsPlaceholderPage } from '@/components/layout/OpsPlaceholderPage'
import LoginPage from '@/app/auth/login/page'
import SignupPage from '@/app/auth/signup/page'
import ProjectsPage from '@/app/projects/page'
import ProjectEstimatePage from '@/app/projects/[id]/estimate/page'
import SystemEstimatePage from '@/app/projects/[id]/estimate/SystemEstimatePage'
import ProjectDetailPage from '@/app/projects/[id]/page'
import ModelDetailPage from '@/app/models/[id]/page'
import NotificationsPage from '@/app/notifications/page'
import ViewerPage from '@/app/projects/[id]/viewer-engine/ViewerPage'
import ElementReportPage from '@/app/projects/[id]/element-report/page'
import NotFoundPage from '@/app/not-found/page'
import QuotePage from '@/app/site/QuotePage'
import RequestsPage from '@/app/requests/page'
import SettingsPage from '@/app/settings/page'
import EstimationPickerPage from '@/app/estimation/page'
import AnalyticsPage from '@/app/analytics/page'
import SystemEstimatesPage from '@/app/estimation/system/page'
import ConnectAuthorizePage from '@/app/connect/authorize/page'
import './App.css'

// Carries the 3D factory, so it only loads when opened.
const ProductionPage = lazy(() => import('@/app/production/entry'))
const DesigningPage = lazy(() => import('@/app/production/design/page'))

function withLayout(page: ReactNode) {
  return (
    <ProtectedRoute>
      <AppLayout>{page}</AppLayout>
    </ProtectedRoute>
  )
}

function App() {
  return (
    <AuthProvider>
      <RBACProvider>
        <Router>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />

            <Route path="/" element={<Navigate to="/projects" replace />} />
            <Route path="/quote" element={<QuotePage />} />
            <Route path="/dashboard" element={<Navigate to="/projects" replace />} />
            <Route path="/requests" element={<Navigate to="/estimation/requests" replace />} />
            <Route path="/estimation/requests" element={withLayout(<PermissionGate permission="estimate.view"><RequestsPage /></PermissionGate>)} />
            <Route path="/estimation/final" element={<Navigate to="/estimation" replace />} />
            <Route path="/estimation/rough" element={<Navigate to="/estimation" replace />} />
            <Route path="/estimation" element={withLayout(<PermissionGate permission="estimate.view"><EstimationPickerPage /></PermissionGate>)} />
            <Route path="/estimation/:system" element={withLayout(<PermissionGate permission="estimate.view"><SystemEstimatesPage /></PermissionGate>)} />
            <Route path="/modeling/*" element={<Navigate to="/estimation" replace />} />
            <Route path="/connect/authorize" element={<ProtectedRoute><ConnectAuthorizePage /></ProtectedRoute>} />
            <Route path="/production" element={withLayout(<PermissionGate permission="production"><Suspense fallback={<p className="p-6 text-sm text-[var(--uq-muted)]" role="status">Loading the factory…</p>}><ProductionPage /></Suspense></PermissionGate>)} />
            <Route path="/production/design" element={withLayout(<PermissionGate permission="production"><Suspense fallback={<p className="p-6 text-sm text-[var(--uq-muted)]" role="status">Loading the design tools…</p>}><DesigningPage /></Suspense></PermissionGate>)} />
            <Route path="/analytics" element={withLayout(<PermissionGate permission="projects.view"><AnalyticsPage /></PermissionGate>)} />
            <Route path="/projects" element={withLayout(<PermissionGate permission="projects.view"><ProjectsPage /></PermissionGate>)} />
            <Route path="/projects/:id" element={withLayout(<PermissionGate permission="projects.view"><ProjectDetailPage /></PermissionGate>)} />
            <Route
              path="/projects/:id/estimate/lgs"
              element={
                <ProtectedRoute>
                  <PermissionGate permission="estimate.view">
                    <SystemEstimatePage systemId="lgs" />
                  </PermissionGate>
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id/estimate/precast"
              element={
                <ProtectedRoute>
                  <PermissionGate permission="estimate.view">
                    <SystemEstimatePage systemId="precast" />
                  </PermissionGate>
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id/estimate/hybrid"
              element={
                <ProtectedRoute>
                  <PermissionGate permission="estimate.view">
                    <SystemEstimatePage systemId="hybrid" />
                  </PermissionGate>
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id/estimate/pods"
              element={
                <ProtectedRoute>
                  <PermissionGate permission="estimate.view">
                    <SystemEstimatePage systemId="pods" />
                  </PermissionGate>
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id/estimate/*"
              element={
                <ProtectedRoute>
                  <PermissionGate permission="estimate.view">
                    <ProjectEstimatePage />
                  </PermissionGate>
                </ProtectedRoute>
              }
            />
            <Route
              path="/projects/:id/viewer-engine"
              element={withLayout(<PermissionGate permission="viewer"><ViewerPage /></PermissionGate>)}
            />
            <Route path="/projects/:id/element-report" element={<ElementReportPage />} />
            <Route
              path="/projects/:id/manufacturing"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Manufacturing"
                  description="Track factory production status, pod batches, and QA gates for this project."
                />
              )}
            />
            <Route
              path="/projects/:id/shipments"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Shipments"
                  description="Vessel, container, and ETA tracking for outbound pods on this project."
                />
              )}
            />
            <Route
              path="/projects/:id/site-progress"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Site Progress"
                  description="Installation rates, received-vs-installed panels, and forecast completion for this site."
                />
              )}
            />
            <Route
              path="/projects/:id/documents"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Documents"
                  description="Drawings, logistics packs, and site reports for this project."
                />
              )}
            />
            <Route
              path="/projects/:id/quality"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Quality Control"
                  description="QC checklists and non-conformance tracking for this project."
                />
              )}
            />
            <Route
              path="/projects/:id/reports"
              element={withLayout(
                <OpsPlaceholderPage
                  title="Reports"
                  description="Progress, logistics, and installation forecast reports for this project."
                />
              )}
            />
            <Route path="/models/:id" element={withLayout(<ModelDetailPage />)} />
            <Route path="/settings" element={withLayout(<SettingsPage />)} />
            <Route path="/profile" element={<Navigate to="/settings?tab=profile" replace />} />
            <Route path="/admin" element={<Navigate to="/settings?tab=admin" replace />} />
            <Route path="/notifications" element={withLayout(<PermissionGate permission="alerts"><NotificationsPage /></PermissionGate>)} />

            {/* Legacy global ops URLs → projects list */}
            <Route path="/manufacturing" element={<Navigate to="/projects" replace />} />
            <Route path="/shipments" element={<Navigate to="/projects" replace />} />
            <Route path="/site-progress" element={<Navigate to="/projects" replace />} />
            <Route path="/digital-twin" element={<Navigate to="/projects" replace />} />
            <Route path="/documents" element={<Navigate to="/projects" replace />} />
            <Route path="/quality" element={<Navigate to="/projects" replace />} />
            <Route path="/reports" element={<Navigate to="/projects" replace />} />

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Router>
      </RBACProvider>
    </AuthProvider>
  )
}

export default App
