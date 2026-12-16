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
    const toggle = page.locator('.map-legend__toggle')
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
    await page.locator('.route-planner button', { hasText: /útvonal/i }).first().click()
    await page.waitForTimeout(5000)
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
        await settle(page)
        const out = `${outDir}/${vpName}-${name}.png`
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
