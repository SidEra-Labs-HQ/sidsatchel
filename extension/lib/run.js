// Runs a whole copy: reads the courses, saves the files, writes the offline site.
import { Canvas, Pool, CanvasError, isStop } from './canvas.js'
import { collectCourse, courseDir, hash } from './collect.js'
import { planCourse, noteItems } from './crawl.js'
import { asScript } from './store.js'
import '../viewer/links.js'

const { normId, kindOf, officeOf } = globalThis.COLinks
const SAVE_MAX = 25 * 1048576
const VIEWER = ['simple.html', 'viewer/offline.js', 'viewer/viewer.css', 'viewer/viewer.js', 'viewer/links.js', 'viewer/files.js', 'viewer/office.js', 'viewer/search.js', 'viewer/icons.js', 'viewer/THIRD-PARTY.txt', 'viewer/fonts/lato-400.woff2', 'viewer/fonts/lato-700.woff2', 'viewer/fonts/LATO-LICENSE.txt']
const PALETTE = ['#0B7A9B', '#B3446C', '#4A7C2C', '#8A4FBE', '#C2571A', '#2F6FBF', '#A8323E', '#1F7F6B', '#7A5C1E', '#5B5FC7']
const EXT = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

const wrap = (fn, ...args) => `CANVAS_OFFLINE.${fn}(${args.map(a => JSON.stringify(a)).join(',')})\n`
const unwrap = text => { try { return JSON.parse('[' + text.slice(text.indexOf('(') + 1, text.lastIndexOf(')')) + ']') } catch { return null } }

export async function listCourses(canvas) {
  const params = { 'include[]': ['term', 'favorites', 'course_image', 'concluded'] }
  const [user, now, past, cards, colors] = await Promise.all([
    canvas.get('/users/self'),
    canvas.list('/courses', params),
    canvas.list('/courses', { ...params, enrollment_state: 'completed' }).catch(e => { if (isStop(e)) throw e; return [] }),
    canvas.get('/dashboard/dashboard_cards').catch(e => { if (isStop(e)) throw e; return [] }),
    canvas.get('/users/self/colors').catch(e => { if (isStop(e)) throw e; return {} })
  ])
  const dash = new Map((Array.isArray(cards) ? cards : []).map((c, i) => [normId(c.id), { i, image: c.image }]))
  const courses = new Map()
  for (const c of [...now, ...past]) {
    const id = normId(c.id)
    if (courses.has(id)) continue
    courses.set(id, {
      ...c, id, closed: !!c.access_restricted_by_date || !c.name, onDash: dash.has(id), order: dash.get(id)?.i ?? 999,
      image: dash.get(id)?.image || c.image_download_url || '',
      color: colors.custom_colors?.['course_' + id] || c.course_color || PALETTE[Number(BigInt(id) % BigInt(PALETTE.length))],
      isStudent: (c.enrollments || []).some(e => e.type === 'student' || e.type === 'StudentEnrollment')
    })
  }
  return { user: { id: normId(user.id), name: user.short_name || user.name || '' }, courses: [...courses.values()].sort((a, b) => a.order - b.order) }
}

