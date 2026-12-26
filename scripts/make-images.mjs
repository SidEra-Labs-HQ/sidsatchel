// Draws the extension icons, wordmark and social picture from assets/icon.svg, using a browser you already have.
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launch } from '../test/cdp.mjs'
const at = p => new URL('../' + p, import.meta.url)
const icon = 'data:image/svg+xml;base64,' + readFileSync(at('assets/icon.svg')).toString('base64')
const font = 'data:font/woff2;base64,' + readFileSync(at('extension/viewer/fonts/lato-700.woff2')).toString('base64')
const css = `@font-face{font-family:L;src:url(${font})}*{margin:0;box-sizing:border-box}body{font-family:L;display:flex;align-items:center}`
const word = color => `<style>${css}body{gap:26px;height:140px;width:560px;justify-content:center;color:${color};font-size:76px;letter-spacing:-2px}</style><img src="${icon}" width=128 height=128>SidSatchel`
const social = `<style>${css}body{width:1280px;height:640px;padding:0 90px;gap:70px;background:linear-gradient(135deg,#101A33,#04070F);color:#fff}h1{font-size:104px;letter-spacing:-3px}p{font-size:40px;line-height:1.35;color:#C5D3EA;margin-top:18px}small{display:block;font-size:26px;color:#5AAEFF;margin-top:34px}</style><img src="${icon}" width=330 height=330><div><h1>SidSatchel</h1><p>Your Canvas courses, saved to your computer and opened without the internet.</p><small>SidEra Labs</small></div>`
const jobs = [...[16, 48, 128].map(n => [`extension/icons/${n}.png`, n, n, `<style>*{margin:0}</style><img src="${icon}" width=${n} height=${n} style="display:block">`, 1]),
  ['assets/logo.png', 560, 140, word('#0B1530'), 2], ['assets/logo-dark.png', 560, 140, word('#FFFFFF'), 2], ['.github/social-preview.png', 1280, 640, social, 1]]
const profile = mkdtempSync(join(tmpdir(), 'sidsatchel-img-'))
const br = await launch({ profile })
for (const [file, width, height, html, deviceScaleFactor] of jobs) {
  const p = await br.open()
  await p.s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false })
  await p.s('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
  await p.eval(async h => { document.open(); document.write('<!doctype html>' + h); document.close(); await document.fonts.load('20px L').catch(() => {}); await Promise.all([...document.images].map(i => i.decode())) }, html)
  const { data } = await p.s('Page.captureScreenshot', { format: 'png' })
  writeFileSync(at(file), Buffer.from(data, 'base64'))
}
await br.close()
await new Promise(r => setTimeout(r, 400))
rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
