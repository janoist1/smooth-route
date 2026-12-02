import { useEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { surveyRecorder } from './recorder'
import { surveyExporter } from './exporter'
import { selectSurvey } from './selectors'
import { actions } from './slice'
import type { StartOptions } from './types'

export function useSurvey() {
  const dispatch = useDispatch()
  const state = useSelector(selectSurvey)
  useEffect(() => {
    dispatch(actions.enter())
    return () => {
      dispatch(actions.stop())
      surveyExporter.dispose()
      dispatch(actions.clearDownload())
    }
  }, [dispatch])

  return {
    ...state,
    start: (options: StartOptions) => {
      // iOS permission prompts must originate in the click, not in an effect.
      if (surveyRecorder.begin(options)) dispatch(actions.start())
    },
    stop: () => dispatch(actions.stop()),
    exportSession: (id: string) => dispatch(actions.exportSession(id)),
    deleteSession: (id: string) => {
      if (window.confirm('Biztosan törlöd ezt a felmérést a telefonról? Ez nem vonható vissza.')) dispatch(actions.deleteSession(id))
    },
    share: () => {
      void surveyExporter.share().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === 'AbortError')) {
          dispatch(actions.operationFailed('A megosztás nem sikerült. Használd a fájl letöltését.'))
        }
      })
    },
  }
}