export async function runCopy({ canvas, user, courses, store, options = {}, onProgress = () => {}, loadViewer, crawler }) {
  const p = { phase: 'reading', files: 0, filesTotal: 0, skipped: 0, bytes: 0, bytesTotal: 0, pages: 0, pagesTotal: 0, now: '', courses: courses.map(c => ({ id: c.id, name: c.name, text: 'Waiting' })), stopped: null }
  const tell = () => onProgress(p)

  // Add to an earlier copy in this folder, but never mix two schools or two people.
  const oldText = await store.text('data/index.js')
  const earlier = oldText && unwrap(oldText)?.[0]
  if (oldText && !earlier) throw new CanvasError('mixed', 'The copy in this folder is damaged. Pick an empty folder')
  if (earlier && (earlier.origin !== canvas.origin || earlier.user.id !== user.id)) throw new CanvasError('mixed', 'This folder already holds a copy from another school or account. Pick another folder')
  let state = null
  try { state = JSON.parse(await store.text('data/state.json')) } catch {}
  if (!state?.files) state = { files: {}, assets: {} }
  state.saves ??= {}
  state.why ??= {}
  crawler = crawler?.({ canvas, store, state, options })
  if (crawler) crawler.onStart = item => { p.now = item.title; tell() }

  await Promise.all(VIEWER.map(async f => store.write(f, await loadViewer(f))))
  const index = { origin: canvas.origin, user, copied: new Date().toISOString(), theme: earlier?.theme || {}, courses: earlier?.courses || [] }
  try {
    const b = await canvas.get('/brand_variables')
    const pick = { nav: 'ic-brand-global-nav-bgd', navText: 'ic-brand-global-nav-menu-item__text-color', navIcon: 'ic-brand-global-nav-ic-icon-svg-fill', primary: 'ic-brand-primary', link: 'ic-link-color', activeBg: 'ic-global-nav-link-active', navActiveText: 'ic-brand-global-nav-menu-item__text-color--active', navActiveIcon: 'ic-brand-global-nav-ic-icon-svg-fill--active' }
    index.theme = Object.fromEntries(Object.entries(pick).map(([k, v]) => [k, b[v]]).filter(([, v]) => /^#[0-9a-f]{3,8}$/i.test(v || '')))
  } catch (e) { if (isStop(e)) throw e }

  const saveIndex = async () => {
    await store.write('data/index.js', wrap('index', index))
    if (!crawler) return
    await store.write('data/map.js', 'window.CANVAS_MAP=' + JSON.stringify(crawler.map(index)) + '\n')
    const first = state.pages['/'] ? state.pages['/'].file : 'simple.html'
    await store.write('index.html', `<!doctype html><html lang="en"><meta charset="utf-8"><title>Canvas (offline copy)</title><meta http-equiv="refresh" content="0;url=${first}"><p><a href="${first}">Open my Canvas</a></p></html>\n`)
  }
  // What Ctrl+K looks through in the finished copy.
  async function saveSearch() {
    const list = [], text = html => (new DOMParser().parseFromString(html || '', 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 5000)
    for (const c of index.courses) {
      const d = unwrap(await store.text(c.dir + '/course.js') || '')?.[1]
      if (!d) continue
      const add = (k, t, u, x) => { if (t && u) list.push({ k, t, u, c: c.name, x: text(x) || undefined }) }
      add('Course', c.name, d.url)
      for (const x of Object.values(d.pages)) add('Page', x.title, x.url, x.body)
      for (const x of Object.values(d.assignments)) add('Assignment', x.title, x.url, x.text)
      for (const x of Object.values(d.discussions)) add(x.ann ? 'Announcement' : 'Discussion', x.title, x.url, x.text)
      for (const x of Object.values(d.quizzes)) add('Quiz', x.title, x.url, x.text)
      for (const [id, x] of Object.entries(d.files)) if (x.path) add('File', x.name, `${d.url}/files/${id}`)
    }
    await store.write('data/search.js', 'window.CANVAS_SEARCH=' + JSON.stringify(list) + '\n')
  }
  let saving = Promise.resolve(), last = Date.now()
  const saveState = force => {
    if (!force && Date.now() - last < 3000) return
    last = Date.now()
    return saving = saving.then(() => store.write('data/state.json', JSON.stringify(state)))
  }

  async function saveFile(job) {
    const have = state.files[job.key]
    if (!options.again && have && have.at === job.at && have.size === job.size && await store.size(job.path) === have.size) {
      p.skipped++
      p.bytes += job.size || 0
    } else {
      const size = await canvas.download(job.url, { size: job.size, type: job.type, save: (body, check) => store.save(job.path, body, check), onBytes: n => { p.bytes += n; tell() } })
      state.files[job.key] = { path: job.path, size: job.size ?? size, at: job.at }
    }
    job.rec.path = job.path
    await saveTwin(job)
  }
  // Offline pages can't read or save a file that sits next to them, so files we can show also get a copy that the pop-up can use.
  async function saveTwin(job) {
    const size = await store.size(job.path), path = `data/save/${job.id}.js`, mark = `${job.at} ${size}`
    if (!(kindOf(job.path) || officeOf(job.path)) || size > SAVE_MAX || size < 1) return
    if (state.saves[job.id] !== mark || await store.size(path) < 1) {
      await store.save(path, asScript(job.id, await store.file(job.path)))
      state.saves[job.id] = mark
    }
    job.rec.save = true
  }
  async function saveAsset(job, data) {
    const have = state.assets[job.key]
    if (!options.again && have && await store.size(have) > 0) { data.assets[job.key] = have; return }
    const name = await hash(job.url)
    let path
    await canvas.download(job.url, { type: 'image/*', save: (body, check, got) => store.save(path = `${job.dir}/${name}.${EXT[got.split(';')[0].trim()] || 'img'}`, body, check) })
    data.assets[job.key] = state.assets[job.key] = path
  }

  // Opens a list of pages and saves each one. Pages that fail are listed, and the backup view covers them.
  async function savePages(list, issues, tick = () => {}) {
    p.pagesTotal += list.length
    let stop
    const one = async item => {
      if (stop) return
      try {
        const more = await crawler.visit(item)
        p.pages++
        tick()
        await saveState()
        p.pagesTotal += more.length
        await Promise.all(more.map(one))
      } catch (e) {
        if (isStop(e)) { stop ??= e; return }
        p.pages++
        issues.push({ type: 'Exact page', name: item.title, reason: e.message + '. The simple view is used instead', url: item.url })
      }
    }
    await Promise.all(list.map(one))
    if (stop) throw stop
  }

  async function copyCourse(c, view) {
    const known = index.courses.find(x => x.id === c.id)
    const dir = known?.dir || courseDir(c)
    const old = known && unwrap(await store.text(dir + '/course.js') || '')?.[1]
    const { data, jobs } = await collectCourse({ canvas, card: c, dir, old, state, options, groups: options.groups, isStudent: c.isStudent, note: t => { view.text = 'Reading ' + t.toLowerCase(); tell() } })
    if (c.image) {
      const u = new URL(c.image, canvas.origin)
      if (u.origin === canvas.origin) { data.assets[u.href] = ''; jobs.push({ asset: true, card: true, key: u.href, url: u.href, name: 'Course picture', dir: dir + '/images' }) }
    }
    const entry = { id: c.id, dir, name: c.name, code: c.course_code, term: data.term, color: c.color, image: known?.image || '', onDash: c.onDash, order: c.order, copied: data.copied, finished: false, tabs: data.tabs.map(t => t.id), due: Object.entries(data.assignments).filter(([, a]) => a.due && !a.mine?.at).map(([id, a]) => ({ id, title: a.title, due: a.due, points: a.points })) }
    const put = () => { const i = index.courses.findIndex(x => x.id === c.id); if (i < 0) index.courses.push(entry); else index.courses[i] = entry }
    const { plan, held } = crawler ? await planCourse(data, user.id, options) : { plan: [], held: 0 }
    // Written once now and again at the end, so a stopped copy can still be opened.
    for (const j of jobs) if (!j.asset) j.rec.why = 'Not downloaded yet. Run the copy again to finish'
    await store.write(dir + '/course.js', wrap('course', c.id, data))
    put()
    await saveIndex()
    p.filesTotal += jobs.length
    p.bytesTotal += jobs.reduce((n, j) => n + (Number(j.size) || 0), 0)
    let done = 0, seen = 0
    let stop
    if (crawler) noteItems(data, state)
    p.held = (p.held || 0) + held
    const step = () => { view.text = `Page ${seen} of ${plan.length}, file ${done} of ${jobs.length}`; tell() }
    const pages = crawler ? savePages(plan, data.issues, () => { seen++; step() }).catch(e => { if (!isStop(e)) throw e; stop ??= e }) : null
    // Small files first, so most of the course is usable early.
    jobs.sort((a, b) => (a.size || 0) - (b.size || 0))
    const lane = new Pool(canvas.files.limit * 2)
    await Promise.all(jobs.map(j => lane.run(async () => {
      if (stop) return
      try {
        if (!j.asset) delete j.rec.why
        await (j.asset ? saveAsset : saveFile)(j, data)
        await saveState()
      } catch (e) {
        if (!j.asset) j.rec.why = isStop(e) ? 'Not downloaded yet. Run the copy again to finish' : e.message
        if (isStop(e)) { stop = e; return }
        if (!j.card) data.issues.push({ type: j.asset ? 'Picture' : 'File', name: j.name, reason: e.message, url: j.asset ? j.url : j.rec.url })
      }
      p.files++; done++
      step()
    })))
    await pages
    for (const j of jobs) if (stop && !j.asset && !j.rec.path && !j.rec.why) j.rec.why = 'Not downloaded yet. Run the copy again to finish'
    const pic = jobs.find(j => j.card)
    if (pic) entry.image = data.assets[pic.key] || entry.image
    entry.finished = !stop
    for (const [id, f] of Object.entries(data.files)) if (f.why) state.why[id] = f.why; else delete state.why[id]
    entry.issues = data.issues.length
    await store.write(dir + '/course.js', wrap('course', c.id, data))
    if (stop) throw stop
    view.text = 'Done'
    view.done = true
    view.issues = data.issues
    tell()
  }

  let fatal = null
  if (!options.groups) {
    options.groups = new Set()
    try { for (const g of await canvas.list('/users/self/groups')) options.groups.add(normId(g.id)) } catch (e) { if (isStop(e)) throw e }
  }
  const general = []
  let front = Promise.resolve()
  if (crawler) {
    try {
      await crawler.open()
      // The dashboard comes first, as in the real thing.
      front = savePages([['/', 'Dashboard'], ['/courses', 'All Courses'], ['/grades', 'Grades'], ['/calendar', 'Calendar']].map(([key, title]) => ({ key, title, url: canvas.origin + key })), general).catch(e => { if (isStop(e)) fatal ??= e; else general.push({ type: 'Exact page', name: 'Dashboard', reason: e.message, url: canvas.origin }) })
    } catch (e) { await crawler.close(); throw e }
  }
  const lane = new Pool(3)
  await Promise.all(courses.map((c, i) => lane.run(async () => {
    if (fatal) return
    try { await copyCourse(c, p.courses[i]) } catch (e) {
      if (isStop(e)) { fatal ??= e; p.courses[i].text = 'Stopped' } else {
        p.courses[i].text = e.message
        p.courses[i].issues = [{ type: 'Course', name: c.name, reason: e.message, url: `${canvas.origin}/courses/${c.id}` }]
      }
      tell()
    }
  })))
  await front
  await crawler?.close()
  p.general = general
  if (fatal?.kind !== 'full') { await saveState(true); await saving; await saveIndex(); await saveSearch() }
  p.phase = 'done'
  p.stopped = fatal
  tell()
  return p
}
