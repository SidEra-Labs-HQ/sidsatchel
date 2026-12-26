// Talks to Canvas. It only ever sends GET requests, so it cannot change anything.
export class CanvasError extends Error {
  constructor(kind, message, status) { super(message); this.kind = kind; this.status = status }
}
export const isStop = e => e?.name === 'AbortError' || e?.kind === 'signedout' || e?.kind === 'full'

const REASONS = {
  denied: 'Canvas does not let your account open this',
  missing: 'It is no longer on Canvas',
  network: 'The connection failed',
  busy: 'Canvas was too busy, try again later',
  badfile: 'Canvas sent a web page instead of the file',
  partial: 'The download was cut short',
  firstpost: 'You must post your own reply before you can see the others',
  signedout: 'You are signed out of Canvas'
}
const fail = (kind, status) => new CanvasError(kind, REASONS[kind], status)

// Runs jobs side by side, up to `limit` at once.
export class Pool {
  constructor(limit) { this.limit = limit; this.active = 0; this.waiting = [] }
  async run(job) {
    if (this.active >= this.limit) await new Promise(r => this.waiting.push(r))
    else this.active++
    try { return await job() } finally {
      // Hand the slot on, unless the limit was lowered meanwhile.
      if (this.waiting.length && this.active <= this.limit) this.waiting.shift()()
      else this.active--
    }
  }
  setLimit(n) {
    this.limit = n
    while (this.active < this.limit && this.waiting.length) { this.active++; this.waiting.shift()() }
  }
}

export class Canvas {
  constructor(origin, { signal, max = 8, files = 5, delay = 1000, timeout = 60000 } = {}) {
    Object.assign(this, { origin, signal, max, delay, timeout })
    this.api = new Pool(max)
    this.files = new Pool(files)
    this.pauseUntil = 0
    this.stats = { requests: 0, limited: 0 }
  }

  wait(ms) {
    return new Promise((ok, no) => {
      const stop = () => { clearTimeout(t); no(new DOMException('Stopped', 'AbortError')) }
      const t = setTimeout(() => { this.signal?.removeEventListener('abort', stop); ok() }, ms)
      if (this.signal?.aborted) stop()
      else this.signal?.addEventListener('abort', stop, { once: true })
    })
  }

  // One GET with retries. `use(response, touch)` reads the body while the time limit still applies.
  async request(url, headers, use) {
    for (let attempt = 0; ; attempt++) {
      this.signal?.throwIfAborted()
      while (this.pauseUntil > Date.now()) await this.wait(this.pauseUntil - Date.now())
      const own = new AbortController()
      let timer
      const touch = () => { clearTimeout(timer); timer = setTimeout(() => own.abort(), this.timeout) }
      const stop = () => own.abort()
      this.signal?.addEventListener('abort', stop, { once: true })
      touch()
      try {
        this.stats.requests++
        const res = await fetch(url, { method: 'GET', headers, credentials: this.ours(url) ? 'include' : 'omit', cache: 'no-store', signal: own.signal })
        this.pace(res)
        if (res.ok) return await use(res, touch)
        const text = (await res.text()).slice(0, 2000)
        if (res.status === 429 || (res.status === 403 && /rate limit exceeded/i.test(text))) {
          this.stats.limited++
          const after = Number(res.headers.get('retry-after')) * 1000
          this.pauseUntil = Math.max(this.pauseUntil, Date.now() + (after || this.delay * 2 ** Math.min(attempt, 5)))
          this.api.setLimit(Math.max(1, Math.floor(this.api.limit / 2)))
          throw fail('busy', res.status)
        }
        if (res.status === 401 && /unauthenticated|user authorization required/i.test(text)) throw fail('signedout', 401)
        if (/require_initial_post/.test(text)) throw fail('firstpost', res.status)
        if (res.status === 401 || res.status === 403) throw fail('denied', res.status)
        if (res.status === 404 || res.status === 410) throw fail('missing', res.status)
        if (res.status >= 500 || res.status === 408) throw fail('busy', res.status)
        throw new CanvasError('other', 'Canvas answered with error ' + res.status, res.status)
      } catch (e) {
        this.signal?.throwIfAborted()
        if (e.kind === 'full' || e.kind === 'name') throw e
        if (!(e instanceof CanvasError)) e = fail('network')
        const tries = e.kind === 'busy' ? (e.status === 429 || e.status === 403 ? 9 : 4) : e.kind === 'network' || e.kind === 'partial' ? 3 : 0
        if (attempt >= tries) throw e
        await this.wait(this.delay * 2 ** Math.min(attempt, 4) * (0.7 + Math.random() * 0.6))
      } finally {
        clearTimeout(timer)
        this.signal?.removeEventListener('abort', stop)
      }
    }
  }

