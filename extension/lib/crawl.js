// Opens your real Canvas pages one after another in small windows and saves each one exactly as it looks.
import '../viewer/links.js'
import { CanvasError, isStop, Pool } from './canvas.js'
import { hash } from './collect.js'
import { cleanName } from './names.js'

const { pageKey, normId } = globalThis.COLinks
const MARK = 'canvas-offline-copy'
const FORMAT = 1
const EXT = { 'text/css': 'css', 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'font/woff2': 'woff2', 'font/woff': 'woff', 'application/font-woff2': 'woff2', 'application/font-woff': 'woff' }
const HEAD = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' file:; style-src 'self' file: 'unsafe-inline'; img-src 'self' file: data:; media-src 'self' file:; font-src 'self' file: data:; frame-src 'self' file:; form-action 'none'; base-uri 'none'"><meta name="referrer" content="no-referrer">`
const FOOT = '<script src="../viewer/links.js"></script><script src="../data/map.js"></script><script src="../viewer/offline.js"></script>'

export async function pageFile(key) {
  const name = cleanName(key === '/' ? 'dashboard' : key.replace(/^\//, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase(), 70)
  return `pages/${name}-${(await hash(key)).slice(0, 6)}.html`
}

// The list of pages to open for one course, in the order a person would: Home, then each menu section, then what is inside.
export async function planCourse(c, me, { openUnviewed } = {}) {
  const plan = new Map()
  const base = c.url
  const origin = new URL(base).origin
  const add = (url, title, stamp) => { const key = pageKey(url, origin); if (key && !plan.has(key)) plan.set(key, { key, url, title, stamp }) }
  const skip = new Set()
  const items = c.modules.flatMap(m => m.items)
  const linked = new Set(c.linked || [])
  // Opening these would tick them off as "viewed" on Canvas, so the backup view is used unless you agree.
  if (!openUnviewed) for (const i of items) if (i.rule === 'must_view' && !i.done) skip.add({ Page: 'page', Assignment: 'assignment', Discussion: 'discussion', Quiz: 'quiz', File: 'file' }[i.type] + ' ' + i.ref)
  // Some teachers show quiz results only once. Opening the page would use that up, so it is left for you.
  const once = id => !c.quizzes[id] || c.quizzes[id].once
  const ok = (kind, id) => !skip.has(kind + ' ' + id) && !(kind === 'quiz' && once(id))
  const menu = c.tabs.map(t => t.id).join()
  const stamp = x => hash(FORMAT + menu + JSON.stringify(x))

  if (c.home !== 'wiki' || ok('page', c.front)) add(base, c.name)
  for (const t of c.tabs) if (!t.external && t.id !== 'home' && new URL(t.url).origin === origin && !/\/external_tools\//.test(t.url)) add(t.url, t.label)
  const files = c.tabs.some(t => t.id === 'files')
  if (files) {
    const by = new Map(c.folders.map(f => [f.id, f]))
    for (const f of c.folders) {
      const trail = []
      for (let x = f, n = 0; x?.parent && n < 30; x = by.get(x.parent), n++) trail.unshift(encodeURIComponent(x.name))
      if (trail.length) add(`${base}/files/folder/${trail.join('/')}`, 'Folder ' + f.name)
    }
  }
  for (const [id, p] of Object.entries(c.pages)) if (ok('page', id)) add(p.url, p.title, await stamp(p))
  for (const [id, d] of Object.entries(c.discussions)) if (ok('discussion', id)) add(d.url, d.title, await stamp(d))
  for (const [id, a] of Object.entries(c.assignments)) {
    // Outside tools start up when opened and would send your details to them, so they are not opened.
    if (a.types.includes('external_tool') || !ok('assignment', id)) continue
    if (a.quiz && !ok('quiz', a.quiz)) continue
    if (a.topic && !ok('discussion', a.topic)) continue
    add(a.url, a.title, await stamp(a))
    if (a.mine && (a.mine.at || a.mine.score != null || a.mine.comments.length)) add(`${base}/assignments/${id}/submissions/${me}`, a.title + ' (my submission)', await stamp([a, 'mine']))
  }
  // A quiz's front page, with the results of attempts you finished. A quiz is never started.
  for (const [id, q] of Object.entries(c.quizzes)) if (ok('quiz', id)) add(q.url, q.title, await stamp([q, c.assignments[q.assignment]?.mine, 'results'])); else if (q.once) c.issues.push({ type: 'Quiz', name: q.title, reason: 'Its results can be opened only once, so the page was left for you', url: q.url })
  // Canvas's own page for each file, with its Download button. Pictures used inside pages do not need one.
  const inModules = new Set(items.filter(i => i.type === 'File').map(i => i.ref))
  for (const [id, f] of Object.entries(c.files)) if (!f.why && ok('file', id) && (inModules.has(id) || (f.listed && !/^image\//.test(f.type)) || linked.has(id))) add(`${base}/files/${id}`, f.name, await stamp([f.name, f.size, f.at]))
  return { plan: [...plan.values()], held: skip.size }
}

export class Crawler {
  constructor({ canvas, store, state, options = {}, workers = 4 }) {
    Object.assign(this, { canvas, store, state, options, count: workers })
    this.pool = new Pool(workers)
    this.idle = []
    this.windows = []
    this.assets = new Map()
    this.done = new Map()
    this.missing = new Set()
    state.pages ??= {}
    state.res ??= {}
    for (const k of ['alias', 'items', 'itemFiles', 'itemUrls', 'media']) state[k] ??= {}
  }

  async open() {
    const origin = this.canvas.origin
    await chrome.scripting.unregisterContentScripts({ ids: ['guard'] }).catch(() => {})
    await chrome.scripting.registerContentScripts([{ id: 'guard', js: ['page/guard.js'], matches: [origin.replace(/:\d+$/, '') + '/*'], runAt: 'document_start', world: 'MAIN', allFrames: true, persistAcrossSessions: false }])
    for (let i = 0; i < this.count; i++) {
      // Stepped, so that each window stays partly visible. Browsers draw hidden windows slowly.
      const width = Math.min(1300, screen.availWidth), height = Math.min(860, screen.availHeight)
      const place = { left: screen.availLeft + Math.min(40 + i * 70, Math.max(0, screen.availWidth - width)), top: screen.availTop + Math.min(40 + i * 60, Math.max(0, screen.availHeight - height)) }
      const w = await chrome.windows.create({ url: 'about:blank', focused: false, width, height, ...place }).catch(() => chrome.windows.create({ url: 'about:blank', focused: false }))
      this.windows.push(w.id)
      this.idle.push({ tab: w.tabs[0].id, fresh: true })
    }
    // Second lock: the browser itself refuses anything but reading from these windows.
    const tabIds = this.idle.map(w => w.tab)
    const old = (await chrome.declarativeNetRequest.getSessionRules()).map(r => r.id)
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: old,
      addRules: [
        { id: 1, priority: 1, action: { type: 'block' }, condition: { tabIds, requestMethods: ['post', 'put', 'patch', 'delete'] } },
        { id: 2, priority: 2, action: { type: 'allow' }, condition: { tabIds, requestMethods: ['post'], regexFilter: '^' + origin.replace(/[.]/g, '\\.') + '/api/graphql(\\?.*)?$', resourceTypes: ['xmlhttprequest'] } }
      ]
    })
  }
  async close() {
    for (const id of this.windows) await chrome.windows.remove(id).catch(() => {})
    this.windows = []
    await chrome.scripting.unregisterContentScripts({ ids: ['guard'] }).catch(() => {})
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [1, 2] }).catch(() => {})
  }

  go(tab, url) {
    const { signal } = this.canvas
    return new Promise((ok, no) => {
      let started = false
      const end = (fn, x) => { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); chrome.tabs.onRemoved.removeListener(gone); signal?.removeEventListener('abort', stop); fn(x) }
      const on = (id, ch) => { if (id !== tab) return; if (ch.status === 'loading') started = true; if (ch.status === 'complete' && started) end(ok) }
      const gone = id => { if (id === tab) end(no, Object.assign(new DOMException('The copying window was closed', 'AbortError'), { closed: true })) }
      const stop = () => end(no, new DOMException('Stopped', 'AbortError'))
      // A slow picture should not hold everything up. What has arrived by then is used.
      const t = setTimeout(() => end(ok), 45000)
      chrome.tabs.onUpdated.addListener(on)
      chrome.tabs.onRemoved.addListener(gone)
      signal?.addEventListener('abort', stop, { once: true })
      if (signal?.aborted) return stop()
      chrome.tabs.update(tab, { url }).catch(e => end(no, e))
    })
  }
  async ask(tab, func, ...args) {
    const [r] = await chrome.scripting.executeScript({ target: { tabId: tab }, func, args })
    return r?.result
  }

  // Saves one picture, font or style sheet, once, however many pages use it.
  asset(url, kind) {
    if (!this.assets.has(url)) this.assets.set(url, this.fetchAsset(url, kind).catch(e => { if (isStop(e)) throw e; this.missing.add(url); return null }))
    return this.assets.get(url)
  }
  async fetchAsset(url, kind) {
    const have = this.state.res[url]
    if (have && !this.options.again && await this.store.size(have) > 0) return have
    const id = await hash(url)
    let path
    if (kind === 'css') {
      const text = await this.canvas.text(url)
      const nested = new Map()
      const re = /@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?|url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/g
      for (const m of text.matchAll(re)) {
        const raw = m[1] ?? m[2] ?? m[3] ?? m[4] ?? ''
        if (raw && !/^(#|data:|about:)/i.test(raw)) try { nested.set(m[0], [new URL(raw, url).href, m[1] ? 'css' : 'any']) } catch {}
      }
      const swap = new Map(await Promise.all([...nested].map(async ([k, [u, t]]) => { const h = new URL(u).hash; const p = u.split('#')[0] === url ? null : await this.asset(u.split('#')[0], t); // "../assets/" works both from a style sheet and from a page, which matters for logos kept in style variables.
        return [k, p ? (t === 'css' ? '@import ' : '') + `url("../${p}${h}")` : t === 'css' ? '@import url("data:text/css,")' : 'url("data:,")'] })))
      path = `assets/${id}.css`
      await this.store.write(path, text.replace(re, all => swap.get(all) ?? all))
    } else {
      const ext = /\.([a-z0-9]{2,5})$/i.exec(new URL(url).pathname)?.[1]?.toLowerCase()
      await this.canvas.download(url, { type: kind === 'image' ? 'image/*' : 'any', save: (body, check, got) => this.store.save(path = `assets/${id}.${EXT[got.split(';')[0].trim()] || (/^(png|jpe?g|gif|webp|svg|ico|woff2?|ttf|otf|eot|avif)$/.test(ext || '') ? ext : 'bin')}`, body, check) })
    }
    return this.state.res[url] = path
  }

  async write(key, { html, res }) {
    const paths = await Promise.all(res.map(r => this.asset(r.url, r.kind)))
    html = html.replace(/@@CO(\d+)@@/g, (_, n) => paths[n] ? '../' + paths[n] : 'data:,').replace('@@CO-HEAD@@', () => HEAD)
    const at = html.lastIndexOf('</body>')
    html = at < 0 ? html + FOOT : html.slice(0, at) + FOOT + html.slice(at)
    const file = await pageFile(key)
    await this.store.write(file, html)
    return file
  }

  // Returns the extra pages it found, such as page 2 of a long list.
  visit(item) {
    const have = this.state.pages[item.key]
    return this.pool.run(async () => {
      this.canvas.signal?.throwIfAborted()
      if (this.done.has(item.key)) return []
      if (item.stamp && !this.options.again && have?.stamp === item.stamp && await this.store.size(have.file) > 0) { this.done.set(item.key, have.file); return [] }
      this.onStart?.(item)
      const w = this.idle.pop()
      try {
        for (let attempt = 0; ; attempt++) {
          try { return await this.capture(w, item) } catch (e) {
            if (isStop(e) || e.final || attempt >= 2) throw e
            await this.canvas.wait(this.canvas.delay * (e.kind === 'busy' ? 8 : 2) * (attempt + 1))
            await this.go(w.tab, 'about:blank')
          }
        }
      } finally { this.idle.push(w) }
    })
  }
  async capture(w, item) {
    const { origin } = this.canvas
    if (w.fresh) { await this.go(w.tab, origin + '/#' + MARK); w.fresh = false }
    await this.go(w.tab, item.url)
    // If a login page has taken over, the script may not be allowed to run there.
    let info
    try {
      // If the address did not lead to a page, the tab still shows the one before. Never save that by mistake.
      if (await this.ask(w.tab, () => { const old = !!globalThis.CO_USED; globalThis.CO_USED = true; return old })) throw new Error('same page')
      await chrome.scripting.executeScript({ target: { tabId: w.tab }, files: ['page/grab.js'] })
      info = await this.ask(w.tab, () => CO_GRAB.info())
    } catch {
      const url = (await chrome.tabs.get(w.tab)).url || ''
      if (url && !url.startsWith(origin) && /^https?:/.test(url)) throw new CanvasError('signedout', 'You are signed out of Canvas')
      throw new CanvasError('network', 'The page did not open')
    }
    const at = new URL(info.url)
    if (at.origin !== origin || /^\/login(\/|$)/.test(at.pathname)) {
      if (info.password || /login|saml|sso|auth/i.test(info.url)) throw new CanvasError('signedout', 'You are signed out of Canvas')
      throw Object.assign(new CanvasError('other', 'Canvas sends this page to another website'), { final: true })
    }
    if (info.limited || info.status === 429 || info.status >= 500) throw new CanvasError('busy', 'Canvas was too busy, try again later')
    if (info.status >= 400) throw Object.assign(new CanvasError('denied', info.status === 404 ? 'It is no longer on Canvas' : 'Canvas does not let your account open this'), { final: true })

    const landed = pageKey(info.url, origin)
    if (landed !== item.key) {
      this.state.alias[item.key] = landed
      if (this.done.has(landed)) { this.done.set(item.key, this.done.get(landed)); return [] }
    }
    const calm = await this.ask(w.tab, async () => { const ok = await CO_GRAB.settle(); await CO_GRAB.scrollThrough(); await CO_GRAB.unfold(); return await CO_GRAB.settle(25000, 250) && ok })
    this.canvas.signal?.throwIfAborted()
    const pages = await this.ask(w.tab, () => CO_GRAB.pageCount())
    // Links are often drawn late, so they are read again now that the page is finished.
    info.more = await this.ask(w.tab, () => CO_GRAB.info().more)
    const file = await this.write(landed, await this.ask(w.tab, () => CO_GRAB.copyPage()))
    for (let n = 2; n <= Math.min(pages, 100); n++) {
      if (!await this.ask(w.tab, n => CO_GRAB.turnTo(n), n)) break
      const key = landed + '?co-page=' + n
      this.state.pages[key] = { file: await this.write(key, await this.ask(w.tab, () => CO_GRAB.copyPage())) }
    }
    this.state.pages[landed] = { file, stamp: calm ? item.stamp : undefined }
    this.done.set(landed, file)
    this.done.set(item.key, file)
    if (!calm) item.slow = true
    return info.more.map(url => ({ key: pageKey(url, origin), url, title: item.title + (/\/history$/.test(new URL(url).pathname) ? ', attempt' : ', page ' + new URL(url).searchParams.get('page')) })).filter(x => x.key && !this.done.has(x.key))
  }

  // The lookup table the saved pages use to find each other.
  map(index, courses) {
    const pages = {}, keys = {}
    for (const [k, v] of Object.entries(this.state.pages)) { pages[k] = v.file; keys[v.file.slice(6)] = k }
    for (const [k, v] of Object.entries(this.state.alias)) if (pages[v]) pages[k] ??= pages[v]
    for (const [k, v] of Object.entries(this.state.items)) if (pages[v]) pages[k] ??= pages[v]
    const files = Object.fromEntries(Object.entries(this.state.files).map(([k, v]) => [k.split('/')[1], v.path]))
    const saves = Object.fromEntries(Object.keys(this.state.saves || {}).map(id => [id, 1]))
    return { origin: index.origin, pages, keys, files, saves, why: this.state.why || {}, media: this.state.media, items: this.state.itemFiles, links: this.state.itemUrls }
  }
}

// Module links have their own addresses. This notes where each one leads.
export function noteItems(c, state) {
  const base = '/courses/' + c.id
  for (const i of c.modules.flatMap(m => m.items)) {
    const key = `${base}/modules/items/${normId(i.id)}`
    const to = { Page: 'pages', Assignment: 'assignments', Discussion: 'discussion_topics', Quiz: 'quizzes' }[i.type]
    if (to) state.items[key] = `${base}/${to}/${i.ref}`
    else if (i.type === 'File') { state.itemFiles[key] = i.ref; state.items[key] = `${base}/files/${i.ref}` }
    else if (i.type === 'ExternalUrl' && /^https?:/i.test(i.link || '')) state.itemUrls[key] = i.link
  }
  Object.assign(state.media, c.media)
}
