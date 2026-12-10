import { RQI_UNKNOWN, rqiLevel } from '../ui'

/** The API classifies IRI once using the configured thresholds. */
export const kozutColor = (grade?: number | null): string =>
  (grade == null ? undefined : rqiLevel(grade)?.color) ?? RQI_UNKNOWN.color
