// Runs inside a Canvas page: waits until it has finished drawing, opens folded parts, then takes an
// exact copy of what is on the screen. The copy has no scripts, tokens or tracking in it.
globalThis.CO_GRAB ||= (() => {
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== 'hidden' }
  const BUSY = '[role=progressbar]:not([aria-valuenow]),[aria-busy=true],.spinner,.loading-indicator,[data-testid*=spinner i],[data-testid*=loading i]'
  const busy = () => [...document.querySelectorAll(BUSY)].some(visible) || [...document.querySelectorAll('svg > title')].some(t => /^loading/i.test(t.textContent) && visible(t.parentElement))

  async function settle(max = 25000, quiet = 700) {
    let last = performance.now()
    const start = last
    const seen = new MutationObserver(() => { last = performance.now() })
    seen.observe(document.documentElement, { childList: true, subtree: true, characterData: true })
    try {
      for (;;) {
        const now = performance.now()
        const images = [...document.images].some(i => !i.complete && i.loading !== 'lazy' && visible(i))
        if (document.readyState === 'complete' && now - last > quiet && !busy() && !(images && now - start < 10000)) return true
        // Some pages never stop changing (a clock, a counter). Take them as they are.
        if (document.readyState === 'complete' && now - start > 10000 && !busy()) return true
        if (now - start > max) return false
        await sleep(100)
      }
    } finally { seen.disconnect() }
  }

  async function scrollThrough() {
    for (const i of document.querySelectorAll('img[loading=lazy],iframe[loading=lazy]')) i.loading = 'eager'
    const el = document.scrollingElement
    for (let y = 0, n = 0; y < el.scrollHeight && n < 60; y += innerHeight * 0.9, n++) { scrollTo(0, y); await sleep(40) }
    scrollTo(0, 0)
  }

  // Only buttons with these exact words are ever pressed. They just unfold things.
  const UNFOLD = /^(expand all|expand (all )?(threads|replies|discussions?|modules)|show all|show more|load more|view more|show more replies|load more replies)$/i
  const words = b => [(b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim(), (b.getAttribute('aria-label') || '').trim()]
  async function unfold() {
    const pressed = new Map()
    for (let round = 0; round < 40; round++) {
      const b = [...document.querySelectorAll('button,[role=button],a[href="#"]')].find(b => {
        if (b.type === 'submit' && b.form) return false
        if (b.disabled || b.getAttribute('aria-disabled') === 'true' || b.hasAttribute('aria-haspopup') || !visible(b)) return false
        const more = words(b).some(w => /more/i.test(w))
        return words(b).some(w => UNFOLD.test(w)) && (pressed.get(b) || 0) < (more ? 30 : 1)
      })
      if (!b) break
      pressed.set(b, (pressed.get(b) || 0) + 1)
      b.click()
      await sleep(150)
      await settle(10000)
    }
    // Folded modules that have no "Expand All" button.
    let any = false
    for (const m of document.querySelectorAll('.context_module.collapsed_module .expand_module_link,[data-testid=module-header-expand-toggle][aria-expanded=false]')) if (visible(m)) { m.click(); any = true }
    if (any) await settle(10000)
  }

  const pager = () => [...document.querySelectorAll('[role=navigation],nav')].filter(n => /pagina/i.test((n.getAttribute('aria-label') || '') + ' ' + (n.dataset.testid || '') + ' ' + n.className))
    .flatMap(n => [...n.querySelectorAll('button')]).filter(b => /^\d+$/.test(b.textContent.trim().replace(/^page\s+/i, '')))
  const pageCount = () => Math.max(1, ...pager().map(b => +b.textContent.trim().replace(/^page\s+/i, '')))
  async function turnTo(n) {
    const b = pager().find(b => +b.textContent.trim().replace(/^page\s+/i, '') === n)
    if (!b) return false
    b.click()
    await sleep(200)
    return settle(15000)
  }

  function copyPage() {
    const res = new Map()
    // Each outside picture, font or style gets a marker. The extension swaps in the saved file.
    const mark = (url, kind) => {
      let u
      try { u = new URL(url, document.baseURI) } catch { return '' }
      if (!/^https?:$/.test(u.protocol)) return u.protocol === 'data:' ? u.href : ''
      u.hash = ''
      if (!res.has(u.href)) res.set(u.href, { n: res.size, url: u.href, kind })
      return `@@CO${res.get(u.href).n}@@`
    }
    const cssText = (text, base) => text.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"\s]*))\s*\)/g, (all, a, b, c) => {
      const raw = a ?? b ?? c ?? ''
      if (!raw || raw.startsWith('#') || raw.startsWith('data:')) return all
      let u
      try { u = new URL(raw, base) } catch { return all }
      return `url("${mark(u.href, 'any')}")`
    })
    const sheetText = s => { try { return [...s.cssRules].map(r => r.cssText).join('\n') } catch { return '' } }
    const DROP = new Set(['script', 'noscript', 'base', 'template', 'object', 'embed', 'portal'])

    function shell(el, out) {
      const card = out.createElement('div')
      const r = el.getBoundingClientRect()
      card.className = 'co-embed'
      card.dataset.coEmbed = el.src || el.currentSrc || el.querySelector?.('source')?.src || ''
      card.dataset.coTitle = el.title || el.getAttribute('aria-label') || ''
      const media = el.dataset.mediaId || el.getAttribute('data-media_comment_id')
      if (media) card.dataset.coMedia = media
      // Your own handed-in work is shown by an outside viewer. Its address says which file it is.
      try { const b = new URL(card.dataset.coEmbed).searchParams.get('blob'), j = b && JSON.parse(atob(b.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (j?.attachment_id) card.dataset.coFile = String(j.attachment_id) } catch {}
      if (/canvadoc|[?&](verifier|token|blob)=/i.test(card.dataset.coEmbed)) card.dataset.coEmbed = ''
      card.style.cssText = `width:${Math.round(r.width)}px;max-width:100%;min-height:${Math.min(Math.round(r.height), 600)}px`
      return card
    }

    function copy(node, out, doc) {
      if (node.nodeType === 3) return out.createTextNode(node.data)
      if (node.nodeType !== 1) return null
      const tag = node.localName
      if (DROP.has(tag)) return null
      if (tag === 'meta' && (node.httpEquiv || /csrf|token/i.test(node.name))) return null
      if (tag === 'input' && node.type === 'hidden') return null
      if (tag === 'link') {
        const rel = node.rel.toLowerCase()
        if (/\bstylesheet\b/.test(rel)) {
          if (node.disabled || !node.href) return null
          const l = out.createElement('link')
          l.setAttribute('rel', 'stylesheet')
          if (node.media) l.setAttribute('media', node.media)
          l.setAttribute('href', mark(node.href, 'css'))
          return l
        }
        if (/\bicon\b/.test(rel)) { const l = out.createElement('link'); l.setAttribute('rel', 'icon'); l.setAttribute('href', mark(node.href, 'any')); return l }
        return null
      }
      if (tag === 'style') {
        const s = out.createElement('style')
        if (node.media) s.setAttribute('media', node.media)
        const text = node.textContent.trim() ? node.textContent : node.sheet ? sheetText(node.sheet) : ''
        s.textContent = cssText(text, doc.baseURI).replace(/<\/style/gi, '<\\/style')
        return s
      }
      if (tag === 'canvas') {
        const i = out.createElement('img')
        try { i.setAttribute('src', node.toDataURL()) } catch {}
        for (const a of ['class', 'style', 'id', 'width', 'height']) if (node.hasAttribute(a)) i.setAttribute(a, node.getAttribute(a))
        return i
      }
      if (tag === 'video' || tag === 'audio') return shell(node, out)
      if (tag === 'iframe' || tag === 'frame') {
        if (!visible(node)) return null
        let inner = null
        try { inner = node.contentDocument } catch {}
        if (!inner?.body || !inner.body.childNodes.length || /\/(media_objects_iframe|media_attachments_iframe|external_tools)\b/.test(node.src)) return shell(node, out)
        const f = out.createElement('iframe')
        for (const a of ['class', 'id', 'title', 'width', 'height']) if (node.hasAttribute(a)) f.setAttribute(a, node.getAttribute(a))
        const r = node.getBoundingClientRect()
        f.style.cssText = `${node.style.cssText};width:${Math.round(r.width)}px;height:${Math.round(r.height)}px;max-width:100%`
        f.setAttribute('srcdoc', page(inner))
        return f
      }

      const el = out.importNode(node, false)
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase()
        if (n.startsWith('on') || /canvadoc|session_url|ping_url/.test(n) || /^(srcset|sizes|integrity|nonce|crossorigin|autofocus|ping|formaction|action|target|loading|http-equiv)$/.test(n)) el.removeAttribute(a.name)
        else if (n === 'style' && /url\(/i.test(a.value)) el.setAttribute('style', cssText(a.value, doc.baseURI))
        else if (n === 'background') el.setAttribute(a.name, mark(a.value, 'any'))
      }
      if (tag === 'a' || tag === 'area') {
        const raw = node.getAttribute('href')
        if (raw != null) el.setAttribute('href', raw.trim().startsWith('#') ? raw.trim() : /^(https?|mailto|tel):$/.test(node.protocol) ? node.href : '#')
      } else if (tag === 'img') {
        const src = node.currentSrc || node.src
        if (src.startsWith('blob:')) {
          try { const c = document.createElement('canvas'); c.width = node.naturalWidth; c.height = node.naturalHeight; c.getContext('2d').drawImage(node, 0, 0); el.setAttribute('src', c.toDataURL()) } catch { el.removeAttribute('src') }
        } else if (src) el.setAttribute('src', mark(src, 'image'))
      } else if (tag === 'source') return null
      else if (tag === 'input') {
        if (/^(checkbox|radio)$/.test(node.type)) el.toggleAttribute('checked', node.checked)
        else if (node.type === 'password' || node.type === 'file') el.removeAttribute('value')
        else if (node.type === 'image') el.setAttribute('src', mark(node.src, 'image'))
        else el.setAttribute('value', node.value)
      } else if (tag === 'option') el.toggleAttribute('selected', node.selected)
      else if (tag === 'image' || tag === 'use') {
        const raw = node.getAttribute('href') || node.getAttribute('xlink:href')
        if (raw && !raw.startsWith('#')) { el.removeAttribute('xlink:href'); el.setAttribute('href', mark(raw, 'image')) }
      }
      if (tag === 'textarea') { el.textContent = node.value; return el }
      // Pop-up messages come and go, so they are left out.
      if (/^flash_(message|screenreader)_holder$/.test(node.id)) return el

      let shadow = null
      try { shadow = chrome.dom.openOrClosedShadowRoot(node) } catch {}
      if (shadow && !/^(input|textarea|select|details|img|progress|meter)$/.test(tag)) {
        const t = out.createElement('template')
        t.setAttribute('shadowrootmode', 'open')
        for (const k of shadow.childNodes) { const c = copy(k, out, doc); if (c) t.content.append(c) }
        for (const s of shadow.adoptedStyleSheets || []) { const e = out.createElement('style'); e.textContent = cssText(sheetText(s), doc.baseURI); t.content.append(e) }
        el.append(t)
      }
      for (const k of node.childNodes) { const c = copy(k, out, doc); if (c) el.append(c) }
      return el
    }

    function page(doc) {
      const out = document.implementation.createHTMLDocument('')
      const root = copy(doc.documentElement, out, doc)
      const head = root.querySelector('head') || root.insertBefore(out.createElement('head'), root.firstChild)
      for (const s of doc.adoptedStyleSheets || []) { const e = out.createElement('style'); e.textContent = cssText(sheetText(s), doc.baseURI); head.append(e) }
      if (doc === document) head.insertAdjacentHTML('afterbegin', '<meta charset="utf-8">@@CO-HEAD@@')
      return (doc.compatMode === 'BackCompat' ? '' : '<!doctype html>\n') + root.outerHTML
    }
    const html = page(document)
    return { html, res: [...res.values()] }
  }

  function info() {
    const nav = performance.getEntriesByType('navigation')[0]
    const more = [...document.querySelectorAll('a[href]')].filter(a => a.origin === location.origin && a.pathname === location.pathname && /[?&]page=\d+/.test(a.search)).map(a => a.origin + a.pathname + '?page=' + new URLSearchParams(a.search).get('page'))
    // Your finished attempts at this quiz. These show results and never start anything.
    const quiz = /^\/courses\/\d+\/quizzes\/\d+$/.test(location.pathname) && location.pathname
    if (quiz) for (const a of document.querySelectorAll('a[href]')) if (a.origin === location.origin && a.pathname === quiz + '/history' && /[?&]version=\d+/.test(a.search)) more.push(a.origin + a.pathname + a.search)
    return { url: location.href, status: nav?.responseStatus || 200, limited: /rate limit exceeded/i.test((document.body?.innerText || '').slice(0, 300)), password: !!document.querySelector('input[type=password]'), title: document.title, more: [...new Set(more)] }
  }
  return { info, settle, scrollThrough, unfold, pageCount, turnTo, copyPage }
})()
