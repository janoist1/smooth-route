import React from 'react'
import { Link } from 'react-router-dom'
import { Map as MapIcon, Info, Database, Settings, BarChart3, Tags, List, FlaskConical } from 'lucide-react'
import { FloatingNavBar } from 'modules/ui'
import { UserMenu, useViewer } from 'modules/auth'
import { ROUTES } from '../routes'

const FloatingNav: React.FC<{ publicSurface: boolean }> = ({ publicSurface }) => {
  const { isAdmin } = useViewer()

  const navItems = [
    { path: ROUTES.HOME.path, label: 'Térkép', icon: <MapIcon size={20} /> },
    { path: ROUTES.ABOUT.path, label: 'Rólunk', icon: <Info size={20} /> },
    // Training/Settings are admin-only surfaces; the backend enforces the
    // same rule, hiding them here is just honest navigation.
    ...(isAdmin
      ? [
          { path: ROUTES.ADMIN.path, label: 'Admin', icon: <BarChart3 size={20} /> },
          { path: ROUTES.RESEARCH_PARTICIPANTS.path, label: 'Kutatás', icon: <FlaskConical size={20} /> },
          { path: ROUTES.TRAINING_LIST.path, label: 'Tanítás', icon: <Database size={20} /> },
          { path: ROUTES.QUICK_LABEL.path, label: 'Címkézés', icon: <Tags size={20} /> },
          { path: ROUTES.SUSPECT_SEGMENTS.path, label: 'Szakaszok', icon: <List size={20} /> },
          { path: ROUTES.SETTINGS.path, label: 'Beállítások', icon: <Settings size={20} /> },
        ]
      : []),
  ]

  return (
    <FloatingNavBar
      items={navItems}
      publicSurface={publicSurface}
      leading={
        <Link className="fnav-brand" to={ROUTES.HOME.path} aria-label="Simaút – térkép">
          {publicSurface ? (
            // Public bar: the full lockup at every width (phone: 120 px, see FloatingNavBar.css).
            <img src="/brand/logo-light.svg" width={148} height={37} alt="" />
          ) : (
            <picture>
              <source media="(min-width: 881px)" srcSet="/brand/logo-dark.svg" width={148} height={37} />
              <img src="/brand/mark.svg" width={32} height={32} alt="" />
            </picture>
          )}
        </Link>
      }
      trailing={<UserMenu />}
    />
  )
}

export default FloatingNav
