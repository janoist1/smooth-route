// Build the raster brand assets in public/ from the SVG masters (T-151).
// Lead-run only (needs Playwright's headless shell; Codex cannot start Chromium).
//   cd frontend && node scripts/build-brand-assets.mjs
// Writes public/brand/{favicon-32,apple-touch-icon,icon-192,icon-512,icon-maskable-512}.png
// and public/og-image.png (1200x630). Masters: brand/t6/*.svg (built by brand/t6/build.py).
// Road colours in the OG image come from shared/rqi_scale.json, brand colours from brand/palette.json.
import { chromium } from '@playwright/test'
import { readFileSync, copyFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const frontend = resolve(here, '..')
const root = resolve(frontend, '..')
const t6 = resolve(root, 'brand/t6')
const pub = resolve(frontend, 'public')
const palette = JSON.parse(readFileSync(resolve(root, 'brand/palette.json'), 'utf8'))
const scale = JSON.parse(readFileSync(resolve(root, 'shared/rqi_scale.json'), 'utf8'))
const c = palette.colors
const levels = scale.levels.map(level => level.color) // best first
const font = name => pathToFileURL(resolve(frontend, 'node_modules/@fontsource-variable', name)).href

// Public SVGs are copies of the masters.
for (const f of ['mark.svg', 'favicon.svg', 'app-icon.svg', 'logo-dark.svg', 'logo-light.svg']) {
  copyFileSync(resolve(t6, f), resolve(pub, 'brand', f))
}

const svgPage = (file, size) => `<!doctype html><html><body style="margin:0;background:transparent">
<img src="${pathToFileURL(resolve(t6, file)).href}" width="${size}" height="${size}" style="display:block"></body></html>`

const ICONS = [
  ['favicon.svg', 32, 'brand/favicon-32.png'],
  ['app-icon.svg', 180, 'brand/apple-touch-icon.png'],
  ['mark.svg', 192, 'brand/icon-192.png'],
  ['mark.svg', 512, 'brand/icon-512.png'],
  ['app-icon.svg', 512, 'brand/icon-maskable-512.png'],
]

// A stylised map strip: four roads in the quality colours, dark casing, the violet route band under two of them.
const roads = [
  ['M-20 300 C120 280 230 330 330 380 S520 440 640 420', 1],
  ['M120 640 C150 540 220 470 300 430 S430 380 470 330', 2],
  ['M470 330 L540 260', 3],
  ['M540 260 L600 180 C620 140 640 80 660 -20', 0],
  ['M300 430 C380 450 470 500 560 520 S700 540 720 560', 0],
  ['M-20 520 C80 520 190 450 300 430', 4],
]
const route = 'M120 640 C150 540 220 470 300 430 S430 380 470 330 L540 260 L600 180 C620 140 640 80 660 -20'
const mapSvg = `<svg width="560" height="630" viewBox="40 0 560 630" xmlns="http://www.w3.org/2000/svg">
<rect x="0" y="0" width="720" height="640" fill="#eef1f4"/>
<path d="M60 40 C150 20 250 70 250 150 C250 220 160 250 90 220 C30 190 20 90 60 40Z" fill="#dde8dc"/>
<path d="M420 -10 C400 120 470 230 440 340 C410 450 470 560 450 640 L520 640 C540 560 480 450 510 340 C540 230 480 120 500 -10Z" fill="#c3d5e8"/>
${['M0 120 L720 160', 'M0 470 L720 380', 'M200 0 L260 640', 'M640 0 L690 640'].map(d => `<path d="${d}" stroke="#d6dce3" stroke-width="12" fill="none"/><path d="${d}" stroke="#fff" stroke-width="8" fill="none"/>`).join('')}
<path d="${route}" stroke="${palette.map.route}" stroke-width="20" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>
${roads.map(([d, i]) => `<path d="${d}" stroke="${palette.map.casing}" stroke-width="10" fill="none" stroke-linecap="round" opacity="0.6"/><path d="${d}" stroke="${levels[i]}" stroke-width="7" fill="none" stroke-linecap="round"/>`).join('')}
</svg>`

const og = `<!doctype html><html><head><style>
@font-face{font-family:Archivo;src:url(${font('archivo/files/archivo-latin-ext-wght-normal.woff2')}) format('woff2');font-weight:100 900;unicode-range:U+0100-024F}
@font-face{font-family:Archivo;src:url(${font('archivo/files/archivo-latin-wght-normal.woff2')}) format('woff2');font-weight:100 900}
@font-face{font-family:Inter;src:url(${font('inter/files/inter-latin-ext-wght-normal.woff2')}) format('woff2');font-weight:100 900;unicode-range:U+0100-024F}
@font-face{font-family:Inter;src:url(${font('inter/files/inter-latin-wght-normal.woff2')}) format('woff2');font-weight:100 900}
body{margin:0}
</style></head><body>
<div style="position:relative;width:1200px;height:630px;overflow:hidden;background:${c.brand};font-family:Inter">
<div style="position:absolute;right:0;top:0">${mapSvg}</div>
<div style="position:absolute;left:640px;top:0;width:80px;height:630px;background:linear-gradient(90deg,${c.brand},rgba(11,99,197,0))"></div>
<div style="position:absolute;left:72px;top:72px;width:560px;display:flex;flex-direction:column;gap:28px">
<img src="${pathToFileURL(resolve(t6, 'logo-dark.svg')).href}" style="height:64px;width:auto;align-self:flex-start">
<div style="font-family:Archivo;font-weight:750;font-size:76px;line-height:1.02;letter-spacing:-0.02em;color:#fff">Jó tudni, merre simább.</div>
<div style="font-size:28px;line-height:1.4;color:#fff">Nézd meg a már elemzett utak becsült állapotát indulás előtt.</div>
</div>
<div style="position:absolute;left:72px;bottom:56px;display:flex;align-items:center;gap:18px;color:#fff;font-size:22px;font-weight:600">
<span>simaut.hu</span>
<span style="display:flex;gap:6px">${levels.map(col => `<span style="width:34px;height:10px;border-radius:5px;background:${col};box-shadow:0 0 0 2px rgba(255,255,255,.85)"></span>`).join('')}</span>
</div>
</div></body></html>`

// Pages load from file:// so they may read the local fonts and SVG masters.
const tmp = mkdtempSync(resolve(tmpdir(), 'simaut-brand-'))
const asFile = (name, html) => {
  const file = resolve(tmp, name)
  writeFileSync(file, html)
  return pathToFileURL(file).href
}

const browser = await chromium.launch({ headless: true })
try {
  for (const [file, size, out] of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    await page.goto(asFile(`icon-${size}.html`, svgPage(file, size)), { waitUntil: 'load' })
    await page.screenshot({ path: resolve(pub, out), omitBackground: true })
    await page.close()
    console.log(`ok ${out}`)
  }
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.goto(asFile('og.html', og), { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: resolve(pub, 'og-image.png') })
  console.log('ok og-image.png')
} finally {
  await browser.close()
}
