import React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { MapView, MapLegend } from 'modules/map'
import MainLayout from './MainLayout'
import WelcomeCard from './WelcomeCard'

const HomePage: React.FC = () => {
  const navigate = useNavigate()
  const [, setSearchParams] = useSearchParams()

  const handleTrain = (id: string | number) => {
    navigate(`/training/${id}/review`)
  }

  const handleMapMove = React.useCallback(
    (_bbox: number[], center: [number, number], zoom: number) => {
      setSearchParams(
        prev => {
          const next = new URLSearchParams(prev)
          next.set('lat', center[0].toFixed(6))
          next.set('lng', center[1].toFixed(6))
          next.set('z', zoom.toString())
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  return (
    <MainLayout publicSurface>
      <main className="map-page">
        <WelcomeCard />
        <MapView onTrain={handleTrain} onMapMove={handleMapMove} />
        <MapLegend />
      </main>
    </MainLayout>
  )
}

export default HomePage
