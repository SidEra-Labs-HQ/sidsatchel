/* The file pop-up and the Download button in the saved copy. No internet needed. */
(function () {
  'use strict'
  const { kindOf, officeOf } = window.COLinks
  const make = (tag, css, props) => { const e = Object.assign(document.createElement(tag), props); e.style.cssText = css || ''; return e }
  const link = f => f.up + f.path.split('/').map(encodeURIComponent).join('/')
  const nameOf = f => f.name || (f.path || '').split('/').pop() || 'File'
  const press = props => { const a = make('a', 'display:none', props); document.body.append(a); a.click(); a.remove() }

  // Browsers ignore "download" on pages opened from a folder: they just show the file. So smaller files also
  // sit in the copy as a script that hands over the same bytes, and those can be saved.
  let codes
  function bytes(text) {
    if (!codes) { codes = new Map(); [...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i))].forEach((c, i) => codes.set(c.charCodeAt(0), i)) }
    const out = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); out[i] = c < 128 ? c : codes.get(c) }
    return out
  }
  const waiting = {}
  window.CANVAS_SAVE = (id, text) => { waiting[id]?.(text) }
  function load(f) {
    return new Promise((ok, no) => {
      const s = make('script', '', { charset: 'windows-1252', src: `${f.up}data/save/${f.id}.js` })
      const end = (fn, x) => { delete waiting[f.id]; s.remove(); fn(x) }
      waiting[f.id] = text => end(ok, text)
      s.onerror = () => end(no, new Error('missing'))
      document.head.append(s)
    })
  }
  async function save(f) {
    if (!f.path) return show(f)
    if (f.save) {
      try {
        const url = URL.createObjectURL(new Blob([bytes(await load(f))], { type: 'application/octet-stream' }))
        press({ href: url, download: f.path.split('/').pop() })
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        return
      } catch {}
    }
    // Word, zip and similar files are saved by the browser by itself.
    if (!kindOf(f.path)) return press({ href: link(f) })
    show(f, 'This file is large, so it opens instead of saving. Press Info, then "Open in a new tab", then Ctrl+S.')
  }

  let close = () => {}
  function show(f, message) {
    close()
    const before = document.activeElement
    const back = make('div', 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.65);display:flex;flex-direction:column;font:16px/1.5 "Lato Extended",Lato,"Helvetica Neue",Arial,sans-serif;color:#2D3B45', { id: 'co-file' })
    back.setAttribute('role', 'dialog'); back.setAttribute('aria-modal', 'true'); back.setAttribute('aria-label', nameOf(f))
    const bar = make('div', 'display:flex;align-items:center;gap:36px;background:#14181D;color:#fff;padding:0 28px;height:78px;box-sizing:border-box;border-bottom:1px solid #6B7780;flex:none')
    const icon = d => `<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" style="vertical-align:-3px;margin-right:5px" aria-hidden="true"><path d="${d}"/></svg>`
    const css = 'font:inherit;font-size:18px;padding:6px 2px;border:0;background:none;color:#C7CDD1;cursor:pointer;text-decoration:none;white-space:nowrap'
    const button = (text, d, fn, id) => { const b = make('button', css, { type: 'button', id, innerHTML: icon(d) }); b.append(text); b.onclick = fn; return b }
    bar.append(make('b', 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:20px', { textContent: nameOf(f) }))
    if (f.path) {
      bar.append(button('Download', 'M10 2v12M5 9.5l5 5 5-5M2 15v3h16v-3', () => save(f), 'co-file-save'))
      const facts = make('div', 'display:none;background:#fff;padding:12px 28px;border-bottom:1px solid #C7CDD1;overflow-wrap:anywhere')
      facts.append('Saved in your copy as ', make('b', '', { textContent: f.path }))
      if (kindOf(f.path)) facts.append('. ', make('a', 'color:#0374B5', { textContent: 'Open in a new tab', href: link(f), target: '_blank' }))
      bar.facts = facts
      bar.append(button('Info', 'M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17M10 9v5M10 5.5v1.5', () => { facts.style.display = facts.style.display === 'none' ? 'block' : 'none' }, 'co-file-info'))
    } else if (/^https?:/i.test(f.url || '')) bar.append(make('a', css, { textContent: 'Open on Canvas', href: f.url, target: '_blank', rel: 'noopener noreferrer' }))
    const x = button('Close', 'M4 4l12 12M16 4L4 16', () => close(), 'co-file-close')
    bar.append(x)
    const body = make('div', 'flex:1;min-height:0;display:flex;align-items:center;justify-content:center')
    const kind = f.path && kindOf(f.path)
    if (message) body.append(note(message))
    else if (!f.path) body.append(note('This file is not in your copy. ' + (f.why || 'It was not found when the copy was made.')))
    else if (kind === 'pdf' || kind === 'text') { const i = make('iframe', 'width:100%;height:100%;border:0;background:#fff', { title: nameOf(f) }); if (kind === 'text') i.setAttribute('sandbox', ''); i.src = link(f); body.append(i) }
    else if (kind === 'image') body.append(make('img', 'max-width:100%;max-height:100%;background:#fff', { src: link(f), alt: nameOf(f) }))
    else if (kind) body.append(make(kind, 'max-width:100%;max-height:100%', { src: link(f), controls: true }))
    else if (f.save && officeOf(f.path)) { body.append(note('Opening...')); office(f).then(e => { if (body.isConnected) body.replaceChildren(e) }) }
    else body.append(note('This kind of file opens in its own program. Press Download, then open it from your Downloads folder.'))
    back.append(bar, ...(bar.facts ? [bar.facts] : []), body)
    const key = e => { if (e.key === 'Escape') close() }
    back.addEventListener('click', e => { if (e.target === body) close() })
    document.addEventListener('keydown', key)
    close = () => { document.removeEventListener('keydown', key); back.remove(); close = () => {}; before?.focus?.() }
    document.body.append(back)
    x.focus()
  }
  // Word, Excel and PowerPoint files, drawn by our own reader.
  let reader
  async function office(f) {
    try {
      const data = bytes(await load(f))
      reader ||= new Promise((ok, no) => { const s = make('script', '', { src: f.up + 'viewer/office.js', onload: ok, onerror: no }); document.head.append(s) })
      await reader
      return await window.CO_OFFICE(data, f.path)
    } catch { return note('This file could not be shown here. Press Download, then open it from your Downloads folder.') }
  }
  const note = text => make('p', 'background:#fff;border-radius:6px;padding:28px 32px;max-width:520px;margin:0;text-align:center', { textContent: text })
  window.CO_FILES = { show, save, office }
})()
