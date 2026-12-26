// Reads everything one course shows you and turns it into plain data for the offline viewer.
import '../viewer/links.js'
import { isStop } from './canvas.js'
import { cleanName, freePath } from './names.js'

const { parse, normId, slug } = globalThis.COLinks
const HOME = { feed: 'feed', wiki: 'wiki', modules: 'modules', assignments: 'assignments', syllabus: 'syllabus' }
const LOCKED = 'Locked by your teacher'

const plain = html => html ? new DOMParser().parseFromString(html, 'text/html').body.textContent.trim().slice(0, 300) : ''
const blocked = x => !!x.locked_for_user && !x.lock_info?.can_view
const why = x => plain(x.lock_explanation) || LOCKED

export async function hash(text) {
  const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(text))
  return [...new Uint8Array(b)].slice(0, 8).map(x => x.toString(16).padStart(2, '0')).join('')
}

export async function collectCourse({ canvas, card, dir, old, state, options, groups, isStudent, note }) {
  const cid = normId(card.id)
  const base = '/courses/' + card.id
  const origin = canvas.origin
  const courseUrl = origin + base
  const issues = []
  const used = new Set(Object.values(state.files).map(f => f.path.toLowerCase()))
  const d = {
    id: cid, url: courseUrl, dir, copied: new Date().toISOString(),
    modules: [], pages: {}, assignments: {}, groups: [], discussions: {}, quizzes: {}, files: {}, folders: [], feed: [], assets: {}, media: {}, issues
  }
  const jobs = []
  const texts = []
  const asked = new Set()
  const problem = (type, name, reason, url) => issues.push({ type, name: name || 'Untitled', reason, url: url || courseUrl })
  const read = html => { if (html) texts.push(html); return html || '' }

  // Runs one part. If it fails, the part from your earlier copy is kept.
  let keptSome = false
  async function part(keep, label, fn) {
    note(label)
    try { await fn() } catch (e) {
      if (isStop(e)) throw e
      const kept = !!old && [keep(old)].flat(9).some(Boolean)
      keptSome ||= kept
      problem('Section', label, e.message + (kept ? '. The version from your earlier copy was kept' : ''))
    }
  }

  // Copies missing entries over from the earlier copy.
  const fill = (key, o, test) => Object.entries(o[key] || {}).map(([k, v]) => !d[key][k] && test(v) && (d[key][k] = v))

  function addFile(f, folder, listed, byLink) {
    const id = normId(f.id)
    // "Hidden" only means left out of the file list. If a page links to it, Canvas lets you open it from there.
    const open = byLink && f.url && !blocked(f)
    if (open && d.files[id]?.hidden) { const at = issues.findIndex(i => i.type === 'File' && i.url === d.files[id].url); if (at >= 0) issues.splice(at, 1); delete d.files[id] }
    if (d.files[id]) { if (listed) d.files[id].listed = true; return id }
    const name = f.display_name || f.filename || 'file'
    const rec = d.files[id] = { name, size: f.size, type: f['content-type'] || '', at: f.modified_at || f.updated_at, folder: f.folder_id ? normId(f.folder_id) : null, url: `${courseUrl}/files/${f.id}` }
    if (listed) rec.listed = true
    if (f.media_entry_id && f.media_entry_id !== 'maybe') { rec.media = f.media_entry_id; d.media[f.media_entry_id] = id }
    if (blocked(f) || (f.hidden_for_user && !open) || !f.url) { rec.why = blocked(f) ? why(f) : LOCKED; rec.hidden = (f.hidden_for_user && !blocked(f)) || undefined }
    else if (f.upload_status && f.upload_status !== 'success') rec.why = 'The file never finished uploading to Canvas'
    else if (options.maxBytes != null && f.size > options.maxBytes) rec.why = 'Bigger than the size limit you chose'
    if (rec.why) { problem('File', name, rec.why, rec.url); return id }
    const key = cid + '/' + id
    const path = state.files[key]?.path ?? freePath([...dir.split('/'), ...folder], name, id, used)
    // "preview" asks Canvas not to tick this file off as viewed by you.
    const u = new URL(f.url, origin)
    if (u.origin === origin) u.searchParams.set('preview', '1')
    jobs.push({ key, id, rec, name, path, url: u.href, size: f.size, type: rec.type, at: rec.at })
    return id
  }
  const attach = (list, folder) => (list || []).filter(Boolean).map(f => addFile(f, folder))

  function addQuiz(q) {
    const lock = blocked(q)
    d.quizzes[normId(q.id)] = {
      title: q.title, text: lock ? '' : read(q.description), due: q.due_at, points: q.points_possible, count: q.question_count, minutes: q.time_limit,
      attempts: q.allowed_attempts, once: q.one_time_results || undefined, assignment: q.assignment_id ? normId(q.assignment_id) : undefined, url: q.html_url || `${courseUrl}/quizzes/${q.id}`, why: lock ? why(q) : undefined
    }
  }

  function addPage(p, listed) {
    const key = slug(p.url)
    const lock = blocked(p)
    d.pages[key] = { title: p.title, at: p.updated_at, body: lock ? '' : read(p.body), url: p.html_url || `${courseUrl}/pages/${p.url}` }
    if (listed) d.pages[key].listed = true
    if (p.front_page) d.front = key
    if (lock) { d.pages[key].why = why(p); problem('Page', p.title, why(p), d.pages[key].url) }
    return key
  }
  function addAssignment(a, listed) {
    const id = normId(a.id)
    const lock = blocked(a)
    const o = d.assignments[id] = {
      title: a.name, text: lock ? '' : read(a.description), due: a.due_at, unlock: a.unlock_at, lock: a.lock_at, points: a.points_possible,
      grading: a.grading_type, types: a.submission_types || [], group: a.assignment_group_id ? normId(a.assignment_group_id) : null, pos: a.position,
      attempts: a.allowed_attempts, omit: a.omit_from_final_grade || undefined, url: a.html_url || `${courseUrl}/assignments/${a.id}`,
      quiz: a.quiz_id ? normId(a.quiz_id) : undefined, topic: a.discussion_topic?.id ? normId(a.discussion_topic.id) : undefined
    }
    if (listed) o.listed = true
    if (a.rubric) o.rubric = a.rubric.map(r => ({ id: r.id, name: r.description, long: r.long_description || '', points: r.points, ratings: (r.ratings || []).map(t => ({ name: t.description, long: t.long_description || '', points: t.points })) }))
    if (lock) { o.why = why(a); problem('Assignment', a.name, o.why, o.url) }
    return id
  }
  function addTopic(t, ann, listed) {
    const id = normId(t.id)
    const lock = blocked(t) && !t.message
    const o = d.discussions[id] = {
      title: t.title, ann: ann || !!t.is_announcement || undefined, text: read(t.message), who: t.author?.display_name || t.user_name || '',
      at: t.delayed_post_at || t.posted_at || t.created_at, last: t.last_reply_at, count: t.discussion_subentry_count || 0, pinned: t.pinned || undefined,
      closed: t.locked || undefined, assignment: t.assignment_id ? normId(t.assignment_id) : undefined, url: t.html_url || `${courseUrl}/discussion_topics/${t.id}`,
      files: attach(t.attachments, ['Attachments']), replies: []
    }
    if (listed) o.listed = true
    if (lock) { o.why = why(t); problem('Discussion', t.title, o.why, o.url) }
    const mine = (t.group_topic_children || []).find(c => groups.has(normId(c.group_id)))
    if (mine) o.from = `/groups/${mine.group_id}/discussion_topics/${mine.id}`
    else if (o.count) o.from = `${base}/discussion_topics/${t.id}`
    return id
  }
  async function readReplies(o) {
    if (!o.from || o.why) return
    const from = o.from
    try {
      const v = await canvas.get(from + '/view', { include_new_entries: 1 })
      const people = Object.fromEntries((v.participants || []).map(p => [normId(p.id), p.display_name || 'Anonymous']))
      const byId = new Map()
      const tidy = e => {
        const r = { id: normId(e.id), who: people[normId(e.user_id)] || (e.deleted ? '' : 'Anonymous'), at: e.created_at, text: e.deleted ? '' : read(e.message), files: e.deleted ? [] : attach(e.attachments || (e.attachment ? [e.attachment] : []), ['Attachments']), replies: [] }
        if (e.deleted) r.deleted = true
        byId.set(r.id, r)
        r.replies = (e.replies || []).map(tidy)
        return r
      }
      o.replies = (v.view || []).map(tidy)
      for (const e of v.new_entries || []) {
        const have = byId.get(normId(e.id))
        if (have) { const n = tidy({ ...e, replies: [] }); Object.assign(have, n, { replies: have.replies }); byId.set(have.id, have); continue }
        const parent = e.parent_id && byId.get(normId(e.parent_id))
        ;(parent ? parent.replies : o.replies).push(tidy(e))
      }
    } catch (e) {
      if (isStop(e)) throw e
      o.repliesWhy = e.message
      problem('Replies', o.title, e.message, o.url)
    } finally { delete o.from }
  }

  // ---- What this course shows you ----
  const course = await canvas.get(base, { 'include[]': ['syllabus_body', 'term', 'total_scores'] })
  const tabs = (await canvas.list(base + '/tabs')).filter(t => !t.hidden && !t.unused)
  const has = id => tabs.some(t => t.id === id)
  d.name = course.name
  d.code = course.course_code
  d.term = course.term?.name && course.term.name !== 'Default Term' ? course.term.name : ''
  d.home = HOME[course.default_view] || 'modules'
  d.weighted = !!course.apply_assignment_group_weights
  d.tabs = tabs.sort((a, b) => a.position - b.position).map(t => ({ id: t.id, label: t.label, url: new URL(t.full_url || t.html_url || base, origin).href, external: t.type === 'external' || undefined }))
  const mine = (course.enrollments || []).find(e => e.type === 'student') || {}
  if (!course.hide_final_grades && has('grades')) d.score = { score: mine.computed_current_score ?? null, grade: mine.computed_current_grade ?? null }
  if (has('syllabus') || d.home === 'syllabus') d.syllabus = read(course.syllabus_body)

  await Promise.all([
    d.home === 'wiki' && part(o => o.pages?.[o.front] && (d.pages[d.front = o.front] ??= o.pages[o.front]), 'Home page', async () => { d.front = addPage({ ...await canvas.get(base + '/front_page'), front_page: true }, has('pages')) }),
    d.home === 'feed' && part(o => d.feed = o.feed || [], 'Recent activity', async () => {
      d.feed = (await canvas.list(base + '/activity_stream')).filter(x => !/conversation/i.test(x.type)).slice(0, 100).map(x => ({ type: x.type, title: x.title, at: x.updated_at || x.created_at, url: x.html_url }))
    }),
    (async () => {
      const s = await canvas.get(base + '/settings').catch(e => { if (isStop(e)) throw e })
      if (s?.show_announcements_on_home_page) d.homeAnnouncements = s.home_page_announcement_limit || 3
    })(),
    (has('modules') || d.home === 'modules') && part(o => (d.modules = o.modules).length, 'Modules', async () => {
      const list = await canvas.list(base + '/modules', { 'include[]': ['items', 'content_details'] })
      const names = Object.fromEntries(list.map(m => [m.id, m.name]))
      d.modules = await Promise.all(list.map(async m => {
        // Canvas leaves the items out of big modules, so they are asked for separately.
        const complete = m.items && (m.items_count == null || m.items.length >= m.items_count)
        const items = complete ? m.items : await canvas.list(`${base}/modules/${m.id}/items`, { 'include[]': 'content_details' })
        return {
          id: normId(m.id), name: m.name, locked: m.state === 'locked' || undefined, unlock: m.unlock_at,
          needs: (m.prerequisite_module_ids || []).map(i => names[i]).filter(Boolean),
          items: items.map(i => ({
            id: normId(i.id), title: i.title, type: i.type, indent: i.indent || 0,
            ref: i.type === 'Page' ? slug(i.page_url || '') : i.content_id ? normId(i.content_id) : undefined,
            link: i.type === 'ExternalUrl' || i.type === 'ExternalTool' ? i.external_url : undefined,
            url: i.html_url, points: i.content_details?.points_possible, due: i.content_details?.due_at,
            done: i.completion_requirement?.completed, rule: i.completion_requirement?.type,
            why: i.content_details && blocked(i.content_details) ? why(i.content_details) : undefined
          }))
        }
      }))
    }),
    has('pages') && part(o => fill('pages', o, () => true), 'Pages', async () => {
      const list = await canvas.list(base + '/pages', { 'include[]': 'body' })
      await Promise.all(list.map(async p => {
        if (p.body == null && !blocked(p)) {
          try { p = { ...p, ...await canvas.get(`${base}/pages/${encodeURIComponent(p.url)}`) } } catch (e) {
            if (isStop(e)) throw e
            d.pages[slug(p.url)] = { title: p.title, body: '', listed: true, why: e.message, url: p.html_url }
            return problem('Page', p.title, e.message, p.html_url)
          }
        }
        addPage(p, true)
      }))
    }),
    (has('assignments') || has('grades') || has('syllabus') || d.home === 'assignments') && part(o => [(d.groups = o.groups).length, fill('assignments', o, () => true)], 'Assignments', async () => {
      const [gs, as] = await Promise.all([canvas.list(base + '/assignment_groups'), canvas.list(base + '/assignments')])
      d.groups = gs.sort((a, b) => a.position - b.position).map(g => ({ id: normId(g.id), name: g.name, weight: g.group_weight }))
      as.forEach(a => addAssignment(a, true))
    }),
    has('announcements') && part(o => fill('discussions', o, t => t.ann), 'Announcements', async () => {
      (await canvas.list(base + '/discussion_topics', { only_announcements: true })).forEach(t => addTopic(t, true, true))
    }),
    has('discussions') && part(o => fill('discussions', o, t => !t.ann), 'Discussions', async () => {
      (await canvas.list(base + '/discussion_topics')).forEach(t => addTopic(t, false, true))
    }),
    has('quizzes') && part(o => fill('quizzes', o, () => true), 'Quizzes', async () => {
      for (const q of await canvas.list(base + '/quizzes')) addQuiz(q)
    }),
    has('files') && part(o => [(d.folders = o.folders).length, fill('files', o, () => true)], 'Files', async () => {
      const [folders, files] = await Promise.all([canvas.list(base + '/folders'), canvas.list(base + '/files')])
      const by = new Map(folders.map(f => [String(f.id), f]))
      const trail = id => { const out = []; for (let f = by.get(String(id)), n = 0; f?.parent_folder_id && n < 30; f = by.get(String(f.parent_folder_id)), n++) out.unshift(f.name); return out }
      d.folders = folders.map(f => ({ id: normId(f.id), name: f.name, parent: f.parent_folder_id ? normId(f.parent_folder_id) : null }))
      files.forEach(f => addFile(f, ['Files', ...trail(f.folder_id)], true))
    })
  ].filter(Boolean))

  // Your own work only. Never anyone else's, even if you teach the course.
  if (isStudent && (has('grades') || has('assignments'))) {
    await part(o => Object.entries(o.assignments).map(([id, a]) => a.mine && d.assignments[id] && (d.assignments[id].mine ??= a.mine)), 'Your submissions', async () => {
      const list = await canvas.list(base + '/students/submissions', { 'student_ids[]': 'self', 'include[]': ['submission_comments', 'rubric_assessment', 'submission_history'], per_page: 50 })
      for (const s of list) {
        const a = d.assignments[normId(s.assignment_id)]
        if (!a) continue
        const folder = ['My submissions', a.title]
        const one = x => ({ n: x.attempt, at: x.submitted_at, type: x.submission_type, late: x.late || undefined, grade: x.grade, score: x.score, text: x.submission_type === 'online_text_entry' ? read(x.body) : '', link: x.submission_type === 'online_url' ? x.url : undefined, files: attach(x.attachments, folder) })
        a.mine = {
          ...one(s), state: s.workflow_state, missing: s.missing || undefined, excused: s.excused || undefined,
          comments: (s.submission_comments || []).map(c => ({ who: c.author_name || c.author?.display_name || '', at: c.created_at, text: c.comment, files: attach(c.attachments, folder) })),
          rubric: s.rubric_assessment ? Object.fromEntries(Object.entries(s.rubric_assessment).map(([k, v]) => [k, { points: v.points, text: v.comments || '' }])) : undefined,
          earlier: (s.submission_history || []).filter(h => h.submitted_at && h.attempt !== s.attempt).map(one)
        }
      }
    })
  }

  note('Replies')
  let topics = Object.values(d.discussions)
  await Promise.all(topics.map(readReplies))

  // ---- Things that are only reachable from modules or from links inside pages ----
  const fetchers = {
    page: async (id, url) => {
      if (d.pages[id]) return
      addPage(await canvas.get(`${base}/pages/${encodeURIComponent(id)}`))
    },
    assignment: async id => {
      if (d.assignments[id]) return
      // Asked for as a list, because opening one alone can tick it off as viewed.
      const [a] = await canvas.list(base + '/assignments', { 'assignment_ids[]': id })
      if (!a) throw new Error('Canvas does not let your account open this')
      addAssignment(a)
    },
    discussion: async id => {
      if (d.discussions[id]) return
      addTopic(await canvas.get(`${base}/discussion_topics/${id}`))
      await readReplies(d.discussions[id])
    },
    file: async (id, url, verifier, from, name) => {
      if (d.files[id] && !d.files[id].hidden) return
      const q = verifier ? { verifier } : {}
      let f
      // Teachers often link to a file kept in another course. Ask there too, then try the link's own Download button.
      try { f = await canvas.get('/files/' + id, q) } catch (e) {
        if (isStop(e) || !from || !/denied|missing/.test(e.kind)) throw e
        try { f = await canvas.get(`/courses/${from}/files/${id}`, q) } catch (e2) {
          if (isStop(e2) || e2.kind !== 'denied' || !/\.[a-z0-9]{2,5}$/i.test(name || '')) throw e2
          f = { id, display_name: name, url: `${origin}/courses/${from}/files/${id}/download?download_frd=1`, 'content-type': /\.pdf$/i.test(name) ? 'application/pdf' : 'application/octet-stream' }
        }
      }
      if (verifier && f.url && !/[?&]verifier=/.test(f.url)) f.url += (f.url.includes('?') ? '&' : '?') + 'verifier=' + encodeURIComponent(verifier)
      addFile(f, ['Linked files'], false, true)
    },
    quiz: async id => {
      if (!d.quizzes[id]) addQuiz(await canvas.get(`${base}/quizzes/${id}`))
    }
  }
  const NAMES = { quiz: 'Quiz', page: 'Page', assignment: 'Assignment', discussion: 'Discussion', file: 'File' }
  async function want(kind, id, name, url, verifier, from) {
    const key = kind + ' ' + id
    if (!id || asked.has(key)) return
    asked.add(key)
    try { await fetchers[kind](id, url, verifier, from, name) } catch (e) {
      if (isStop(e)) throw e
      if (kind === 'file' && !d.files[id]) d.files[id] = { name: name || 'File', why: e.message, url }
      problem(NAMES[kind], name || url, e.message, url)
    }
  }
  const linked = new Set()
  function scan(html) {
    const found = []
    const doc = new DOMParser().parseFromString(html, 'text/html')
    for (const el of doc.querySelectorAll('a[href],img[src],iframe[src],video[src],audio[src],source[src],embed[src],object[data]')) {
      const href = el.getAttribute('href') ?? el.getAttribute('src') ?? el.getAttribute('data')
      const l = parse(href, origin, cid)
      if (!l) continue
      const name = (el.getAttribute('title') || el.getAttribute('alt') || el.textContent || '').trim().slice(0, 120)
      if (l.kind === 'file' && el.localName === 'a' && l.course === cid) linked.add(l.id)
      if (l.kind === 'file') found.push(['file', l.id, name, l.url, l.verifier, l.course])
      else if (l.course === cid && fetchers[l.kind]) found.push([l.kind, l.id, name, l.url])
      else if (l.kind === 'other' && el.localName === 'img' && !d.assets[l.url]) {
        d.assets[l.url] = ''
        jobs.push({ asset: true, key: l.url, url: l.url, name: name || 'Picture', dir: dir + '/images' })
      }
    }
    return found
  }
  note('Linked items')
  // Quizzes exist even when the course hides its Quizzes menu.
  await Promise.all(Object.values(d.assignments).filter(a => a.quiz).map(a => want('quiz', a.quiz, a.title, `${courseUrl}/quizzes/${a.quiz}`)))
  await Promise.all(d.modules.flatMap(m => m.items).filter(i => !i.why).map(i => {
    const kind = { File: 'file', Page: 'page', Assignment: 'assignment', Discussion: 'discussion', Quiz: 'quiz' }[i.type]
    return kind && want(kind, i.ref, i.title, i.url)
  }))
  while (texts.length) await Promise.all(texts.splice(0).flatMap(scan).map(x => want(...x)))

  if (keptSome) { fill('files', old, () => true); fill('assets', old, () => true) }
  for (const t of Object.values(d.discussions)) delete t.from
  for (const i of d.modules.flatMap(m => m.items)) if (i.why) problem(i.type, i.title, i.why, i.url)
  // The same locked thing can turn up in several places. List it once.
  d.linked = [...linked]
  const seen = new Set()
  d.issues = issues.filter(i => { const k = i.name + '|' + i.reason; return !seen.has(k) && seen.add(k) })
  return { data: d, jobs }
}

export const courseDir = c => 'courses/' + cleanName(`${c.course_code || c.name || 'Course'}`, 40) + ' ' + normId(c.id)
