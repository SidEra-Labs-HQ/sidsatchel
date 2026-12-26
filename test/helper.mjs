// Runs the real extension in a real browser against the fake Canvas, then opens the result with the internet off.
import { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync, mkdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { launch } from './cdp.mjs'
import { startFake } from './fake-canvas.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const tmp = mkdtempSync(join(tmpdir(), 'canvas-offline-'))
export const shots = process.env.SHOTS
export let fake, br, ext, downs = join(tmp, 'downloads'), out = join(tmp, 'out')

before(async () => {
  mkdirSync(downs)
  fake = await startFake({ limitEvery: 37 })
  // Same extension, but already allowed on this computer's own test address.
  const dir = join(tmp, 'ext')
  cpSync(join(here, '../extension'), dir, { recursive: true })
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json')))
  m.host_permissions = ['http://127.0.0.1/*', 'http://localhost/*', 'https://*/*']
  delete m.optional_host_permissions
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m))
  // The normal way to set the Downloads folder, so the zip gets its real name.
  mkdirSync(join(tmp, 'profile/Default'), { recursive: true })
  writeFileSync(join(tmp, 'profile/Default/Preferences'), JSON.stringify({ download: { default_directory: downs, prompt_for_download: false } }))
  br = await launch({ profile: join(tmp, 'profile') })
  ext = (await br.send('Extensions.loadUnpacked', { path: dir })).id
  const p = await br.open(fake.origin + '/login/go')
  await p.until(() => document.body?.innerText === 'ready')
  await p.close()
})
after(async () => { await br?.close(); fake?.close(); await new Promise(r => setTimeout(r, 500)); if (process.env.KEEP) console.log('kept in', tmp); else rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) })

export async function copy({ options = {}, pick, during } = {}) {
  const p = await br.open(`chrome-extension://${ext}/app.html?from=${encodeURIComponent(fake.origin)}`)
  await p.until(() => !document.getElementById('connect').hidden)
  await p.eval(() => document.querySelector('#connect button').click())
  await p.until(() => !document.getElementById('choose').hidden)
  const listed = await p.eval(() => [...document.querySelectorAll('#courses label')].map(l => [l.innerText.trim(), l.firstChild.checked, l.firstChild.disabled]))
  await p.eval((o, pick) => {
    for (const [k, v] of Object.entries(o)) { const e = document.getElementById(k); e.type === 'checkbox' ? e.checked = v : e.value = v }
    if (pick) document.querySelectorAll('#courses input').forEach(b => { b.checked = !b.disabled && pick.includes(b.value) })
    document.getElementById('start').click()
  }, options, pick)
  await p.until(() => document.getElementById('choose').hidden || document.getElementById('msg').className === 'bad')
  if (during) await during(p)
  await p.until(() => !document.getElementById('done').hidden || document.getElementById('msg').className === 'bad', 100000)
  if (await p.eval(() => document.getElementById('done').hidden)) throw new Error(await p.eval(() => document.getElementById('msg').textContent))
  const result = await p.eval(() => ({ msg: document.getElementById('msg').textContent, how: document.getElementById('how').innerText, issues: [...document.querySelectorAll('#issues tr')].map(r => r.textContent.replace(/\s+/g, ' ')) }))
  if (shots) await p.shot(join(shots, 'extension-done.png'))
  assert.deepEqual(p.errors.filter(e => !/40\d|500|ERR_CONTENT_LENGTH|Failed to load resource/.test(e)), [])
  await p.close()
  return { listed, ...result }
}
export function unzip() {
  const zips = readdirSync(downs).filter(f => f.endsWith('.zip')).sort((a, b) => statSync(join(downs, a)).mtimeMs - statSync(join(downs, b)).mtimeMs)
  rmSync(out, { recursive: true, force: true }); mkdirSync(out)
  execFileSync('C:/Windows/System32/tar.exe', ['-xf', join(downs, zips.at(-1)), '-C', out])
  return zips
}
export async function offline() {
  const p = await br.open()
  await p.s('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  p.path = () => p.eval(() => decodeURIComponent(location.pathname.split('/').pop()) + location.hash)
  p.click = async (sel, want) => { await p.until(s => !!document.querySelector(s), 8000, sel); await p.eval(s => document.querySelector(s).click(), sel); await p.until(w => document.title.includes(w) && document.readyState === 'complete', 8000, want) }
  // A real mouse click. Browsers only allow repeated downloads after one.
  p.press = async (sel, frame) => {
    const [x, y] = await p.eval((s, f) => { const box = f && document.querySelector(f), e = (box ? box.contentDocument : document).querySelector(s); box?.scrollIntoView({ block: 'center' }); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), b = box ? box.getBoundingClientRect() : { x: 0, y: 0 }; return [b.x + r.x + r.width / 2, b.y + r.y + r.height / 2] }, sel, frame || null)
    for (const type of ['mousePressed', 'mouseReleased']) await p.s('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
  return p
}
