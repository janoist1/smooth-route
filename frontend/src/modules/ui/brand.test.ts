import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BRAND, MAP_COLORS } from './brand'
import { RQI_LEVELS } from './utils/rqiScale'

const root = resolve(__dirname, '../../../..')
const palette = JSON.parse(readFileSync(resolve(root, 'brand/palette.json'), 'utf8'))
const tokens = readFileSync(resolve(root, 'frontend/src/styles/tokens.css'), 'utf8')

const kebab = (key: string) => key.replace(/_/g, '-')

describe('brand tokens', () => {
  it('tokens.css carries every palette.json colour', () => {
    for (const [key, value] of Object.entries<string>(palette.colors)) {
      expect(tokens).toContain(`--sr-${kebab(key)}: ${value};`)
    }
    expect(tokens).toContain(`--sr-route: ${palette.map.route};`)
    expect(tokens).toContain(`--sr-route-alt: ${palette.map.route_alt};`)
  })

  it('brand.ts mirrors palette.json', () => {
    expect(BRAND.brand).toBe(palette.colors.brand)
    expect(BRAND.brandStrong).toBe(palette.colors.brand_strong)
    expect(BRAND.ink).toBe(palette.colors.ink)
    expect(MAP_COLORS.route).toBe(palette.map.route)
    expect(MAP_COLORS.routeAlt).toBe(palette.map.route_alt)
    expect(MAP_COLORS.casing).toBe(palette.map.casing)
  })

  it('no brand or route colour is a road-quality colour', () => {
    const levels = RQI_LEVELS.map(level => level.color.toLowerCase())
    for (const value of [...Object.values<string>(palette.colors), ...Object.values<string>(palette.map)]) {
      expect(levels).not.toContain(value.toLowerCase())
    }
  })
})
