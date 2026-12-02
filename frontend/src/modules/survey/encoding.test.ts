import { describe, expect, it } from 'vitest'
import { ChunkBuffer, distanceMeters, encodeSession, estimateRate, finiteOrNull, GPS_COLUMNS, MOTION_COLUMNS, relativeTime } from './encoding'
import { makeSession } from './testing/fixtures'

describe('survey encoding and bounded buffers', () => {
  it('measures a timestamp window rather than assuming a reported interval', () => {
    expect(estimateRate([0, 20, 40, 60, 80, 100], 100)).toBe(50)
    expect(estimateRate([0, 20, 40], 6000)).toBe(0)
    expect(estimateRate([100, 100], 100)).toBe(0)
    expect(estimateRate([0, 6000, 6020, 6040], 6040)).toBe(50)
    expect(estimateRate([], 100)).toBe(0)
  })

  it('normalizes both timestamp origins and preserves missing values and zero', () => {
    const epoch = 1796202000000
    expect(relativeTime(125.6789, epoch, 100)).toBe(25.679)
    expect(relativeTime(epoch + 26, epoch, 100)).toBe(26)
    expect(relativeTime(10, epoch, 100)).toBe(0)
    expect([0, null, undefined, NaN, Infinity].map(finiteOrNull)).toEqual([0, null, null, null, null])
  })

  it('computes great-circle distance including the date line', () => {
    const a = { latitude: 0, longitude: 0 }
    expect(distanceMeters(a, a)).toBe(0)
    expect(distanceMeters(a, { latitude: 0, longitude: 0.001 })).toBeCloseTo(111.195, 2)
    expect(distanceMeters({ latitude: 0, longitude: 179.999 }, { latitude: 0, longitude: -179.999 })).toBeCloseTo(222.39, 2)
  })

  it('drains and restores chunks in order without losing gap records', () => {
    const buffer = new ChunkBuffer()
    buffer.gps([0, 47, 19, 5, null, 0, null])
    buffer.motion([1, 0, null, 9.8, 0, 0, 0, 16])
    buffer.event({ t: 10, type: 'gap', reason: 'hidden' })
    const first = buffer.drain()
    expect(buffer.length).toBe(0)
    buffer.event({ t: 20, type: 'resume', reason: 'visible' })
    buffer.restore(first)
    expect(buffer.length).toBe(4)
    const encoded = encodeSession(makeSession(), [buffer.drain()])
    expect(encoded).toMatchObject({ format: 'simaut-phone-survey', version: 1, header: { id: 'trip', startEpochMs: 1796202000000 } })
    expect(encoded.gps.columns).toEqual(GPS_COLUMNS)
    expect(encoded.motion.columns).toEqual(MOTION_COLUMNS)
    expect(encoded.gps.rows[0]).toHaveLength(GPS_COLUMNS.length)
    expect(encoded.motion.rows[0]).toHaveLength(MOTION_COLUMNS.length)
    expect(encoded.events.map(e => e.t)).toEqual([10, 20])
    expect(JSON.parse(JSON.stringify(encoded)).motion.rows[0][2]).toBeNull()
  })
})
