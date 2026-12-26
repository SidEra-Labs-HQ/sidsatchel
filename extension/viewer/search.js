/* Search for the saved copy. Press Ctrl+K on any page. No internet needed. */
(function () {
  'use strict'
  const make = (tag, css, props) => { const e = Object.assign(document.createElement(tag), props); e.style.cssText = css || ''; return e }
  const flat = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  let all, box

  // Every word must appear. Matches in the title come first.
  function find(text) {
    const words = flat(text).split(/\s+/).filter(Boolean)
    if (!words.length) return []
    all ||= (window.CANVAS_SEARCH || []).map(e => ({ ...e, title: flat(e.t), body: flat(e.t + ' ' + e.c + ' ' + e.k + ' ' + (e.x || '')) }))
    return all.filter(e => words.every(w => e.body.includes(w))).map(e => [words.filter(w => e.title.includes(w)).length, e]).sort((a, b) => b[0] - a[0]).slice(0, 60).map(x => x[1])
  }
  function snippet(e, text) {
    const x = e.x || '', w = flat(text).split(/\s+/)[0], at = flat(x).indexOf(w)
    return at < 0 ? '' : (at > 40 ? '...' : '') + x.slice(Math.max(0, at - 40), at + 110)
  }
  window.CO_SEARCH = links => {
    if (box) return box.close()
    const before = document.activeElement
    const back = make('div', 'position:fixed;inset:0;z-index:2147482000;background:rgba(0,0,0,.45);font:16px/1.45 "Lato Extended",Lato,"Helvetica Neue",Arial,sans-serif;color:#2D3B45', { id: 'co-search' })
    const card = make('div', 'max-width:680px;margin:8vh auto 0;background:#fff;border-radius:8px;box-shadow:0 8px 40px rgba(0,0,0,.35);overflow:hidden')
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', 'Search this copy')
    const input = make('input', 'width:100%;height:auto;margin:0;box-sizing:border-box;border:0;outline:0;font:inherit;font-size:20px;padding:18px 20px;border-bottom:1px solid #C7CDD1;box-shadow:none', { type: 'search', placeholder: 'Search your saved courses', autocomplete: 'off' })
    input.setAttribute('aria-label', 'Search your saved courses')
    const list = make('div', 'max-height:60vh;overflow:auto')
    const say = text => list.replaceChildren(make('p', 'margin:0;padding:18px 20px;color:#556572', { textContent: text }))
    const draw = () => {
      const got = find(input.value)
      if (!got.length) return say(input.value.trim() ? 'Nothing found. Try fewer words.' : 'Pages, assignments, files, discussions, quizzes and announcements.')
      list.replaceChildren(...got.map(e => {
        const a = make('a', 'display:block;padding:10px 20px;border-bottom:1px solid #E8EAEC;text-decoration:none;color:inherit', { href: e.u, className: e.k === 'File' ? 'preview_in_overlay' : '' })
        a.append(make('b', 'display:block;color:#0374B5', { textContent: e.t }), make('span', 'font-size:14px;color:#556572', { textContent: e.k + ' in ' + e.c }))
        const s = snippet(e, input.value)
        if (s) a.append(make('span', 'display:block;font-size:14px;overflow-wrap:anywhere', { textContent: s }))
        return a
      }))
      links(list)
      for (const a of list.querySelectorAll('a')) a.addEventListener('click', () => setTimeout(() => box?.close()), true)
    }
    input.addEventListener('input', draw)
    back.addEventListener('keydown', e => {
      const rows = [...list.querySelectorAll('a')], at = rows.indexOf(document.activeElement)
      if (e.key === 'Escape') { e.stopPropagation(); box.close() }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (rows[at + (e.key === 'ArrowDown' ? 1 : -1)] || (at < 0 ? rows[0] : input))?.focus() }
      else if (e.key === 'Enter' && document.activeElement === input) rows[0]?.click()
    })
    back.addEventListener('click', e => { if (e.target === back) box.close() })
    box = { close() { back.remove(); box = null; before?.focus?.() } }
    card.append(input, list); back.append(card); document.body.append(back)
    draw(); input.focus()
  }
})()
