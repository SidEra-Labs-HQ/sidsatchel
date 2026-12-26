/* The backup view: a Canvas-style site drawn from the saved data. Works from file:// with no internet. */
(function () {
  'use strict'
  const { parse, normId } = window.COLinks
  let site = null
  const loaded = {}, waiting = {}
  window.CANVAS_OFFLINE = {
    index(d) { site = d; start() },
    course(id, d) { loaded[id] = d }
  }

  // ---- Small helpers ----
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v)
      else if (k === 'style') el.style.cssText = v
      else el.setAttribute(k, v === true ? '' : v)
    }
    for (const kid of kids.flat(9)) if (kid != null && kid !== false && kid !== '') el.append(kid)
    return el
  }
  function ico(name) {
    const i = window.CO_ICONS[name] || window.CO_ICONS.document
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    s.setAttribute('viewBox', i.box); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true')
    s.innerHTML = i.svg
    return s
  }
  const local = path => path.split('/').map(encodeURIComponent).join('/')
  const to = (c, ...rest) => '#/courses/' + [c.id, ...rest].map(encodeURIComponent).join('/')
  const day = (d, time) => { if (!d) return ''; const x = new Date(d); return isNaN(x) ? '' : x.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: x.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) + (time ? ' at ' + x.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '') }
  const size = n => n == null ? '' : n < 1024 ? n + ' bytes' : n < 1048576 ? (n / 1024).toFixed(0) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB'
  const num = n => n == null ? '' : String(+(+n).toFixed(2))
  const webUrl = u => /^https?:/i.test(u || '') ? u : null
  const out = (url, text) => webUrl(url) ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', class: 'online' }, text) : text
  const note = (icon, lock, ...kids) => h('div', { class: 'note' + (lock ? ' lock' : '') }, ico(icon), h('div', {}, kids))
  const cannot = (why, url) => note('lock', true, h('div', {}, why), out(url, 'Open on Canvas'))
  const fileIcon = f => /pdf/.test(f.type) ? 'pdf' : /^image/.test(f.type) ? 'image' : /^video/.test(f.type) ? 'video' : /^audio/.test(f.type) ? 'audio' : /word/.test(f.type) ? 'ms-word' : /sheet|excel/.test(f.type) ? 'ms-excel' : /presentation|powerpoint/.test(f.type) ? 'ms-ppt' : /zip/.test(f.type) ? 'zipped' : 'document'

  function loadCourse(id) {
    if (loaded[id]) return Promise.resolve(loaded[id])
    const card = site.courses.find(c => c.id === id)
    if (!card) return Promise.resolve(null)
    return waiting[id] ||= new Promise(done => {
      const s = h('script', { src: local(card.dir) + '/course.js' })
      s.onload = () => done(loaded[id] ? Object.assign(loaded[id], { color: card.color }) : null)
      s.onerror = () => done(null)
      document.head.append(s)
    })
  }

  // ---- Where does a Canvas link go in this copy? ----
  const KIND = { page: ['pages', 'pages'], assignment: ['assignments', 'assignments'], quiz: ['quizzes', 'quizzes'], file: ['files', 'files'] }
  function find(url, c) {
    const l = parse(url, site.origin, c && c.id)
    if (!l) return null
    if (l.kind === 'media') { const id = c?.media[l.id]; return id ? { file: c.files[id], href: to(c, 'files', id) } : { missing: true, url: l.url } }
    const t = l.kind === 'file' && c?.files[l.id] ? c : !l.course || l.course === c?.id ? c : loaded[l.course]
    if (!t) return l.course && site.courses.some(x => x.id === l.course) ? { href: '#/go?' + encodeURIComponent(l.url) } : { missing: true, url: l.url }
    if (l.kind === 'item') { const i = t.modules.flatMap(m => m.items).find(i => i.id === l.id); return i ? { href: itemHref(t, i) || to(t, 'modules') } : { missing: true, url: l.url } }
    if (l.kind === 'file') { const f = t.files[l.id]; return f ? { file: f, href: to(t, 'files', l.id), url: l.url } : { missing: true, url: l.url } }
    if (l.kind === 'discussion') { const d = t.discussions[l.id]; return d ? { href: to(t, d.ann ? 'announcements' : 'discussions', l.id) } : { missing: true, url: l.url } }
    if (KIND[l.kind]) return t[KIND[l.kind][1]][l.id] ? { href: to(t, KIND[l.kind][0], l.id) } : { missing: true, url: l.url }
    if (l.kind === 'home') return { href: to(t) }
    if (l.kind === 'tool' || l.kind === 'other') return { missing: true, url: l.url }
    return { href: to(t, l.kind) }
  }
  function itemHref(c, i) {
    if (i.why) return null
    if (i.type === 'Page') return c.pages[i.ref] && to(c, 'pages', i.ref)
    if (i.type === 'File') return c.files[i.ref] && to(c, 'files', i.ref)
    if (i.type === 'Assignment') return c.assignments[i.ref] && to(c, 'assignments', i.ref)
    if (i.type === 'Discussion') return c.discussions[i.ref] && to(c, c.discussions[i.ref].ann ? 'announcements' : 'discussions', i.ref)
    if (i.type === 'Quiz') { if (c.quizzes[i.ref]) return to(c, 'quizzes', i.ref); const a = Object.keys(c.assignments).find(a => c.assignments[a].quiz === i.ref); return a && to(c, 'assignments', a) }
  }

  // ---- Teacher-written content: cleaned, then pointed at the offline files ----
  const DROP = 'script,style,link,meta,base,template,noscript,title,frame,frameset,applet,portal'
  function rich(html, c) {
    const box = h('div', { class: 'rich' })
    if (!html) return box
    const doc = new DOMParser().parseFromString(html, 'text/html')
    doc.querySelectorAll(DROP).forEach(e => e.remove())
    for (const el of [...doc.body.querySelectorAll('*')]) {
      for (const a of [...el.attributes]) {
        const n = a.name.toLowerCase()
        if (n.startsWith('on') || /^(srcdoc|srcset|formaction|action|ping|name|autofocus|background|xlink:href)$/.test(n)) el.removeAttribute(a.name)
      }
      const tag = el.localName
      if (tag === 'a' || tag === 'area') {
        const raw = (el.getAttribute('href') || '').trim()
        el.removeAttribute('target')
        if (!raw) continue
        if (raw.startsWith('#')) {
          el.addEventListener('click', e => { e.preventDefault(); let id = raw.slice(1); try { id = decodeURIComponent(id) } catch {} ; [...box.querySelectorAll('[id]')].find(x => x.id === id)?.scrollIntoView() })
          continue
        }
        const f = find(raw, c)
        if (f?.href) el.setAttribute('href', f.href)
        else {
          let u = null
          try { u = new URL(raw, site.origin + '/courses/' + (c ? c.id : '') + '/') } catch {}
          if (!u || !/^(https?|mailto|tel):$/.test(u.protocol)) { el.removeAttribute('href'); continue }
          el.setAttribute('href', u.href)
          if (/^http/.test(u.protocol)) { el.target = '_blank'; el.rel = 'noopener noreferrer'; el.classList.add('online'); if (f) el.title = 'Not in this copy. Opens Canvas.' }
        }
      } else if (tag === 'img') {
        const raw = el.getAttribute('src') || ''
        if (/^data:image\//i.test(raw)) continue
        const f = find(raw, c)
        const path = f?.file?.path || (f && c?.assets[parse(raw, site.origin, c.id).url])
        if (path) el.setAttribute('src', local(path))
        else {
          let u = ''
          try { u = new URL(raw, site.origin).href } catch {}
          el.replaceWith(h('span', { class: 'note' }, ico('image'), h('span', {}, el.alt ? el.alt + ' ' : '', f?.file?.why ? `(picture not copied: ${f.file.why}) ` : '(picture not copied) ', out(u, 'Open'))))
        }
      } else if (/^(iframe|video|audio|embed|object)$/.test(tag)) {
        const raw = el.getAttribute('src') || el.getAttribute('data') || el.querySelector('source')?.getAttribute('src') || ''
        const id = el.getAttribute('data-media-id') || el.getAttribute('data-media_comment_id')
        const f = (id && c?.media[id] && { file: c.files[c.media[id]] }) || find(raw, c)
        if (f?.file?.path && /^(video|audio)/.test(f.file.type)) el.replaceWith(h(f.file.type.startsWith('audio') ? 'audio' : 'video', { controls: true, src: local(f.file.path) }))
        else if (f?.file?.path) el.replaceWith(h('p', {}, h('a', { href: f.href || local(f.file.path) }, ico(fileIcon(f.file)), ' ', f.file.name)))
        else {
          let u = ''
          try { u = new URL(raw, site.origin).href } catch {}
          const host = /^http/.test(u) ? new URL(u).hostname.replace(/^www\./, '') : 'another website'
          el.replaceWith(note(tag === 'audio' ? 'audio' : 'video', false, h('div', {}, h('b', {}, el.title || 'Embedded content'), ` from ${host} needs the internet.`), out(u, 'Open the original')))
        }
      } else if (/^(input|button|select|textarea)$/.test(tag)) el.setAttribute('disabled', '')
    }
    box.append(...doc.body.childNodes)
    return box
  }

  // ---- Page frame ----
  const nav = h('nav', { id: 'nav', 'aria-label': 'Main' }), app = h('div', { id: 'app' })
  function drawNav(on) {
    const item = (key, href, icon, text) => h('a', { href, class: key === on ? 'on' : null, 'aria-current': key === on ? 'page' : null }, icon, text)
    const initials = (site.user.name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase()
    nav.replaceChildren(
      h('div', { class: 'badge' }, 'Offline copy', h('br'), day(site.copied)),
      item('me', '#/report', h('span', { class: 'face' }, initials), 'Copy info'),
      item('dash', '#/', ico('dashboard'), 'Dashboard'), item('courses', '#/courses', ico('courses'), 'Courses'), item('grades', '#/grades', ico('gradebook'), 'Grades'))
  }
  function show(title, on, ...kids) { document.title = title; drawNav(on); app.replaceChildren(...kids.flat(9).filter(Boolean)); scrollTo(0, 0) }

  const SECTIONS = ['announcements', 'assignments', 'discussions', 'grades', 'pages', 'files', 'syllabus', 'quizzes', 'modules']
  let menuShut = false
  function frame(c, section, trail, body, side) {
    const link = t => {
      const ok = t.id === 'home' || SECTIONS.includes(t.id)
      const on = t.id === section || (t.id === 'home' && section === 'home')
      return h('a', { href: t.id === 'home' ? to(c) : ok ? to(c, t.id) : to(c, 'tab', t.id), class: [on && 'on', !ok && 'off'].filter(Boolean).join(' ') || null }, t.label, t.external && ico('external-link'))
    }
    const wrap = h('div', { class: 'course' + (menuShut ? ' shut' : '') },
      h('nav', { 'aria-label': 'Course' }, c.term && h('div', { class: 'term' }, c.term), c.tabs.map(link)), h('main', {}, body), side && h('aside', {}, side))
    const crumbs = [[c.code || c.name, to(c)], ...trail].map(([t, href], i, all) => [i > 0 && ico('mini-arrow-right'), h('span', {}, href && i < all.length - 1 ? h('a', { href }, t) : t)])
    show(trail.at(-1)?.[0] || c.name, 'courses', h('div', { class: 'crumbs' },
      h('button', { class: 'menu', 'aria-label': 'Show or hide the course menu', onclick: () => { menuShut = !menuShut; wrap.classList.toggle('shut', menuShut) } }, ico('hamburger')), crumbs), wrap)
  }
  const label = (c, id) => c.tabs.find(t => t.id === id)?.label || id[0].toUpperCase() + id.slice(1)

  function coming(list) {
    const next = list.filter(a => new Date(a.due) > new Date()).sort((a, b) => new Date(a.due) - new Date(b.due)).slice(0, 7)
    return h('section', {}, h('h2', {}, 'Coming Up'), next.length ? next.map(a => h('div', { class: 'due' }, ico('assignment'), h('div', {}, h('a', { href: '#/courses/' + a.course + '/assignments/' + a.id }, a.title), h('div', { class: 'soft' }, a.code ? a.code + ' · ' : '', a.points != null ? num(a.points) + ' points · ' : '', day(a.due, true))))) : h('div', { class: 'soft' }, 'Nothing for the next while'))
  }

  // ---- Screens ----
  function dashboard() {
    const pick = site.courses.filter(c => c.onDash)
    const cards = (pick.length ? pick : site.courses).slice().sort((a, b) => a.order - b.order).map(c => {
      const hero = h('div', { class: 'hero' + (c.image ? '' : ' bare') }, h('i', {}))
      if (c.image) hero.style.backgroundImage = `url("${local(c.image)}")`
      if (/^#[0-9a-f]{3,8}$/i.test(c.color)) hero.firstChild.style.background = c.color
      const name = h('b', {}, c.name)
      if (/^#[0-9a-f]{3,8}$/i.test(c.color)) name.style.color = c.color
      return h('div', { class: 'card' }, h('a', { href: to(c), 'aria-hidden': 'true', tabindex: '-1' }, hero), h('a', { class: 'body', href: to(c) }, name, h('div', {}, c.code), h('div', {}, c.term)),
        h('div', { class: 'acts' }, [['announcements', 'announcement'], ['assignments', 'assignment'], ['discussions', 'discussion'], ['files', 'document']].filter(([t]) => c.tabs.includes(t)).map(([t, i]) => h('a', { href: to(c, t), title: t[0].toUpperCase() + t.slice(1), 'aria-label': `${t}, ${c.name}` }, ico(i)))))
    })
    show('Dashboard', 'dash', h('div', { class: 'dash' }, h('main', {}, h('div', { class: 'dashhead' }, h('h1', {}, 'Dashboard')), h('div', { class: 'cards' }, cards.length ? cards : h('p', { class: 'empty' }, 'No courses in this copy yet.'))),
      h('aside', {}, coming(site.courses.flatMap(c => (c.due || []).map(d => ({ ...d, course: c.id, code: c.code })))), h('a', { class: 'btn', href: '#/grades' }, 'View Grades'))))
  }
  const courseTable = (title, on, head, cell) => show(title, on, h('main', {}, h('h1', {}, title), h('table', { class: 'list' }, h('tr', {}, head.map(t => h('th', {}, t))), site.courses.map(cell))))
  const allCourses = () => courseTable('All Courses', 'courses', ['Course', 'Term', 'Copied'], c => h('tr', {}, h('td', {}, h('a', { href: to(c) }, c.name), h('div', { class: 'soft' }, c.code)), h('td', {}, c.term), h('td', {}, day(c.copied, true), !c.finished && ' (not finished)')))
  async function allGrades() {
    const all = await Promise.all(site.courses.map(c => loadCourse(c.id)))
    courseTable('Courses I\'m Taking', 'grades', ['Course', 'Grade'], (c, i) => h('tr', {}, h('td', {}, h('a', { href: to(c, 'grades') }, c.name)), h('td', {}, total(all[i]) || 'no grade')))
  }
  const total = c => c?.score && (c.score.score != null || c.score.grade) ? [c.score.score != null && num(c.score.score) + '%', c.score.grade && `(${c.score.grade})`].filter(Boolean).join(' ') : ''
  async function report() {
    const all = await Promise.all(site.courses.map(c => loadCourse(c.id)))
    show('Copy info', 'me', h('main', {}, h('h1', {}, 'About this copy'), h('p', {}, `Saved ${day(site.copied, true)} from `, out(site.origin, site.origin.replace(/^https?:\/\//, '')), '. It is for your own use, so keep it private.'),
      all.map((c, i) => [h('h2', {}, site.courses[i].name), !c ? h('p', {}, 'The saved data for this course is missing.') : !c.issues.length ? h('p', {}, 'Everything was copied.') :
        [h('p', {}, `${c.issues.length} things were not copied:`), h('table', { class: 'list' }, h('tr', {}, h('th', {}, 'What'), h('th', {}, 'Why')), c.issues.map(x => h('tr', {}, h('td', {}, out(x.url, x.name), h('div', { class: 'soft' }, x.type)), h('td', {}, x.reason))))]])))
  }

  function pageBody(c, key, home) {
    const p = c.pages[key]
    if (!p) return h('p', { class: 'empty' }, 'This page is not in the copy.')
    return [home && c.tabs.some(t => t.id === 'pages') && h('div', { class: 'tools' }, h('a', { class: 'btn', href: to(c, 'pages') }, 'View All Pages')), h('h1', {}, p.title), p.why ? cannot(p.why, p.url) : rich(p.body, c)]
  }
  function modules(c) {
    if (!c.modules.length) return h('p', { class: 'empty' }, 'No modules')
    const boxes = c.modules.map(m => {
      const box = h('section', { class: 'box' })
      const head = h('button', { class: 'head', 'aria-expanded': 'true', onclick: () => head.setAttribute('aria-expanded', String(!box.classList.toggle('shut'))) }, h('span', { class: 'turn' }, ico('mini-arrow-down')), h('span', {}, m.name), m.locked && h('span', { class: 'right' }, ico('lock')))
      box.append(head)
      if (m.needs.length || (m.unlock && new Date(m.unlock) > new Date())) box.append(h('div', { class: 'needs soft' }, m.needs.length ? 'Prerequisites: ' + m.needs.join(', ') : 'Will unlock ' + day(m.unlock, true)))
      for (const i of m.items) {
        const pad = 'padding-left:' + (16 + i.indent * 20) + 'px'
        if (i.type === 'SubHeader') { box.append(h('div', { class: 'row sub', style: pad }, i.title)); continue }
        const href = itemHref(c, i)
        const icon = { Page: 'document', File: 'paperclip', Assignment: 'assignment', Discussion: 'discussion', Quiz: 'quiz', ExternalUrl: 'link', ExternalTool: 'lti' }[i.type]
        const extra = [i.due && day(i.due), i.points != null && num(i.points) + ' pts', i.type === 'ExternalTool' && 'Outside tool, needs the internet', i.why].filter(Boolean).join(' | ')
        box.append(h('div', { class: 'row', style: pad }, ico(i.why ? 'lock' : icon), h('div', {}, href ? h('a', { class: 'name', href }, i.title) : i.why ? h('b', { class: 'name' }, i.title) : h('a', { class: 'name online', href: webUrl(i.type === 'ExternalUrl' ? i.link : i.url) || '#/', target: '_blank', rel: 'noopener noreferrer' }, i.title), extra && h('div', { class: 'soft' }, extra)), i.done && h('span', { class: 'right ok', title: 'Completed' }, ico('check'))))
      }
      return box
    })
    const all = h('button', { onclick: () => { const shut = all.textContent === 'Collapse All'; boxes.forEach(b => { b.classList.toggle('shut', shut); b.firstChild.setAttribute('aria-expanded', String(!shut)) }); all.textContent = shut ? 'Expand All' : 'Collapse All' } }, 'Collapse All')
    return [h('div', { class: 'tools', style: 'justify-content:flex-end' }, all), boxes]
  }
  const scoreText = a => a.mine?.excused ? 'EX' : a.mine?.score != null ? num(a.mine.score) : '-'
  const status = a => a.mine?.missing ? h('span', { class: 'pill bad' }, 'missing') : a.mine?.late ? h('span', { class: 'pill late' }, 'late') : ''
  const listed = o => Object.entries(o).filter(([, x]) => x.listed)
  function assignments(c, byType) {
    const all = listed(c.assignments).sort((a, b) => (a[1].pos ?? 0) - (b[1].pos ?? 0)), now = new Date()
    const row = ([id, a]) => h('div', { class: 'row' }, ico(a.quiz ? 'quiz' : a.topic ? 'discussion' : 'assignment'), h('div', {}, h('a', { class: 'name', href: to(c, 'assignments', id) }, a.title), h('div', { class: 'soft' }, [a.due && 'Due ' + day(a.due, true), a.points != null && `${scoreText(a)}/${num(a.points)} pts`].filter(Boolean).join(' | '))), h('span', { class: 'right' }, status(a)))
    const time = (a, b) => new Date(a[1].due) - new Date(b[1].due)
    const sets = byType ? c.groups.map(g => [g.name + (c.weighted ? ` (${num(g.weight)}% of total)` : ''), all.filter(([, a]) => a.group === g.id)])
      : [['Upcoming Assignments', all.filter(([, a]) => a.due && new Date(a.due) >= now).sort(time)], ['Undated Assignments', all.filter(([, a]) => !a.due)], ['Past Assignments', all.filter(([, a]) => a.due && new Date(a.due) < now).sort((a, b) => time(b, a))]]
    return [h('div', { class: 'tools' }, [['Show by Date', ''], ['Show by Type', 'by-type']].map(([t, r]) => h('a', { class: 'btn' + (!!r === !!byType ? ' on' : ''), href: r ? to(c, 'assignments', r) : to(c, 'assignments') }, t))),
      all.length ? sets.filter(s => s[1].length).map(([t, l]) => h('section', { class: 'box' }, h('div', { class: 'head' }, t), l.map(row))) : h('p', { class: 'empty' }, 'No assignments')]
  }
  const files = (c, ids) => (ids || []).filter(i => c.files[i]).map(i => h('div', {}, h('a', { href: to(c, 'files', i) }, ico('paperclip'), ' ', c.files[i].name), c.files[i].why && h('span', { class: 'soft' }, ` (${c.files[i].why})`)))
  function rubric(a) {
    if (!a.rubric) return
    return [h('h2', {}, 'Rubric'), h('table', { class: 'rubric' }, h('tr', {}, h('th', {}, 'Criteria'), h('th', {}, 'Ratings'), h('th', {}, 'Points')), a.rubric.map(r => { const m = a.mine?.rubric?.[r.id]; return h('tr', {}, h('td', {}, h('b', {}, r.name), h('div', { class: 'soft' }, plain(r.long))), h('td', {}, r.ratings.map(t => h('div', {}, `${num(t.points)}: ${t.name}`, t.long && h('span', { class: 'soft' }, ' ' + plain(t.long)))), m?.text && h('p', {}, h('b', {}, 'Comment: '), m.text)), h('td', {}, `${m?.points != null ? num(m.points) : '-'} / ${num(r.points)}`)) }))]
  }
  const plain = html => html ? new DOMParser().parseFromString(html, 'text/html').body.textContent : ''
  function work(c, s) { return [s.text && h('div', { class: 'post' }, rich(s.text, c)), s.link && h('p', {}, out(s.link, s.link)), files(c, s.files)] }
  function assignment(c, id) {
    const a = c.assignments[id]
    if (!a) return missing(c, 'assignments')
    const m = a.mine
    const kinds = { online_text_entry: 'a text entry box', online_url: 'a website url', online_upload: 'a file upload', media_recording: 'a media recording', on_paper: 'on paper', external_tool: 'an external tool', online_quiz: 'a quiz', discussion_topic: 'a discussion post', none: 'nothing' }
    const fact = (k, v) => v ? h('span', {}, h('b', {}, k + ' '), v) : null
    frame(c, 'assignments', [[label(c, 'assignments'), to(c, 'assignments')], [a.title]], [h('h1', {}, a.title),
      h('div', { class: 'facts' }, fact('Due', a.due ? day(a.due, true) : 'No Due Date'), fact('Points', a.points != null && num(a.points)), fact('Submitting', a.types.map(t => kinds[t]).filter(Boolean).join(' or ')), fact('Available', [a.unlock && 'from ' + day(a.unlock, true), a.lock && 'until ' + day(a.lock, true)].filter(Boolean).join(' '))),
      a.why ? cannot(a.why, a.url) : a.text ? rich(a.text, c) : h('p', { class: 'soft' }, 'No additional details were added for this assignment.'),
      a.topic && c.discussions[a.topic] && h('p', {}, h('a', { class: 'btn', href: to(c, 'discussions', a.topic) }, 'Open the discussion')),
      (a.quiz || a.types.includes('external_tool')) && note(a.quiz ? 'quiz' : 'lti', false, h('div', {}, a.quiz ? 'Quiz questions are not copied.' : 'This opens in an outside tool, which needs the internet.'), out(a.url, 'Open on Canvas')), rubric(a)],
    m && [h('section', {}, h('h2', {}, 'Submission'), h('p', {}, m.at ? [h('b', {}, '✓ Submitted!'), h('br'), day(m.at, true)] : 'Not submitted', ' ', status(a)), h('p', {}, h('b', {}, 'Grade: '), scoreText(a), a.points != null && ` (${num(a.points)} pts possible)`), work(c, m)),
      m.earlier.length > 0 && h('section', {}, h('h2', {}, 'Earlier attempts'), m.earlier.map(e => h('div', {}, h('b', {}, 'Attempt ' + e.n), ' ', day(e.at, true), work(c, e)))),
      h('section', {}, h('h2', {}, 'Comments'), m.comments.length ? m.comments.map(x => h('p', {}, x.text, files(c, x.files), h('div', { class: 'soft' }, [x.who, day(x.at, true)].filter(Boolean).join(', ')))) : h('span', { class: 'soft' }, 'No Comments'))])
  }
  function grades(c) {
    const rows = listed(c.assignments).sort((a, b) => new Date(a[1].due || 8e15) - new Date(b[1].due || 8e15))
    return [h('h1', {}, 'Grades' + (site.user.name ? ' for ' + site.user.name : '')), total(c) && h('p', {}, h('b', {}, 'Total: '), total(c)),
      h('table', { class: 'list' }, h('tr', {}, ['Name', 'Due', 'Submitted', 'Status', 'Score'].map(t => h('th', {}, t))), rows.map(([id, a]) => h('tr', {}, h('td', {}, h('a', { href: to(c, 'assignments', id) }, a.title), h('div', { class: 'soft' }, c.groups.find(g => g.id === a.group)?.name)), h('td', {}, day(a.due, true)), h('td', {}, day(a.mine?.at, true)), h('td', {}, status(a)), h('td', { class: 'num' }, `${scoreText(a)}${a.points != null ? ' / ' + num(a.points) : ''}`)))),
      c.weighted && [h('h2', {}, 'Assignments are weighted by group'), h('table', { class: 'list', style: 'max-width:420px' }, c.groups.map(g => h('tr', {}, h('td', {}, g.name), h('td', { class: 'num' }, num(g.weight) + '%'))))]]
  }
  function topics(c, ann) {
    const all = listed(c.discussions).filter(([, d]) => !!d.ann === ann).sort((a, b) => new Date(b[1].at || 0) - new Date(a[1].at || 0))
    const row = ([id, d]) => h('div', { class: 'row' }, ico(ann ? 'announcement' : 'discussion'), h('div', {}, h('a', { class: 'name', href: to(c, ann ? 'announcements' : 'discussions', id) }, d.title), h('div', { class: 'soft' }, ann ? plain(d.text).slice(0, 150) : d.last ? 'Last post at ' + day(d.last, true) : '')), h('span', { class: 'right soft' }, ann ? ['Posted on:', h('br'), day(d.at, true)] : d.count ? d.count + ' replies' : ''))
    if (!all.length) return h('p', { class: 'empty' }, ann ? 'No announcements' : 'No discussions')
    if (ann) return h('section', { class: 'box' }, all.map(row))
    return [['Pinned Discussions', d => d.pinned], ['Discussions', d => !d.pinned && !d.closed], ['Closed for Comments', d => !d.pinned && d.closed]].map(([t, f]) => [t, all.filter(([, d]) => f(d))]).filter(s => s[1].length).map(([t, l]) => h('section', { class: 'box' }, h('div', { class: 'head' }, t), l.map(row)))
  }
  const reply = c => r => h('div', {}, h('article', { class: 'post' }, r.deleted ? h('i', { class: 'soft' }, 'Deleted reply') : [h('span', { class: 'who' }, r.who), ' ', h('span', { class: 'soft' }, day(r.at, true)), rich(r.text, c), files(c, r.files)]), r.replies.length > 0 && h('div', { class: 'replies' }, r.replies.map(reply(c))))
  function topic(c, id, section) {
    const d = c.discussions[id]
    if (!d) return missing(c, section)
    frame(c, section, [[label(c, section), to(c, section)], [d.title]], [h('article', { class: 'post' }, h('h1', {}, d.title), h('p', { class: 'soft' }, [d.who, day(d.at, true)].filter(Boolean).join(' · ')), d.why ? cannot(d.why, d.url) : rich(d.text, c), files(c, d.files), d.assignment && c.assignments[d.assignment] && h('p', {}, h('a', { href: to(c, 'assignments', d.assignment) }, 'Graded: see the assignment'))),
      d.repliesWhy ? cannot('Replies were not copied: ' + d.repliesWhy, d.url) : d.replies.length > 0 && [h('h2', {}, 'Replies'), d.replies.map(reply(c))]])
  }
  function fileList(c, folder) {
    const root = c.folders.find(f => !f.parent)
    const at = c.folders.find(f => f.id === folder) || root
    const all = listed(c.files)
    const tree = (f, n) => [h('a', { href: to(c, 'files', 'folder', f.id), class: f === at ? 'on' : null, style: `padding-left:${6 + n * 14}px` }, ico('folder'), ' ', f.name), c.folders.filter(x => x.parent === f.id).sort((a, b) => a.name.localeCompare(b.name)).map(x => tree(x, n + 1))]
    const here = at ? all.filter(([, f]) => f.folder === at.id || (at === root && !c.folders.some(x => x.id === f.folder))) : all
    return h('div', { class: 'split' }, root && h('div', { class: 'tree' }, tree(root, 0)), h('div', {}, h('table', { class: 'list' }, h('tr', {}, ['Name', 'Date Modified', 'Size'].map(t => h('th', {}, t))),
      at && c.folders.filter(f => f.parent === at.id).map(f => h('tr', {}, h('td', {}, ico('folder'), h('a', { href: to(c, 'files', 'folder', f.id) }, f.name)), h('td', {}, '--'), h('td', {}, '--'))),
      here.sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, f]) => h('tr', {}, h('td', {}, ico(f.why ? 'lock' : fileIcon(f)), h('a', { href: to(c, 'files', id) }, f.name), f.why && h('div', { class: 'soft' }, f.why)), h('td', {}, day(f.at)), h('td', {}, size(f.size)))))))
  }
  function office(id, f) {
    const box = h('div', { class: 'fileview' }, 'Opening...')
    window.CO_FILES.office({ id, up: '', path: f.path }).then(e => box.replaceChildren(e))
    return box
  }
  function file(c, id) {
    const f = c.files[id]
    if (!f) return missing(c, 'files')
    const src = f.path && local(f.path)
    const view = !src ? cannot('This file was not copied: ' + f.why, f.url) : /^image\//.test(f.type) ? h('img', { class: 'fileview', src, alt: f.name }) : /^video\//.test(f.type) ? h('video', { class: 'fileview', src, controls: true }) : /^audio\//.test(f.type) ? h('audio', { src, controls: true }) : /pdf/.test(f.type) ? h('iframe', { class: 'fileview', src, title: f.name }) : /\.(txt|html?)$/i.test(f.path) ? h('iframe', { class: 'fileview', src, sandbox: '', title: f.name }) : f.save && window.COLinks.officeOf(f.path) ? office(id, f) : note(fileIcon(f), false, 'This kind of file opens in its own program. Use the button above.')
    frame(c, 'files', [[label(c, 'files'), c.tabs.some(t => t.id === 'files') ? to(c, 'files') : null], [f.name]], [h('h1', {}, f.name), src && h('div', { class: 'tools' }, h('a', { class: 'btn main', href: src, onclick: e => { e.preventDefault(); window.CO_FILES.save({ id, up: '', path: f.path, save: f.save }) } }, 'Download'), h('a', { class: 'btn', href: src, target: '_blank' }, 'Open file'), h('span', { class: 'soft', style: 'align-self:center' }, size(f.size))), view])
  }
  function quiz(c, id) {
    const q = c.quizzes[id]
    if (!q) return missing(c, 'quizzes')
    frame(c, 'quizzes', [[label(c, 'quizzes'), to(c, 'quizzes')], [q.title]], [h('h1', {}, q.title), h('div', { class: 'facts' }, [['Due', q.due ? day(q.due, true) : 'No Due Date'], ['Points', num(q.points)], ['Questions', q.count], ['Time Limit', q.minutes ? q.minutes + ' Minutes' : 'None'], ['Allowed Attempts', q.attempts === -1 ? 'Unlimited' : q.attempts]].filter(x => x[1]).map(([k, v]) => h('span', {}, h('b', {}, k + ' '), String(v)))),
      q.why ? cannot(q.why, q.url) : rich(q.text, c), note('quiz', false, h('div', {}, 'Quiz questions are not copied.'), out(q.url, 'Open on Canvas')), c.assignments[q.assignment]?.mine && h('p', {}, h('a', { href: to(c, 'assignments', q.assignment) }, 'See my score'))])
  }
  function syllabus(c) {
    const rows = listed(c.assignments).sort((a, b) => new Date(a[1].due || 8e15) - new Date(b[1].due || 8e15))
    return [h('h1', {}, 'Course Syllabus'), rich(c.syllabus, c), h('h2', {}, 'Course Summary'), h('table', { class: 'list' }, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Details')), rows.map(([id, a]) => h('tr', {}, h('td', {}, day(a.due)), h('td', {}, ico('assignment'), h('a', { href: to(c, 'assignments', id) }, a.title), a.due && h('div', { class: 'soft' }, 'due by ' + new Date(a.due).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }))))))]
  }
  function feed(c) {
    return [h('h1', {}, 'Recent Activity in ' + c.name), c.feed.length ? h('section', { class: 'box' }, c.feed.map(x => { const f = find(x.url, c); return h('div', { class: 'row' }, ico(/announce/i.test(x.type) ? 'announcement' : /discuss/i.test(x.type) ? 'discussion' : 'assignment'), h('div', {}, f?.href ? h('a', { class: 'name', href: f.href }, x.title) : h('b', { class: 'name' }, x.title), h('div', { class: 'soft' }, day(x.at, true)))) })) : h('p', { class: 'empty' }, 'No Recent Messages')]
  }
  const missing = (c, section) => frame(c, section, [['Not in this copy']], [h('h1', {}, 'Not in this copy'), h('p', {}, 'This item was not saved. ', h('a', { href: '#/report' }, 'See what was not copied'))])

  function home(c) {
    const side = [h('section', {}, coming(Object.entries(c.assignments).filter(([, a]) => a.due && !a.mine?.at).map(([id, a]) => ({ ...a, id, course: c.id }))))]
    const news = c.homeAnnouncements ? listed(c.discussions).filter(([, d]) => d.ann).sort((a, b) => new Date(b[1].at) - new Date(a[1].at)).slice(0, c.homeAnnouncements) : []
    const top = news.length > 0 && [h('h2', {}, 'Recent Announcements'), h('section', { class: 'box' }, news.map(([id, d]) => h('div', { class: 'row' }, ico('announcement'), h('div', {}, h('a', { class: 'name', href: to(c, 'announcements', id) }, d.title), h('div', { class: 'soft' }, plain(d.text).slice(0, 150))), h('span', { class: 'right soft' }, day(d.at)))))]
    const body = c.home === 'wiki' ? pageBody(c, c.front, true) : c.home === 'syllabus' ? syllabus(c) : c.home === 'assignments' ? assignments(c) : c.home === 'feed' ? feed(c) : modules(c)
    frame(c, 'home', [], [top, body], side)
  }

  async function route() {
    let raw = location.hash.replace(/^#\/?/, '')
    if (raw.startsWith('go?')) {
      const url = decodeURIComponent(raw.slice(3)), l = parse(url, site.origin)
      const c = l && l.course && await loadCourse(l.course), f = c && find(url, c)
      if (f?.href) return location.replace(f.href)
      const tool = l && l.kind === 'tool'
      return show('Not in this copy', 'courses', h('main', {}, h('h1', {}, tool ? 'This is an outside tool' : 'Not in this copy'), h('p', {}, tool ? 'It needs the internet, so it cannot be copied.' : 'This part of Canvas was not saved.'), h('p', {}, out(url, 'Open on Canvas')), h('p', {}, h('a', { href: 'index.html' }, 'Back to the dashboard'))))
    }
    const [top, id, section, sub, sub2] = raw.split('/').map(x => { try { return decodeURIComponent(x) } catch { return x } })
    if (top === 'report') return report()
    if (top === 'grades') return allGrades()
    if (top !== 'courses') return dashboard()
    if (!id) return allCourses()
    const c = await loadCourse(normId(id))
    if (!c) return show('Not in this copy', 'courses', h('main', {}, h('h1', {}, 'This course is not in the copy'), h('a', { href: '#/' }, 'Back to the dashboard')))
    if (!section) return home(c)
    const list = (s, body) => frame(c, s, [[label(c, s)]], body)
    if (section === 'tab') {
      const t = c.tabs.find(t => t.id === sub)
      return t ? frame(c, t.id, [[t.label]], [h('h1', {}, t.label), note(t.external ? 'lti' : 'info', false, h('div', {}, t.external ? 'This is an outside tool. It needs the internet and cannot be copied.' : 'This section is not in the simple view.'), out(t.url, 'Open on Canvas'))]) : missing(c, 'home')
    }
    if (section === 'modules') return list(section, modules(c))
    if (section === 'grades') return list(section, grades(c))
    if (section === 'syllabus') return list(section, syllabus(c))
    if (section === 'assignments') return !sub || sub === 'by-type' ? list(section, assignments(c, !!sub)) : assignment(c, sub)
    if (section === 'announcements' || section === 'discussions') return sub ? topic(c, sub, section) : list(section, topics(c, section === 'announcements'))
    if (section === 'files') return !sub || sub === 'folder' ? list(section, fileList(c, sub2)) : file(c, sub)
    if (section === 'quizzes') return sub ? quiz(c, sub) : list(section, Object.keys(c.quizzes).length ? h('section', { class: 'box' }, h('div', { class: 'head' }, 'Assignment Quizzes'), Object.entries(c.quizzes).map(([id, q]) => h('div', { class: 'row' }, ico('quiz'), h('div', {}, h('a', { class: 'name', href: to(c, 'quizzes', id) }, q.title), h('div', { class: 'soft' }, [q.due && 'Due ' + day(q.due, true), q.points != null && num(q.points) + ' pts', q.count && q.count + ' Questions'].filter(Boolean).join(' | ')))))) : h('p', { class: 'empty' }, 'No quizzes'))
    if (section === 'pages') return sub ? frame(c, 'pages', [[label(c, 'pages'), to(c, 'pages')], [c.pages[sub]?.title || 'Page']], pageBody(c, sub)) : list(section, h('table', { class: 'list' }, h('tr', {}, h('th', {}, 'Page title'), h('th', {}, 'Last edit')), listed(c.pages).sort((a, b) => a[1].title.localeCompare(b[1].title)).map(([k, p]) => h('tr', {}, h('td', {}, ico(p.why ? 'lock' : 'document'), h('a', { href: to(c, 'pages', k) }, p.title), k === c.front && ' (Front Page)'), h('td', {}, day(p.at))))))
    missing(c, 'home')
  }

  function start() {
    for (const [k, v] of Object.entries(site.theme || {})) document.documentElement.style.setProperty('--' + k, v)
    document.body.append(nav, app)
    addEventListener('hashchange', route)
    route()
  }
})()
