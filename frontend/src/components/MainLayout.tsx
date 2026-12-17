import React from 'react'
import FloatingNav from './FloatingNav'

interface MainLayoutProps {
  children: React.ReactNode
  publicSurface?: boolean
}

const MainLayout: React.FC<MainLayoutProps> = ({ children, publicSurface = false }) => {
  return (
    <>
      <FloatingNav publicSurface={publicSurface} />
      {children}
    </>
  )
}

export default MainLayout
