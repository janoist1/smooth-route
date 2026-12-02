import { useNavigate } from 'react-router-dom'
import { Survey } from 'modules/survey'
import { ROUTES } from '../../routes'

export default function SurveyPage() {
  const navigate = useNavigate()
  return <Survey onBack={() => navigate(ROUTES.HOME.path)} />
}
