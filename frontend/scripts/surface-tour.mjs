// Screenshot tour of every public surface, desktop and phone (T-151).
// Lead-run only (Codex cannot start Chromium in its sandbox, see shot.mjs).
//   cd frontend && node scripts/surface-tour.mjs <base-url> <out-dir> [--only=name,name]
// Needs a dev server with data (e.g. `make dev`). Each shot is <out-dir>/<viewport>-<state>.png.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [base, outDir, ...rest] = process.argv.slice(2)
if (!base || !outDir) {
  console.error('usage: node scripts/surface-tour.mjs <base-url> <out-dir> [--only=a,b]')
  process.exit(2)
}
const only = rest.find(a => a.startsWith('--only='))?.slice(7).split(',')
mkdirSync(outDir, { recursive: true })

const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  phone: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 },
}

// A Budakeszi út segment in the dev data; the tour clicks the map centre.
const SEGMENT = { lat: 47.526375, lng: 18.955559 }
const seen = () => localStorage.setItem('simaut.welcomeSeen', '1')
const settle = page => page.waitForTimeout(1800)

const STATES = {
  welcome: async page => {
    await page.goto(`${base}/?lat=47.18&lng=19.4&z=7`, { waitUntil: 'networkidle' })
  },
  overview: async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.18&lng=19.4&z=7`, { waitUntil: 'networkidle' })
  },
  segments: async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=14`, { waitUntil: 'networkidle' })
  },
  'segment-card': async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=${SEGMENT.lat}&lng=${SEGMENT.lng}&z=17`, { waitUntil: 'networkidle' })
    await settle(page)
    const vp = page.viewportSize()
    await page.mouse.click(vp.width / 2, vp.height / 2)
  },
  'legend-open': async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=14`, { waitUntil: 'networkidle' })
    // Old legend: .map-legend__toggle; T-151 legend: the "Részletek" button.
    const toggle = page.locator('.map-legend__toggle, .map-legend button[aria-expanded]').first()
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
  },
  'planner-open': async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=12`, { waitUntil: 'networkidle' })
    const toggle = page.locator('.route-planner-toggle')
    if (await toggle.count()) await toggle.click()
  },
  route: async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=12`, { waitUntil: 'networkidle' })
    const toggle = page.locator('.route-planner-toggle')
    if (await toggle.count()) await toggle.click()
    const inputs = page.locator('.route-planner input')
    await inputs.nth(0).fill('47.5300, 18.9300')
    await inputs.nth(1).fill('47.4980, 19.0400')
    await page.locator('.route-planner button', { hasText: /útvonal (mutatása|keresése)/i }).first().click()
    await page.waitForTimeout(5000)
  },
  alternatives: async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/?lat=47.3&lng=18.7&z=10`, { waitUntil: 'networkidle' })
    const toggle = page.locator('.route-planner-toggle')
    if (await toggle.count()) await toggle.click()
    const inputs = page.locator('.route-planner input')
    await inputs.nth(0).fill('47.5120, 18.9300')
    await inputs.nth(1).fill('47.4770, 19.0470')
    await page.locator('.route-planner button', { hasText: /útvonal (mutatása|keresése)/i }).first().click()
    await page.waitForTimeout(6000)
  },
  'route-details': async page => {
    await STATES.alternatives(page)
    // Phone: the planned route sits in the bottom sheet's peek; open it.
    const peek = page.locator('.route-peek')
    if (await peek.count()) { await peek.click(); await page.waitForTimeout(600) }
  },
  loading: async page => {
    await page.addInitScript(seen)
    await page.route('**/graphql', async route => { await new Promise(r => setTimeout(r, 15000)); await route.continue().catch(() => {}) })
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=14`)
    await page.waitForTimeout(1200)
  },
  // Admin-only overlay: needs an admin backend (ADMIN_BASE, e.g. AUTH_MODE=disabled).
  kozut: async page => {
    const adminBase = process.env.ADMIN_BASE ?? base
    await page.addInitScript(() => {
      localStorage.setItem('simaut.welcomeSeen', '1')
      localStorage.setItem('map.layerPrefs.v1', JSON.stringify({ mapStyle: 'light', open: false, kozut: true, dimStale: false }))
    })
    await page.goto(`${adminBase}/?lat=47.452&lng=18.972&z=14`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(2500)
    // Click the middle of the longest SVG overlay path (the Közút sections are SVG GeoJSON).
    const pt = await page.evaluate(() => {
      const paths = [...document.querySelectorAll('.leaflet-overlay-pane svg path.leaflet-interactive')]
      let best = null
      for (const p of paths) {
        const len = p.getTotalLength()
        const m = p.getPointAtLength(len / 2)
        const ctm = p.getScreenCTM()
        const x = m.x * ctm.a + ctm.e, y = m.y * ctm.d + ctm.f
        if (x < 60 || y < 120 || x > innerWidth - 60 || y > innerHeight - 160) continue
        if (!best || len > best.len) best = { len, x, y }
      }
      return best
    })
    if (pt) await page.mouse.click(pt.x, pt.y)
  },
  about: async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/rolunk`, { waitUntil: 'networkidle' })
  },
  'not-found': async page => {
    await page.addInitScript(seen)
    await page.goto(`${base}/nincs-ilyen-oldal`, { waitUntil: 'networkidle' })
  },
  'api-down': async page => {
    await page.addInitScript(seen)
    await page.route('**/graphql', route => route.abort())
    await page.goto(`${base}/?lat=47.505&lng=19.0&z=14`)
    await page.waitForTimeout(4000)
  },
}

const browser = await chromium.launch({ headless: true })
try {
  for (const [vpName, vp] of Object.entries(VIEWPORTS)) {
    for (const [name, run] of Object.entries(STATES)) {
      if (only && !only.includes(name)) continue
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, ...vp })
      const page = await ctx.newPage()
      try {
        await run(page)
        const out = `${outDir}/${vpName}-${name}.png`
        if (name !== 'loading') await settle(page)
        await page.screenshot({ path: out, fullPage: name === 'about' })
        console.log(`ok ${out}`)
      } catch (err) {
        console.log(`FAIL ${vpName}-${name}: ${err.message.split('\n')[0]}`)
      } finally {
        await ctx.close()
      }
    }
  }
} finally {
  await browser.close()
}
