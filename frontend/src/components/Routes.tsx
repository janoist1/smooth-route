import React, { Suspense, lazy } from 'react'
import { Routes as RouterRoutes, Route } from 'react-router-dom'
import { RequireAdmin } from 'modules/auth'
import HomePage from './HomePage'
import NotFoundPage from './pages/NotFoundPage'
import { ROUTES } from '../routes'

// Home and the small 404 page are eager. Other pages load on navigation.
const AboutPage = lazy(() => import('./pages/AboutPage'))

const adminPages = [
  [ROUTES.TRAINING_LIST, lazy(() => import('./pages/TrainingDashboardPage'))],
  [ROUTES.QUICK_LABEL, lazy(() => import('./pages/QuickLabelPage'))],
  [ROUTES.SUSPECT_SEGMENTS, lazy(() => import('./pages/SuspectSegmentsPage'))],
  [ROUTES.TRAINING_REVIEW, lazy(() => import('./pages/TrainingPage'))],
  [ROUTES.SETTINGS, lazy(() => import('./pages/SettingsPage'))],
  [ROUTES.ADMIN, lazy(() => import('./pages/AdminStatsPage'))],
  [ROUTES.RESEARCH_PARTICIPANTS, lazy(() => import('./pages/ResearchParticipantsPage'))],
  [ROUTES.SURVEY, lazy(() => import('./pages/SurveyPage'))],
] as const

const PageFallback: React.FC = () => (
  <div role="status" style={{ color: '#9ca3af', padding: 20, fontSize: 14 }}>
    Betöltés…
  </div>
)

class AdminErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <div role="alert" style={{ color: '#d1d5db', padding: 20, fontSize: 14 }}>
          <p>Nem sikerült betölteni az oldalt.</p>
          <button
            type="button"
            className="fnav-btn"
            onClick={() => window.location.reload()}
            style={{
              padding: '10px 16px',
              borderRadius: '9999px',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              background: 'rgba(0, 0, 0, 0.4)',
              color: 'inherit',
              cursor: 'pointer',
              fontSize: 'inherit',
              fontWeight: 500,
            }}>
            Újratöltés
          </button>
        </div>
      )
    }
    return this.props.children
  }
}

const AdminPage: React.FC<{ children: React.ReactElement }> = ({ children }) => (
  <RequireAdmin>
    <AdminErrorBoundary>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </AdminErrorBoundary>
  </RequireAdmin>
)

const Routes: React.FC = () => {
  return (
    <RouterRoutes>
      <Route path={ROUTES.HOME.path} element={<HomePage />} />
      <Route
        path={ROUTES.ABOUT.path}
        element={<Suspense fallback={<main className="sr-page" role="status">Betöltés…</main>}><AboutPage /></Suspense>}
      />
      {adminPages.map(([route, Page]) => (
        <Route key={route.path} path={route.path} element={<AdminPage><Page /></AdminPage>} />
      ))}
      <Route path="*" element={<NotFoundPage />} />
    </RouterRoutes>
  )
}

export default Routes
