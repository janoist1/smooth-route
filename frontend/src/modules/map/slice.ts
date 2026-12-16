import { createSlice, createAction } from '@reduxjs/toolkit'
import type { RouteAlternative } from './alternatives'
import type { PayloadAction } from '@reduxjs/toolkit'
import { createSagaAction } from 'saga-toolkit'
import type { KozutSegment, MapState, RoadPoint, RoadPointDetail } from './types'
import type { QualityGrid } from './aggregation'
import type { SerializedError } from '@reduxjs/toolkit'

const isRequestFailure = (error: SerializedError) =>
  error.name !== 'AbortError' && error.message !== 'Aborted'

type SagaRejectedAction = PayloadAction<unknown, string, never, SerializedError>

export const initialState: MapState = {
  points: [],
  kozut: { segments: [], grid: null, requestId: null, status: 'idle' },
  grid: null,
  loading: false,
  error: null,
  roadDataRequest: null,
  selectedPointId: null,
  selectedPointDetail: null,
  loadingDetail: false,
  viewport: {
    center: [47.4979, 19.0402], // Default Budapest
    zoom: 13,
  },
  routePoints: null,
  routeAlternatives: null,
  selectedRouteIndex: null,
  isPlanningRoute: false,
  isAnalyzingRoute: false,
  routeAnalysisJobId: null,
  origin: '',
  destination: '',
  pickingLocationFor: null,
}

// saga-toolkit's createSagaAction takes <Returned, ThunkArg> (matching RTK's
// createAsyncThunk), so the resolved payload comes first and the dispatch arg
// second — same order the training/settings modules use.
export const fetchPoints = createSagaAction<RoadPoint[], number[] | undefined>('map/fetchPoints')
export const fetchGrid = createSagaAction<QualityGrid, { bbox?: number[]; zoom: number }>(
  'map/fetchGrid',
)
export const fetchPointDetail = createSagaAction<RoadPointDetail, number>('map/fetchPointDetail')
/** Segments at/above the segment zoom, the IRI grid below it. */
export interface KozutView {
  segments: KozutSegment[]
  grid: QualityGrid | null
}

const fetchKozutSegments = createSagaAction<KozutView, { bbox: number[]; zoom: number }>(
  'map/fetchKozutSegments',
)

export const planRoute = createSagaAction<[number, number][], { origin: string; destination: string }>('map/planRoute')
export const analyzeRoute = createSagaAction<string, { origin: string; destination: string }>('map/analyzeRoute')

// Dispatched on map page load to restore a running route job from the backend.
export const reconnectRouteJob = createAction('map/reconnectRouteJob')

