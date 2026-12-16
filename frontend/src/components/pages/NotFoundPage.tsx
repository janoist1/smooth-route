import { Link } from 'react-router-dom'
import { ROUTES } from '../../routes'
import MainLayout from '../MainLayout'

export default function NotFoundPage() {
  return (
    <MainLayout publicSurface>
      <main className="sr-page">
        <h1 className="sr-title">Ilyen oldal nincs.</h1>
        <p className="sr-muted">A keresett oldal nem érhető el.</p>
        <Link className="sr-btn sr-btn--primary" to={ROUTES.HOME.path}>Vissza a térképhez</Link>
      </main>
    </MainLayout>
  )
}
