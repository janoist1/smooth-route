// Headless screenshot for visual checks (lead-run; Codex cannot start any
// Chromium inside its macOS sandbox: Chrome aborts, the headless shell gets
// SIGTRAP; tested 2026-12-02, T-128).
//   cd frontend && node scripts/shot.mjs <url> <out.png> [width] [height] [--full]
// Uses Playwright's chromium headless shell (`npx playwright install --only-shell chromium`),
// not the Google Chrome app, so a failure never pops a macOS crash dialog.
import { chromium } from '@playwright/test'

const [url, out, width = '1280', height = '900', ...rest] = process.argv.slice(2)
if (!url || !out) {
  console.error('usage: node scripts/shot.mjs <url> <out.png> [width] [height] [--full]')
  process.exit(2)
}
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: Number(width), height: Number(height) } })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.screenshot({ path: out, fullPage: rest.includes('--full') })
  console.log(`ok ${out}`)
} finally {
  await browser.close()
}
