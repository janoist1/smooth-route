import { RQI_UNKNOWN, rqiLevel } from '../ui'

export const KOZUT_ATTRIBUTION = 'Forrás: Magyar Közút Nonprofit Zrt.'

/** The API classifies IRI once using the configured thresholds. */
export const kozutColor = (grade?: number | null): string =>
  (grade == null ? undefined : rqiLevel(grade)?.color) ?? RQI_UNKNOWN.color
