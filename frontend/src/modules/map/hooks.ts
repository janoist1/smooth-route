import { useEffect, useMemo } from 'react'
import type { Map as LeafletMap } from 'leaflet'
import { useSelector, useDispatch } from 'react-redux'
import { bindActionCreators } from '@reduxjs/toolkit'
import { actions } from './slice'
import * as selectors from './selectors'
import type { MapState, RoadPoint, RoadPointDetail } from './types'
import type { RouteAlternative } from './alternatives'
import type { QualityGrid } from './aggregation'
import type { AppDispatch, RootState } from '../../store'
import { selectJob } from '../api'

export const useKozutState = () => useSelector((state: RootState) => state.map.kozut)

/** Feed actual Leaflet bounds to the map saga while the overlay is mounted. */
export const useKozutViewport = (map: LeafletMap) => {
  const dispatch = useDispatch<AppDispatch>()
  useEffect(() => {
    const updateViewport = () => {
      // Below SEGMENT_MIN_ZOOM the saga fetches the IRI grid instead.
      const zoom = map.getZoom()
      const bounds = map.getBounds()
      const bbox = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
      dispatch(actions.fetchKozutSegments({ bbox, zoom }))
    }

    updateViewport()
    map.on('moveend', updateViewport)
    return () => {
      map.off('moveend', updateViewport)
      dispatch(actions.clearKozutSegments())
    }
  }, [dispatch, map])
}

// Power Hook Interface: Combines State + Actions
export interface UseMap {
  points: RoadPoint[]
  grid: QualityGrid | null
  loading: boolean
  roadDataRequest: MapState['roadDataRequest']
  selectedPoint: RoadPoint | null
  selectedPointDetail: RoadPointDetail | null
  loadingDetail: boolean
  
  // Route Planner State
  isPlanningRoute: boolean
  isAnalyzingRoute: boolean
  routeAnalysisJobId: string | null
  error: string | null
  origin: string
  destination: string
  pickingLocationFor: 'origin' | 'destination' | null
  routePoints: [number, number][] | null
  routeAlternatives: RouteAlternative[] | null
  selectedRouteIndex: number | null
  
  // Job State
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  job: any

  // Actions
  fetchPoints: (bbox?: number[]) => void
  fetchGrid: (query: { bbox?: number[]; zoom: number }) => void
  fetchKozutSegments: (query: { bbox: number[]; zoom: number }) => void
  selectPoint: (id: number | null) => void
  setViewport: (viewport: { center: [number, number]; zoom: number }) => void
  viewport: { center: [number, number]; zoom: number }
  updatePickedLocation: (coords: { lat: number; lng: number }) => void
  
  // Route Actions
  planRoute: (args: { origin: string; destination: string }) => void
  analyzeRoute: (args: { origin: string; destination: string }) => void
  clearRoute: () => void
  selectRouteAlternative: (index: number) => void
  setRouteForm: (payload: { field: 'origin' | 'destination'; value: string }) => void
  startPickingLocation: (field: 'origin' | 'destination') => void
  cancelPickingLocation: () => void
}

export const useMap = (): UseMap => {
  const dispatch = useDispatch()

  const points = useSelector(selectors.selectPoints)
  const grid = useSelector(selectors.selectGrid)
  const loading = useSelector(selectors.selectLoading)
  const roadDataRequest = useSelector(selectors.selectRoadDataRequest)
  const selectedPoint = useSelector(selectors.selectSelectedPoint)
  const selectedPointDetail = useSelector(selectors.selectSelectedPointDetail)
  const loadingDetail = useSelector(selectors.selectLoadingDetail)
  const viewport = useSelector(selectors.selectViewport)

  // Route Planner State
  const routePoints = useSelector(selectors.selectRoutePoints)
  const routeAlternatives = useSelector(selectors.selectRouteAlternatives)
  const selectedRouteIndex = useSelector(selectors.selectSelectedRouteIndex)
  const isPlanningRoute = useSelector(selectors.selectIsPlanningRoute)
  const isAnalyzingRoute = useSelector(selectors.selectIsAnalyzingRoute)
  const routeAnalysisJobId = useSelector(selectors.selectRouteAnalysisJobId)
  const error = useSelector(selectors.selectError)
  const origin = useSelector(selectors.selectOrigin)
  const destination = useSelector(selectors.selectDestination)
  const pickingLocationFor = useSelector(selectors.selectPickingLocationFor)

  const job = useSelector((state: RootState) => selectJob(state, routeAnalysisJobId))

  // Bind simple actions
  const boundActions = useMemo(() => bindActionCreators(actions, dispatch), [dispatch])

  return {
    points,
    grid,
    loading,
    roadDataRequest,
    selectedPoint,
    selectedPointDetail,
    loadingDetail,
    viewport,
    
    // Route Planner
    routePoints,
    routeAlternatives,
    selectedRouteIndex,
    isPlanningRoute,
    isAnalyzingRoute,
    routeAnalysisJobId,
    error,
    origin,
    destination,
    pickingLocationFor,
    job,
    
    ...boundActions, 
  }
}
