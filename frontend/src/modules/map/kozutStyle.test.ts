import { describe, expect, it } from 'vitest'
import { RQI_LEVELS, RQI_UNKNOWN } from '../ui'
import { kozutColor } from './kozutStyle'

describe('Közút IRI layer colours', () => {
  it.each(RQI_LEVELS)('draws the API grade $key with its canonical colour', ({ value, color }) => {
    expect(kozutColor(value)).toBe(color)
  })

  it('uses the unknown colour for missing or unrecognised grades', () => {
    expect(kozutColor(null)).toBe(RQI_UNKNOWN.color)
    expect(kozutColor(Number.NaN)).toBe(RQI_UNKNOWN.color)
  })
})