  // Canvas says how much of our allowance is left. Slow down before it runs out.
  pace(res) {
    const left = parseFloat(res.headers.get('x-rate-limit-remaining'))
    if (Number.isNaN(left)) return
    if (left < 150) this.api.setLimit(1)
    else if (left < 300) this.api.setLimit(Math.max(1, this.max >> 1))
    else if (this.api.limit < this.max) this.api.setLimit(this.api.limit + 1)
  }

  // Your sign-in is only ever sent to Canvas itself, never to other websites.
  ours(url) {
    const u = new URL(url)
    return u.origin === this.origin || /\.(instructure\.com|inscloudgate\.net|canvas-user-content\.com)$/.test(u.hostname)
  }

  url(path, params) {
    const u = new URL(path.startsWith('http') ? path : this.origin + '/api/v1' + path)
    for (const [k, v] of Object.entries(params || {})) for (const x of [v].flat()) u.searchParams.append(k, x)
    return u.href
  }

  raw(url) {
    // Asking for text ids keeps very long Canvas ids exact.
    return this.api.run(() => this.request(url, { Accept: 'application/json+canvas-string-ids, application/json' }, async res => {
      const text = await res.text()
      let json
      try { json = JSON.parse(text.replace(/^\s*while\s*\(1\);?/, '')) } catch {
        throw fail(/<html|<!doctype/i.test(text) && res.redirected ? 'signedout' : 'busy', res.status)
      }
      return { json, link: res.headers.get('link') || '' }
    }))
  }

  async get(path, params) { return (await this.raw(this.url(path, params))).json }

  // Follows Canvas's "next page" links until the end.
  async list(path, params) {
    const all = []
    const seen = new Set()
    let next = this.url(path, { per_page: 100, ...params })
    while (next && !seen.has(next)) {
      seen.add(next)
      const { json, link } = await this.raw(next)
      if (!Array.isArray(json)) throw new CanvasError('other', 'Canvas sent an unexpected answer')
      all.push(...json)
      const m = link.split(/,\s*(?=<)/).map(p => /<([^>]+)>.*rel="?next"?/i.exec(p)).find(Boolean)
      next = null
      if (m) { const u = new URL(m[1], this.origin); next = this.origin + u.pathname + u.search }
    }
    return all
  }

  text(url) { return this.files.run(() => this.request(url, {}, res => res.text())) }

  // Saves a file straight to disk. Returns its size.
  download(url, { size, type, save, onBytes }) {
    return this.files.run(() => this.request(url, {}, async (res, touch) => {
      const got = (res.headers.get('content-type') || '').toLowerCase()
      const u = new URL(res.url || url)
      if (got.startsWith('text/html') && type && !/html/i.test(type)) {
        throw fail(/\/login|\/saml|\/sso|\/cas\b/i.test(u.pathname) ? 'signedout' : 'badfile')
      }
      let bytes = 0
      const count = new TransformStream({ transform: (chunk, c) => { touch(); bytes += chunk.byteLength; onBytes?.(chunk.byteLength); c.enqueue(chunk) } })
      const body = res.body ? res.body.pipeThrough(count) : new Blob([]).stream()
      const check = () => { if (size != null && bytes !== Number(size)) { onBytes?.(-bytes); throw fail('partial') } }
      try { await save(body, check, got) } catch (e) { if (e.kind !== 'partial') onBytes?.(-bytes); throw e }
      return bytes
    }))
  }
}
