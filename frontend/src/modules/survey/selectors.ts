import type { SurveyState } from './types'

export const selectSurvey = (state: { survey: SurveyState }) => state.survey
