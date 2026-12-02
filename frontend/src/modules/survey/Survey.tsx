import { Provider } from 'react-redux'
import { createSurveyRuntime } from './runtime'
import { SurveyView } from './components/SurveyView'

// Created once in this lazy chunk, only after RequireAdmin admits the page.
const runtime = createSurveyRuntime()

export function Survey({ onBack }: { onBack: () => void }) {
  return <Provider store={runtime.store}><SurveyView onBack={onBack} /></Provider>
}
