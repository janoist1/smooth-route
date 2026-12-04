import React from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { QuickLabelView } from 'modules/labeling'
import { ROUTES } from '../../routes'

// Full-screen on purpose (no floating nav): the screen is built for a phone.
const QuickLabelPage: React.FC = () => {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const segmentId = params.get('segment') || null
  // next=1: reached with "Következő szakasz"; an empty segment then skips itself.
  return <QuickLabelView segmentId={segmentId} autoSkipEmpty={params.get('next') === '1'}
    onNextSegment={id => navigate(`${ROUTES.QUICK_LABEL.path}?segment=${encodeURIComponent(id)}&next=1`)}
    onSegmentList={() => navigate(ROUTES.SUSPECT_SEGMENTS.path)}
    onBack={() => navigate(
    segmentId ? ROUTES.HOME.path : ROUTES.TRAINING_LIST.path,
  )} />
}

export default QuickLabelPage