const mapSlice = createSlice({
  name: 'map',
  initialState,
  reducers: {
    clearKozutSegments(state) {
      state.kozut = initialState.kozut
    },
    selectPoint(state, action: PayloadAction<number | null>) {
      state.selectedPointId = action.payload
      if (action.payload === null) {
        state.selectedPointDetail = null
      }
    },
    setViewport(state, action: PayloadAction<{ center: [number, number]; zoom: number }>) {
      state.viewport = action.payload
    },
    
    // Route & Picking Logic
    setRouteForm(state, action: PayloadAction<{ field: 'origin' | 'destination'; value: string }>) {
      state[action.payload.field] = action.payload.value
    },
    startPickingLocation(state, action: PayloadAction<'origin' | 'destination'>) {
      state.pickingLocationFor = action.payload
      // Optionally deselect point to avoid clutter
      state.selectedPointId = null 
      state.selectedPointDetail = null
    },
    cancelPickingLocation(state) {
      state.pickingLocationFor = null
    },
    updatePickedLocation(state, action: PayloadAction<{ lat: number; lng: number }>) {
       if (state.pickingLocationFor) {
           // Simple "Lat, Lng" format for now
           const val = `${action.payload.lat.toFixed(6)}, ${action.payload.lng.toFixed(6)}`
           state[state.pickingLocationFor] = val
           state.pickingLocationFor = null
       }
    },

    finishAnalysis(state) {
      state.isAnalyzingRoute = false
    },

    // Re-attach the progress UI to a route job still running on the backend
    // (e.g. after a page reload, when routeAnalysisJobId was lost from memory).
    restoreRouteJob(state, action: PayloadAction<string>) {
      state.routeAnalysisJobId = action.payload
      state.isAnalyzingRoute = true
    },
                   
    setRouteAlternatives(state, action: PayloadAction<{ routes: RouteAlternative[]; selected: number | null }>) {
      state.routeAlternatives = action.payload.routes
      state.selectedRouteIndex = action.payload.selected
    },
    /** Show another of the planned alternatives (its quality is re-fetched). */
    selectRouteAlternative(state, action: PayloadAction<number>) {
      const route = state.routeAlternatives?.find(r => r.index === action.payload)
      if (!route) return
      state.selectedRouteIndex = route.index
      state.routePoints = route.points
    },
    clearRoute(state) {
      state.isPlanningRoute = false
      state.routeAlternatives = null
      state.selectedRouteIndex = null
      state.routePoints = null
      state.routeAnalysisJobId = null
      state.isAnalyzingRoute = false
    },
  },
  extraReducers: builder => {
    builder
      .addCase(fetchKozutSegments.pending, (state, action) => {
        state.kozut.requestId = action.meta.requestId
        state.kozut.status = 'loading'
      })
      .addCase(fetchKozutSegments.fulfilled, (state, action) => {
        if (state.kozut.requestId !== action.meta.requestId) return
        state.kozut.segments = action.payload.segments
        state.kozut.grid = action.payload.grid
        state.kozut.status = 'ready'
      })
      .addCase(fetchKozutSegments.rejected, (state, action) => {
        if (state.kozut.requestId !== action.meta.requestId) return
        state.kozut.segments = []
        state.kozut.grid = null
        state.kozut.status = 'error'
      })

      .addCase(fetchPoints.pending, (state, action) => {
        state.loading = true
        state.roadDataRequest = { layer: 'frames', id: action.meta.requestId, failed: false }
      })
      .addCase(fetchPoints.fulfilled, (state, action) => {
        if (state.roadDataRequest?.id !== action.meta.requestId) return
        state.loading = false
        state.points = action.payload
        // Raw points and the quality grid are mutually exclusive views.
        state.grid = null
      })
      .addCase(fetchPoints.rejected, (state, action) => {
        if (state.roadDataRequest?.id !== action.meta.requestId) return
        state.loading = false
        state.roadDataRequest.failed = isRequestFailure(action.error)
      })

      // Quality-grid overview (zoomed out)
      .addCase(fetchGrid.pending, (state, action) => {
        state.loading = true
        state.roadDataRequest = { layer: 'grid', id: action.meta.requestId, failed: false }
      })
      .addCase(fetchGrid.fulfilled, (state, action) => {
        if (state.roadDataRequest?.id !== action.meta.requestId) return
        state.loading = false
        state.grid = action.payload
        state.points = []
      })
      .addCase(fetchGrid.rejected, (state, action) => {
        if (state.roadDataRequest?.id !== action.meta.requestId) return
        state.loading = false
        state.roadDataRequest.failed = isRequestFailure(action.error)
      })
      .addCase(fetchPointDetail.pending, state => {
        state.loadingDetail = true
        state.selectedPointDetail = null
      })
      .addCase(fetchPointDetail.fulfilled, (state, action: PayloadAction<RoadPointDetail>) => {
        state.loadingDetail = false
        state.selectedPointDetail = action.payload
      })
      .addCase(fetchPointDetail.rejected, state => {
        state.loadingDetail = false
      })

      // Route Planner
      .addCase(planRoute.pending, state => {
        state.isPlanningRoute = true
        state.error = null
        state.routePoints = null
        state.routeAlternatives = null
        state.selectedRouteIndex = null
      })
      .addCase(planRoute.fulfilled, (state, action: PayloadAction<[number, number][]>) => {
        state.isPlanningRoute = false
        state.routePoints = action.payload
      })
      .addCase(planRoute.rejected, (state, _action) => {
        const action = _action as SagaRejectedAction
        if (action.error.name === 'AbortError' || action.error.message === 'Aborted') return
        state.isPlanningRoute = false
        state.error = action.error.message || 'Az útvonaltervezés nem sikerült.'
      })

      // Route Analysis
      .addCase(analyzeRoute.pending, state => {
        state.isAnalyzingRoute = true
        state.error = null
        state.routeAnalysisJobId = null
      })
      .addCase(analyzeRoute.fulfilled, (state, action: PayloadAction<string>) => {
        state.routeAnalysisJobId = action.payload
      })
      .addCase(analyzeRoute.rejected, (state, _action) => {
        state.isAnalyzingRoute = false
        const action = _action as SagaRejectedAction
        state.error = action.error.message || 'Az elemzés indítása nem sikerült.'
      })
  },
})

export const actions = { ...mapSlice.actions, fetchPoints, fetchGrid, fetchPointDetail, fetchKozutSegments, planRoute, analyzeRoute, reconnectRouteJob }
export default mapSlice.reducer
