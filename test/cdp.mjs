// A tiny driver for Chrome, Edge or Brave. No downloads needed.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
const PLACES = { chrome: 'C:/Program Files/Google/Chrome/Application/chrome.exe', edge: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', brave: 'C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe' }
export function browserPath() {
  const p = PLACES[process.env.BROWSER || ''] || Object.values(PLACES).find(existsSync)
  if (!p || !existsSync(p)) throw new Error('No Chrome, Edge or Brave found')
  return p
}
export async function launch({ profile, args = [] }) {
  const child = spawn(browserPath(), ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--window-size=1366,900', '--screen-info={1920x1080}', '--user-data-dir=' + profile, ...args, 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const [, , , toB, fromB] = child.stdio
  let id = 0, buf = Buffer.alloc(0)
  const calls = new Map(), listeners = new Set()
  fromB.on('data', d => {
    buf = Buffer.concat([buf, d])
    for (let i; (i = buf.indexOf(0)) >= 0;) {
      const m = JSON.parse(buf.subarray(0, i)); buf = buf.subarray(i + 1)
      if (m.id) { const c = calls.get(m.id); calls.delete(m.id); m.error ? c.no(new Error(c.method + ': ' + m.error.message)) : c.ok(m.result) } else for (const l of listeners) l(m)
    }
  })
  const dead = new Promise(r => child.once('exit', r))
  dead.then(() => { for (const c of calls.values()) c.no(new Error('The browser closed')); calls.clear() })
  toB.on('error', () => {})
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { calls.set(++id, { ok, no, method }); toB.write(JSON.stringify({ id, method, params, sessionId }) + '\0') })
  async function attach(targetId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const s = (m, p) => send(m, p, sessionId)
    const errors = [], requests = []
    listeners.add(m => {
      if (m.sessionId !== sessionId) return
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
      if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text + ' ' + (m.params.entry.url || ''))
      if (m.method === 'Network.requestWillBeSent') requests.push(m.params.request.url)
    })
    await Promise.all([s('Page.enable'), s('Runtime.enable'), s('Log.enable'), s('Network.enable')])
    const page = {
      s, errors, requests, targetId,
      async eval(fn, ...args) {
        const r = await s('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true })
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
        return r.result.value
      },
      async until(fn, ms = 20000, ...args) {
        const end = Date.now() + ms
        for (;;) {
          let v
          try { v = await page.eval(fn, ...args) } catch (e) { if (Date.now() > end) throw e }
          if (v) return v
          if (Date.now() > end) throw new Error('Waited too long for ' + fn + '\n' + await page.eval(() => location.href + '\n' + document.body?.innerText.slice(0, 1500)).catch(() => ''))
          await new Promise(r => setTimeout(r, 60))
        }
      },
      async goto(url) {
        const loaded = new Promise(r => { const l = m => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { listeners.delete(l); r() } }; listeners.add(l) })
        await s('Page.navigate', { url }); await loaded
      },
      async shot(file, full) { const { writeFileSync } = await import('node:fs'); const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!full }); writeFileSync(file, Buffer.from(r.data, 'base64')) },
      close: () => send('Target.closeTarget', { targetId })
    }
    return page
  }
  return {
    send, attach,
    async open(url = 'about:blank') { const { targetId } = await send('Target.createTarget', { url }); return attach(targetId) },
    async close() { send('Browser.close').catch(() => {}); await Promise.race([dead, new Promise(r => setTimeout(r, 4000))]); if (child.exitCode === null) child.kill() }
  }
}
