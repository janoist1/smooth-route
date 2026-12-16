import type { RouteAlternative } from './alternatives'
export interface RoadPoint {
  id: number
  latitude: number
  longitude: number
  rqi_score?: number
  dino_rqi_score?: number
  dino_score?: number
  dino_p_bad?: number
  manual_rqi?: number
  rqi_source?: string
  heading?: number
  // Street View capture month "YYYY-MM" (null = unknown) — see ./captureDate
  capture_date?: string | null
}

export interface RoadPointDetail extends RoadPoint {
  image_url: string
  image_path?: string
  street_view_url?: string
  damage_count: number
  damage_types?: Record<string, number>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  analysis_metadata?: any
  created_at: string
}

import type { QualityGrid } from './aggregation'
import type { GetKozutSegmentsQuery } from '../graphql'

export type KozutSegment = GetKozutSegmentsQuery['kozutSegments'][number]

export interface MapState {
  points: RoadPoint[]
  kozut: {
    segments: KozutSegment[]
    // Below the segment zoom: official IRI grades per grid cell (null otherwise).
    grid: QualityGrid | null
    requestId: string | null
    status: 'idle' | 'loading' | 'ready' | 'error'
  }
  // Zoomed-out overview: average-RQI grid cells (null until fetched).
  grid: QualityGrid | null
  loading: boolean
  roadDataRequest: { layer: 'grid' | 'frames'; id: string; failed: boolean } | null
  error: string | null
  selectedPointId: number | null
  selectedPointDetail: RoadPointDetail | null
  loadingDetail: boolean
  viewport: {
    center: [number, number]
    zoom: number
  }
  // Route Planner
  routePoints: [number, number][] | null
  /** Google's alternatives for the planned route (null = none planned). */
  routeAlternatives: RouteAlternative[] | null
  selectedRouteIndex: number | null
  isPlanningRoute: boolean
  isAnalyzingRoute: boolean
  routeAnalysisJobId: string | null
  // Form State
  origin: string
  destination: string
  pickingLocationFor: 'origin' | 'destination' | null
}
