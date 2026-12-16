import React, { type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import './FloatingNavBar.css'

export interface NavItem {
  path: string
  label: string
  icon: ReactNode
}

interface FloatingNavBarProps {
  items: NavItem[]
  publicSurface?: boolean
  leading?: ReactNode
  trailing?: ReactNode
}

export const FloatingNavBar: React.FC<FloatingNavBarProps> = ({ items, leading, trailing, publicSurface }) => (
  <nav className={publicSurface ? 'fnav fnav--public sr-panel' : 'fnav fnav--legacy'} aria-label="Fő navigáció">
    {leading}
    <div className="fnav-links">
      {items.map(item => (
        <NavLink
          key={item.path}
          to={item.path}
          end
          className="fnav-btn fnav-link"
          aria-label={item.label}
          title={item.label}
        >
          <span className="fnav-icon" aria-hidden="true">{item.icon}</span>
          <span className="fnav-label">{item.label}</span>
        </NavLink>
      ))}
    </div>
    {trailing}
  </nav>
)
