import { SuspectSegmentsView } from 'modules/labeling'
import MainLayout from '../MainLayout'
import { ROUTES } from '../../routes'

const SuspectSegmentsPage = () => (
  <MainLayout>
    <SuspectSegmentsView labelHref={id => `${ROUTES.QUICK_LABEL.path}?segment=${encodeURIComponent(id)}`} />
  </MainLayout>
)

export default SuspectSegmentsPage
