import type { SessionSummary } from '../types'

export const makeSession = (id = 'trip'): SessionSummary => ({
  header: {
    id, startTime: '2026-12-02T09:00:00.000Z', startEpochMs: Date.parse('2026-12-02T09:00:00.000Z'),
    userAgent: 'test', platform: { platform: 'iPhone', language: 'hu-HU', maxTouchPoints: 5 },
    screenOrientation: { type: 'portrait-primary', angle: 0 }, measuredRateHz: 60,
    appVersion: 'test', mount: '', vehicle: '',
  },
  status: 'recording', durationMs: 2000, bytes: 100,
})

export function motionEvent(timestamp = performance.now()): Event {
  const event = new Event('devicemotion')
  Object.defineProperties(event, {
    timeStamp: { value: timestamp },
    accelerationIncludingGravity: { value: { x: 0, y: 1.25, z: 9.81 } },
    rotationRate: { value: { alpha: 0, beta: null, gamma: -1 } },
    interval: { value: 1000 / 60 },
  })
  return event
}

export function gpsPosition(latitude = 47.5, longitude = 19.05): GeolocationPosition {
  return {
    timestamp: Date.now(),
    coords: { latitude, longitude, accuracy: 6, speed: 10, heading: 90, altitude: 110, altitudeAccuracy: null, toJSON: () => ({}) },
    toJSON: () => ({}),
  }
}
