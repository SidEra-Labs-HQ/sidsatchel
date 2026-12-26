/* Added to every saved page. Points links at the saved copy and makes menus fold. No internet needed. */
(function () {
  'use strict'
  const M = window.CANVAS_MAP
  if (!M) return
  const { parse, pageKey, fileId, officeOf } = window.COLinks
  const up = '../'
  const enc = p => up + p.split('/').map(encodeURIComponent).join('/')
  const here = M.keys[decodeURIComponent(location.pathname.split('/').pop())]
  const course = (/^\/courses\/(\d+)/.exec(here || '') || [])[1]

  // Saved pages only ask for this file, so the pop-up and Download button are added from here.
  const add = src => new Promise(ok => { const s = document.createElement('script'); s.src = up + src; s.onload = () => ok(true); s.onerror = () => ok(false); document.head.append(s) })
  const tools = add('viewer/files.js').then(() => window.CO_FILES)
  const info = (id, a, raw) => ({ id, up, path: M.files[id], save: !!M.saves?.[id], why: M.why?.[id], url: raw, name: M.files[id] ? '' : (a.getAttribute('title') || a.dataset.dialogTitle || a.textContent).trim().slice(0, 150) })
  // Works like Canvas: a file link opens a pop-up, and a download link saves the file.
  function fileLink(a, raw) {
    const id = fileId(raw, M.origin, course)
    if (!id) return false
    let u
    try { u = new URL(raw, M.origin) } catch { return false }
    const pop = a.matches('.modal_preview_link,.preview_in_overlay,.instructure_file_link,.file_preview_link') || u.searchParams.has('preview')
    const down = !pop && (a.matches('.file_download_btn') || /\/download$/.test(u.pathname) || u.searchParams.has('download'))
    const key = pageKey(u.href, M.origin)
    if (!pop && !down && M.pages[key]) return false
    const f = info(id, a, raw)
    a.setAttribute('href', f.path ? enc(f.path) : '#')
    a.removeAttribute('download')
    a.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault(); e.stopPropagation()
      tools.then(t => t ? (down ? t.save(f) : t.show(f)) : f.path && window.open(enc(f.path)))
    })
    return true
  }

  function target(href) {
    let u
    try { u = new URL(href, M.origin) } catch { return null }
    const key = pageKey(u.href, M.origin)
    if (key == null) return null
    if (M.pages[key]) return { to: enc(M.pages[key]) + u.hash }
    if (M.links[key]) return { out: M.links[key] }
    const l = M.items[key] ? { kind: 'file', id: M.items[key] } : parse(u.href, M.origin, course)
    if (l && l.kind === 'file' && M.files[l.id]) return { to: enc(M.files[l.id]), file: true }
    return { to: up + 'simple.html#/go?' + encodeURIComponent(u.href) }
  }
  function links(doc) {
    for (const a of doc.querySelectorAll('a[href],area[href]')) {
      const raw = a.getAttribute('href')
      if (!/^https?:/i.test(raw)) { if (raw === '#') a.addEventListener('click', e => e.preventDefault()); continue }
      if (fileLink(a, raw)) continue
      const t = target(raw)
      if (t && !t.out) { a.setAttribute('href', t.to); a.removeAttribute('download'); if (t.file) a.target = '_blank'; else if (doc !== document) a.target = '_top' } else { if (t) a.href = t.out; a.target = '_blank'; a.rel = 'noopener noreferrer' }
    }
    for (const box of doc.querySelectorAll('[data-co-embed]')) embed(box, doc)
    for (const f of doc.querySelectorAll('iframe')) {
      const go = () => { try { if (f.contentDocument?.body) links(f.contentDocument) } catch {} }
      if (f.contentDocument?.readyState === 'complete') go()
      f.addEventListener('load', go)
    }
  }
  function embed(box, doc) {
    const url = box.dataset.coEmbed
    const l = url && parse(url, M.origin, course)
    const id = (box.dataset.coMedia && M.media[box.dataset.coMedia]) || (l && l.kind === 'media' && M.media[l.id]) || (l && l.kind === 'file' && l.id) || box.dataset.coFile
    const path = id && M.files[id]
    const kind = path && (/\.(mp4|webm|mov|m4v|ogv)$/i.test(path) ? 'video' : /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(path) ? 'audio' : 0)
    if (kind) { const v = doc.createElement(kind); v.controls = true; v.src = enc(path); v.style.maxWidth = '100%'; v.style.width = box.style.width; box.replaceWith(v); return }
    // On a file's own page the preview comes from the saved file.
    const own = (/\/files\/(\d+)$/.exec(here || '') || [])[1] || box.dataset.coFile, file = own && M.files[own]
    if (file && /\.(pdf|png|jpe?g|gif|webp|svg|bmp|txt)$/i.test(file)) {
      const pic = !/\.(pdf|txt)$/i.test(file), v = doc.createElement(pic ? 'img' : 'iframe')
      v.src = enc(file); v.style.cssText = pic ? 'max-width:100%' : 'width:100%;height:80vh;border:1px solid #C7CDD1'
      box.replaceWith(v); return
    }
    if (file && officeOf(file) && M.saves?.[own]) {
      box.style.cssText += ';height:80vh;border:1px solid #C7CDD1;overflow:hidden'
      return tools.then(t => t?.office({ id: own, up, path: file })).then(e => e && box.replaceChildren(e))
    }
    if (file) { box.dataset.coTitle = file.split('/').pop(); box.dataset.coEmbed = '' }
    box.style.cssText += ';display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;padding:16px;border:1px solid #C7CDD1;background:#F5F5F5;color:#2D3B45;text-align:center'
    let host = ''
    try { host = new URL(url).hostname.replace(/^www\./, '') } catch {}
    const b = doc.createElement('b'), p = doc.createElement('span')
    b.textContent = box.dataset.coTitle || 'Embedded content'
    p.textContent = file ? 'This kind of file opens in its own program. Use the download link above.' : `This part ${host ? 'comes from ' + host + ' and ' : ''}needs the internet.`
    box.replaceChildren(b, p)
    if (/^https?:/i.test(url)) { const a = doc.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Open the original'; box.append(a) }
  }

  // Menus and folding sections
  const shown = (el, on) => { el.style.display = on ? (el.tagName === 'TR' ? 'table-row' : 'block') : 'none' }
  function fold(mod, on) {
    mod.classList.toggle('collapsed_module', !on)
    const c = mod.querySelector('.content')
    if (c) shown(c, on)
    for (const b of mod.querySelectorAll('.collapse_module_link,.expand_module_link')) { b.setAttribute('aria-expanded', String(on)); b.style.display = b.classList.contains(on ? 'collapse_module_link' : 'expand_module_link') ? '' : 'none' }
  }
  document.addEventListener('click', e => {
    const b = e.target.closest?.('button,a[role=button],[role=button],.collapse_module_link,.expand_module_link,.element_toggler,[aria-expanded]')
    if (!b) return
    if (b.id === 'courseMenuToggle') { const side = document.getElementById('left-side'), on = !document.body.classList.toggle('course-menu-expanded'); if (side) side.style.display = on ? 'none' : 'block'; return }
    if (b.id === 'primaryNavToggle') { document.body.classList.toggle('primary-nav-expanded'); return }
    if (b.id === 'expand_collapse_all') {
      const mods = [...document.querySelectorAll('.context_module')], on = mods.every(m => m.classList.contains('collapsed_module'))
      mods.forEach(m => fold(m, on)); b.textContent = on ? 'Collapse All' : 'Expand All'; return
    }
    const mod = b.matches('.collapse_module_link,.expand_module_link') && b.closest('.context_module')
    if (mod) { e.preventDefault(); fold(mod, mod.classList.contains('collapsed_module')); return }
    const pager = b.closest('[role=navigation],nav')
    const n = b.textContent.trim().replace(/^page\s+/i, '')
    if (pager && /^\d+$/.test(n) && here) {
      const base = here.replace(/[?&]co-page=\d+/, ''), key = n === '1' ? base : base + '?co-page=' + n
      if (M.pages[key]) { location.href = enc(M.pages[key]); return }
    }
    const part = b.getAttribute('aria-controls') && document.getElementById(b.getAttribute('aria-controls').split(' ')[0])
    if (part && b.hasAttribute('aria-expanded')) { const on = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(on)); shown(part, on) }
  })
  document.addEventListener('submit', e => e.preventDefault(), true)
  let search
  document.addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'k') return
    e.preventDefault()
    search ||= Promise.all([add('data/search.js'), add('viewer/search.js')])
    search.then(() => window.CO_SEARCH?.(links))
  })
  links(document)
})()
