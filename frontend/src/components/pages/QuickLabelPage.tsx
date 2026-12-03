import React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { QuickLabelView } from 'modules/labeling'
import { ROUTES } from '../../routes'

// Full-screen on purpose (no floating nav): the screen is built for a phone.
const QuickLabelPage: React.FC = () => {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const segmentId = params.get('segment') || null
  return <QuickLabelView segmentId={segmentId}
    onNextSegment={id => navigate(`${ROUTES.QUICK_LABEL.path}?segment=${encodeURIComponent(id)}`)}
    onSegmentList={() => navigate(ROUTES.SUSPECT_SEGMENTS.path)}
    onBack={() => navigate(
    segmentId ? ROUTES.HOME.path : ROUTES.TRAINING_LIST.path,
  )} />
}

export default QuickLabelPage
