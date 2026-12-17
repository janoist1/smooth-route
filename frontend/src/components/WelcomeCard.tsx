import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { ROUTES } from '../routes'
import './WelcomeCard.css'

const WELCOME_SEEN_KEY = 'simaut.welcomeSeen'

const isFirstVisit = () => {
  try {
    return window.localStorage.getItem(WELCOME_SEEN_KEY) !== '1'
  } catch {
    return true
  }
}

export default function WelcomeCard() {
  const [visible, setVisible] = useState(isFirstVisit)
  const headingId = useId()

  useEffect(() => {
    if (!visible) return

    try {
      window.localStorage.setItem(WELCOME_SEEN_KEY, '1')
    } catch {
      // The card can still be dismissed when browser storage is disabled.
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setVisible(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [visible])

  if (!visible) return null

  return (
    <section className="map-welcome sr-panel" aria-labelledby={headingId}>
      <h1 className="sr-title" id={headingId}>Jó tudni, merre simább.</h1>
      <p>
        Nézd meg a már elemzett utak becsült állapotát indulás előtt.
        Hasonlítsd össze a térképen látható utakat, és keress simább lehetőséget.
      </p>
      <p className="map-welcome__note">Tájékoztató jellegű, mesterséges intelligenciával készült becslés.</p>
      <div className="map-welcome__actions">
        <button className="sr-btn sr-btn--primary" type="button" onClick={() => setVisible(false)}>Vágjunk bele</button>
        <Link to={ROUTES.ABOUT.path}>Mi ez a térkép?</Link>
      </div>
    </section>
  )
}
