// A pretend Canvas with made-up people and courses. It behaves like the real one where it matters:
// paging, rate limits, locked things, broken files, a separate file server, pages drawn by scripts.
import { createServer } from 'node:http'
import { deflateSync } from 'node:zlib'
import { crc32 } from '../extension/lib/store.js'
import { docx, xlsx, pptx } from './office.mjs'

export function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) raw[y * (w * 3 + 1) + 1 + x * 3 + k] = rgb[k] * (0.7 + 0.3 * x / w)
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc32(b), 8 + d.length); return o }
  const i = Buffer.alloc(13); i.writeUInt32BE(w, 0); i.writeUInt32BE(h, 4); i[8] = 8; i[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', i), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
export function pdf(text) {
  const s = `BT /F1 24 Tf 60 700 Td (${text}) Tj ET`
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', `<</Length ${s.length}>>stream\n${s}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>']
  let out = '%PDF-1.4\n'; const at = []
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj${o}endobj\n` })
  const x = out.length
  return Buffer.from(out + `xref\n0 6\n0000000000 65535 f \n${at.map(a => String(a).padStart(10, '0') + ' 00000 n \n').join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`)
}
const day = n => new Date(Date.now() + n * 864e5).toISOString()
const BIG = '10000000000000123' // too long for a normal JavaScript number

export async function startFake({ limitEvery = 0 } = {}) {
  const log = { writes: [], gets: [], limited: 0, opened: [], tools: 0 }
  const ctl = { signedIn: true, failSection: null, extraPage: false, lessonText: 'Plants make food from light.', slowFiles: 0 }
  let O, F, n = 0
  const files = {}
  const file = (id, name, type, body, folder, more = {}) => { files[id] = { id: String(id), display_name: name, filename: name, 'content-type': type, body, size: body.length, folder_id: String(folder), created_at: day(-30), updated_at: day(-20), modified_at: '2026-01-05T00:00:00Z', locked_for_user: false, ...more } }
  file(501, 'Week 1 slides.pdf', 'application/pdf', pdf('Week 1 slides'), 32)
  file(502, 'leaf.png', 'image/png', png(320, 180, [60, 150, 70]), 33)
  file(503, 'Notes & "extras" #1 100%.txt', 'text/plain', Buffer.from('Some notes'), 31)
  file(504, 'notes & "extras" #1 100%.TXT', 'text/plain', Buffer.from('Other notes'), 31)
  file(505, 'Broken.pdf', 'application/pdf', pdf('never arrives whole'), 31)
  file(506, 'Answers.pdf', 'application/pdf', pdf('secret'), 31, { locked_for_user: true, lock_explanation: 'This file is locked until later', url: '' })
  file(507, 'Lab data.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', Buffer.alloc(300000, 7), 32)
  file(508, 'Gone.pdf', 'application/pdf', pdf('gone'), 31)
  file(509, 'welcome.webm', 'video/webm', Buffer.from('not a real video'), 31, { media_entry_id: 'm-abc123' })
  file(601, 'my essay.pdf', 'application/pdf', pdf('My essay'), 99, { hiddenFromList: true })
  file(602, 'reply photo.png', 'image/png', png(40, 40, [200, 60, 60]), 99, { hiddenFromList: true })
  file(603, 'Linked only.pdf', 'application/pdf', pdf('Linked only'), 98, { hiddenFromList: true })
  file(606, 'Hidden but linked.pdf', 'application/pdf', pdf('Hidden but linked'), 31, { hidden: true, hidden_for_user: true })
  file(607, 'Fern report.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx(), 31)
  file(608, 'Sign-ups.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xlsx(), 31)
  file(609, 'Slides.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', pptx(), 31)
  file(604, 'Events.pdf', 'application/pdf', pdf('Events'), 97, { hiddenFromList: true })
  file(605, 'Button only.pdf', 'application/pdf', Buffer.from(Array.from({ length: 5000 }, (_, i) => i % 256)), 97, { hiddenFromList: true })
  const fjson = f => { const { body, hiddenFromList, ...r } = f; return { ...r, url: f.url ?? `${O}/files/${f.id}/download?download_frd=1&verifier=v${f.id}` } }
  const card = png(600, 300, [40, 90, 160])

  const C = `/courses/1001`
  const courses = [
    { id: '1001', name: 'Biology 101: Plants & People', course_code: 'BIO-101', default_view: 'wiki', term: { name: 'Fall 2026' }, enrollments: [{ type: 'student', computed_current_score: 91.456, computed_current_grade: 'A-' }], image_download_url: null },
    { id: '1002', name: 'World History', course_code: 'HIST/20', default_view: 'modules', term: { name: 'Fall 2026' }, enrollments: [{ type: 'student' }] },
    { id: BIG, name: 'Quiet Course', course_code: 'EMPTY', default_view: 'feed', term: { name: 'Default Term' }, enrollments: [{ type: 'student' }] },
    { id: '1004', access_restricted_by_date: true }
  ]
  const lesson = () => `<h2 id="top">Leaves</h2><p>${ctl.lessonText}</p><p><img src="${O}/courses/1001/files/502/preview" alt="A leaf" width="320" data-api-endpoint="x"></p>
    <p><a id="to-assign" href="${O}/courses/1001/assignments/301">Do the essay</a> <a id="to-file" href="${O}/courses/1001/files/501?wrap=1">Slides</a> <a id="to-linked" href="/courses/1001/files/603/download?wrap=1">Linked file</a> <a id="to-once" href="/courses/1001/quizzes/702">Quiz two</a> <a id="to-page" href="/courses/1001/pages/hidden-extra">Extra page</a> <a id="to-out" href="https://example.org/plants">Outside</a> <a id="to-locked" href="/courses/1001/files/506">Answers</a> <a id="pop" class="instructure_file_link preview_in_overlay" title="Week 1 slides.pdf" href="${O}/courses/1001/files/501?wrap=1">Slides</a><a id="pop-down" class="file_download_btn" role="button" download href="${O}/courses/1001/files/501/download?download_frd=1">down</a> <a id="doc" class="instructure_file_link" href="${O}/courses/1001/files/607?wrap=1">Report</a> <a id="xls" class="instructure_file_link" href="${O}/courses/1001/files/608?wrap=1">Sign-ups</a> <a id="ppt" class="instructure_file_link" href="${O}/courses/1001/files/609?wrap=1">Deck</a> <a id="hid" class="preview_in_overlay" href="${O}/courses/1001/files/606?wrap=1">Hidden</a> <a id="far" class="preview_in_overlay" title="Events.pdf" href="${O}/courses/2002/files/604?wrap=1">Events</a> <a id="far2" class="preview_in_overlay" title="Button only.pdf" href="${O}/courses/2002/files/605?wrap=1">Button only</a> <a id="no" class="preview_in_overlay" title="Never.pdf" href="${O}/courses/2002/files/699?wrap=1">Never</a> <a id="to-hist" href="/courses/1002">History course</a></p>
    <p><img class="equation_image" src="/equation_images/x%255E2" alt="LaTeX: x^2"></p>
    <iframe title="Welcome video" src="${O}/media_objects_iframe/m-abc123?type=video" width="400" height="225"></iframe>
    <iframe title="Plant film" src="${F}/embed/film" width="400" height="225"></iframe>`
  const pages = () => ({
    welcome: { url: 'welcome', title: 'Welcome', body: `<p>Hello class. Start with <a id="to-lesson" href="${O}/courses/1001/pages/leaves">Leaves</a> or see the <a id="to-mods" href="${O}/courses/1001/modules">modules</a>.</p>`, front_page: true },
    leaves: { url: 'leaves', title: 'Leaves', body: lesson() },
    'final-key': { url: 'final-key', title: 'Final key', locked_for_user: true, lock_explanation: 'This page is locked until <b>June</b>' },
    'must-read': { url: 'must-read', title: 'Must read', body: '<p>Read me first</p>' },
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => ['topic-' + (i + 1), { url: 'topic-' + (i + 1), title: 'Topic ' + (i + 1), body: '<p>Topic text ' + (i + 1) + '</p>' }])),
    ...(ctl.extraPage ? { newest: { url: 'newest', title: 'Newest', body: '<p>Just added</p>' } } : {})
  })
  const hidden = { 'hidden-extra': { url: 'hidden-extra', title: 'Hidden extra', body: '<p>Only linked</p>' } }
  const pj = p => ({ page_id: p.url, updated_at: '2026-02-01T00:00:00Z', html_url: `${O}${C}/pages/${p.url}`, locked_for_user: false, front_page: false, ...p })
  const me = { id: '77', name: 'Sam Example', short_name: 'Sam' }
  const assignments = () => [
    { id: '301', name: 'Essay', description: `<p>Write an essay. Use <a href="${O}/courses/1001/files/501">the slides</a>.</p>`, due_at: day(5), points_possible: 20, submission_types: ['online_upload'], assignment_group_id: '1', position: 1, rubric: [{ id: 'r1', description: 'Clear', points: 5, ratings: [{ description: 'Yes', points: 5 }, { description: 'No', points: 0 }] }] },
    { id: '302', name: 'Reading quiz', description: '<p>Ten questions</p>', due_at: day(-5), points_possible: 10, submission_types: ['online_quiz'], assignment_group_id: '2', position: 1, quiz_id: '701' },
    { id: '303', name: 'Lab in outside tool', description: '', due_at: null, points_possible: 5, submission_types: ['external_tool'], assignment_group_id: '1', position: 2 },
    { id: '304', name: 'Locked project', description: null, due_at: day(30), points_possible: 50, submission_types: ['online_upload'], assignment_group_id: '1', position: 3, locked_for_user: true, lock_info: { unlock_at: day(20) }, lock_explanation: 'This assignment is locked until later' }
  ].map(a => ({ html_url: `${O}${C}/assignments/${a.id}`, locked_for_user: false, grading_type: 'points', allowed_attempts: -1, ...a }))
  const subs = () => [{ assignment_id: '301', user_id: '77', attempt: 2, submitted_at: day(-1), submission_type: 'online_upload', score: 18, grade: '18', workflow_state: 'graded', late: true, attachments: [fjson(files[601])], submission_comments: [{ author_name: 'Dr. Reed', comment: 'Good work', created_at: day(0), attachments: [] }], rubric_assessment: { r1: { points: 5, comments: 'Very clear' } }, submission_history: [{ attempt: 1, submitted_at: day(-3), submission_type: 'online_text_entry', body: '<p>First try</p>' }, { attempt: 2, submitted_at: day(-1) }] }]
  const topics = () => [
    { id: '401', title: 'Favourite plant', message: '<p>Which is yours?</p>', author: { display_name: 'Dr. Reed' }, posted_at: day(-9), last_reply_at: day(-2), discussion_subentry_count: 3, attachments: [] },
    { id: '402', title: 'Post first', message: '<p>Say hi</p>', author: { display_name: 'Dr. Reed' }, posted_at: day(-9), discussion_subentry_count: 4, attachments: [] }
  ].map(t => ({ html_url: `${O}${C}/discussion_topics/${t.id}`, ...t }))
  const news = () => Array.from({ length: 13 }, (_, i) => ({ id: String(410 + i), title: 'News ' + (i + 1), message: `<p>News text ${i + 1}</p>`, author: { display_name: 'Dr. Reed' }, posted_at: day(-i), discussion_subentry_count: 0, attachments: [], is_announcement: true, html_url: `${O}${C}/discussion_topics/${410 + i}` }))
  const view = () => ({ participants: [{ id: '81', display_name: 'Alex Madeup' }, { id: '77', display_name: 'Sam Example' }], view: [{ id: '1', user_id: '81', message: '<p>Fern!</p><script>window.hacked=1</script><img src=x onerror="window.hacked=1">', created_at: day(-3), replies: [{ id: '2', user_id: '77', parent_id: '1', message: '<p>Same</p>', created_at: day(-2), attachment: fjson(files[602]) }] }], new_entries: [{ id: '3', user_id: '81', parent_id: '1', message: '<p>Newest reply</p>', created_at: day(0) }] })
  const items = () => [
    { id: '901', title: 'Start here', type: 'SubHeader', indent: 0 },
    { id: '902', title: 'Leaves', type: 'Page', page_url: 'leaves', indent: 1 },
    { id: '903', title: 'Week 1 slides.pdf', type: 'File', content_id: '501', indent: 1 },
    { id: '904', title: 'Essay', type: 'Assignment', content_id: '301', indent: 0, content_details: { due_at: day(5), points_possible: 20 } },
    { id: '905', title: 'Reading quiz', type: 'Quiz', content_id: '701', indent: 0 },
    { id: '906', title: 'Plant society', type: 'ExternalUrl', external_url: 'https://example.org/society', indent: 0 },
    { id: '907', title: 'Lab simulator', type: 'ExternalTool', external_url: 'https://tool.example/launch', indent: 0 },
    { id: '908', title: 'Must read', type: 'Page', page_url: 'must-read', indent: 0, completion_requirement: { type: 'must_view', completed: false } },
    { id: '909', title: 'Favourite plant', type: 'Discussion', content_id: '401', indent: 0 }
  ].map(i => ({ html_url: `${O}${C}/modules/items/${i.id}`, ...i }))
  const tabs = {
    1001: [['home', 'Home', ''], ['announcements', 'Announcements'], ['modules', 'Modules'], ['pages', 'Pages', '/wiki'], ['assignments', 'Assignments'], ['discussions', 'Discussions', '/discussion_topics'], ['grades', 'Grades'], ['files', 'Files'], ['syllabus', 'Syllabus', '/assignments/syllabus'], ['quizzes', 'Quizzes'], ['people', 'People', '/users'], ['context_external_tool_5', 'Video Library', '/external_tools/5', { type: 'external' }], ['outcomes', 'Outcomes', '/outcomes', { hidden: true }]],
    1002: [['home', 'Home', ''], ['modules', 'Modules'], ['announcements', 'Announcements']], [BIG]: [['home', 'Home', '']]
  }
  const tabList = id => (tabs[id] || []).map(([t, label, path, more], i) => ({ id: t, label, type: 'internal', position: i + 1, visibility: 'public', html_url: `/courses/${id}${path ?? '/' + t}`, full_url: `${O}/courses/${id}${path ?? '/' + t}`, ...more }))

  // ---- The API ----
  function api(path, q, res) {
    const send = (x, status = 200, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'x-rate-limit-remaining': '600', ...headers }); res.end('while(1);' + JSON.stringify(x)) }
    const no = (status, body) => send(body || { status: 'unauthorized', errors: [{ message: 'user not authorized to perform that action' }] }, status)
    const list = all => { // pages of at most 5, with addresses that look like nothing in particular
      const at = Number(Buffer.from(q.get('mark') || '', 'base64').toString() || 0), next = at + 5
      const u = new URL(path, O); for (const [k, v] of q) if (k !== 'mark') u.searchParams.append(k, v)
      u.pathname = '/api/v1' + path; u.searchParams.set('mark', Buffer.from(String(next)).toString('base64'))
      send(all.slice(at, next), 200, { link: `<${O}/api/v1/x?first>; rel="first"${next < all.length ? `, <${u.href}>; rel="next"` : ''}` })
    }
    const m = /^\/courses\/(\d+)(\/.*)?$/.exec(path)
    if (ctl.failSection && path.endsWith(ctl.failSection)) return no(500, { errors: 'boom' })
    if (path === '/users/self') return send(me)
    if (path === '/courses') return list(q.get('enrollment_state') === 'completed' ? [] : courses)
    if (path === '/dashboard/dashboard_cards') return send(['1001', '1002'].map(id => ({ id, image: id === '1001' ? O + '/images/card.png' : null })))
    if (path === '/users/self/colors') return send({ custom_colors: { course_1001: '#1F7F6B' } })
    if (path === '/users/self/groups') return list([])
    if (path === '/brand_variables') { res.writeHead(302, { location: F + '/brand.json' }); return res.end() }
    const fm = /^\/files\/(\d+)$/.exec(path)
    const far = /^\/courses\/2002\/files\/(\d+)$/.exec(path)
    if (far) return far[1] === '604' ? send(fjson(files[604])) : no(403)
    if (fm && ['604', '605', '699'].includes(fm[1])) return no(403)
    if (fm) { const f = files[fm[1]]; return !f || fm[1] === '508' ? no(404, { errors: [{ message: 'The specified resource does not exist.' }] }) : send(fjson(f)) }
    if (!m || !courses.some(c => c.id === m[1] && c.name)) return no(404)
    const rest = m[2] || '', bio = m[1] === '1001'
    if (rest === '') return send({ ...courses.find(c => c.id === m[1]), syllabus_body: '<p>Be kind. <a href="/courses/1001/pages/leaves">Leaves</a></p>', apply_assignment_group_weights: true })
    if (rest === '/tabs') return list(tabList(m[1]))
    if (rest === '/settings') return send({ show_announcements_on_home_page: bio, home_page_announcement_limit: 2 })
    if (rest === '/activity_stream') return list([])
    if (rest === '/modules') return list(bio ? [{ id: '21', name: 'Week 1', state: 'started', prerequisite_module_ids: [], items_count: 9, items_url: 'x' }, { id: '22', name: 'Week 2', state: 'locked', prerequisite_module_ids: ['21'], unlock_at: day(9), items_count: 1, items: [{ id: '950', title: 'Final key', type: 'Page', page_url: 'final-key', indent: 0, html_url: `${O}${C}/modules/items/950`, content_details: { locked_for_user: true, lock_explanation: 'Locked until Week 2' } }] }] : [{ id: '31', name: 'Rome', items_count: 0, items: [] }])
    if (rest === '/modules/21/items') return list(items())
    if (!bio) return rest === '/discussion_topics' ? list([]) : no(401)
    if (rest === '/front_page') return send(pj(pages().welcome))
    if (rest === '/pages') return list(Object.values(pages()).map(p => { p = pj(p); if (p.url === 'topic-3') delete p.body; return p }))
    if (rest === '/quizzes/702') return send({ id: '702', title: 'One look only', one_time_results: true, html_url: `${O}${C}/quizzes/702` })
    let x
    if ((x = /^\/pages\/(.+)$/.exec(rest))) { const p = { ...pages(), ...hidden }[decodeURIComponent(x[1])]; return p ? send(pj(p)) : no(404) }
    if (rest === '/assignment_groups') return list([{ id: '1', name: 'Homework', position: 1, group_weight: 60 }, { id: '2', name: 'Quizzes', position: 2, group_weight: 40 }])
    if (rest === '/assignments') return list(q.get('assignment_ids[]') ? assignments().filter(a => a.id === q.get('assignment_ids[]')) : assignments())
    if (rest === '/students/submissions') return q.get('student_ids[]') === 'self' ? list(subs()) : no(400)
    if (rest === '/discussion_topics') return list(q.get('only_announcements') ? news() : topics())
    if (rest === '/discussion_topics/401/view') return send(view())
    if (rest === '/discussion_topics/402/view') { res.writeHead(403, { 'content-type': 'application/json' }); return res.end('"require_initial_post"') }
    if (rest === '/quizzes') return list([{ id: '701', title: 'Reading quiz', description: '<p>Ten questions</p>', due_at: day(-5), points_possible: 10, question_count: 10, time_limit: 15, allowed_attempts: 1, assignment_id: '302', html_url: `${O}${C}/quizzes/701` }])
    if (rest === '/folders') return list([{ id: '31', name: 'course files', parent_folder_id: null }, { id: '32', name: 'Lectures', parent_folder_id: '31' }, { id: '33', name: 'Pictures: 2026?', parent_folder_id: '32' }])
    if (rest === '/files') return list(Object.values(files).filter(f => !f.hiddenFromList).map(fjson))
    no(404)
  }

  // ---- The pages, drawn by scripts after a pause, the way Canvas does it ----
  const appJs = `(async () => {
    const root = document.getElementById('content'), D = window.ENV
    root.innerHTML = '<div role="progressbar" class="spin">Loading</div>'
    // Canvas marks things as read with calls like these. The copier must stop them.
    fetch('/api/v1/courses/1/mark_read', { method: 'PUT', body: '{}' }).catch(() => {})
    const x = new XMLHttpRequest(); x.open('POST', '/page_views'); x.send('a=1')
    navigator.sendBeacon('/beacon', 'x')
    fetch('/api/graphql', { method: 'POST', body: JSON.stringify({ query: 'mutation M { markRead }' }) })
    const g = await (await fetch('/api/graphql', { method: 'POST', body: JSON.stringify({ query: 'query Q { name }' }) })).json()
    await new Promise(r => setTimeout(r, 250))
    // Styles added the way modern Canvas does it: straight into the style sheet, invisible in the HTML.
    const st = document.createElement('style'); document.head.append(st); st.sheet.insertRule('.fast { color: rgb(1, 100, 50); font-weight: 700 }')
    root.innerHTML = D.html + '<p class="fast" id="graph">' + g.data.name + '</p>'
    const all = document.getElementById('expand-all')
    if (all) all.onclick = () => { all.textContent = 'Collapse All'; document.querySelectorAll('.context_module').forEach(m => { m.classList.remove('collapsed_module'); m.querySelector('.content').style.display = 'block' }) }
    if (D.news) { const draw = p => { document.getElementById('news').innerHTML = D.news.slice((p - 1) * 5, p * 5).map(n => '<a class="n" href="' + n[1] + '">' + n[0] + '</a>').join('') + '<nav aria-label="Pagination">' + [1, 2, 3].map(i => '<button type="button">' + i + '</button>').join('') + '</nav>'; document.querySelectorAll('nav[aria-label=Pagination] button').forEach(b => b.onclick = () => setTimeout(() => draw(+b.textContent), 80)) }; draw(1) }
    const c = document.createElement('canvas'); c.width = 20; c.height = 20; c.getContext('2d').fillRect(0, 0, 20, 20); c.id = 'drawn'; root.append(c)
  })()`
  const css = () => `@import "more.css"; body { margin: 0; font-family: "Fake Font", sans-serif } @font-face { font-family: "Fake Font"; src: url('fonts/a.woff2') format("woff2") }
    #header { position: fixed; top: 0; bottom: 0; left: 0; width: 84px; background: #394B58 url("img/bg.png") no-repeat bottom } #header a { display: block; color: #fff; padding: 14px 6px; font-size: 13px }
    #wrapper { margin-left: 84px } #left-side { float: left; width: 180px; padding: 16px; display: none } body.course-menu-expanded #left-side { display: block } #left-side a { display: block; padding: 6px } #content { margin-left: 220px; padding: 20px } .context_module { border: 1px solid #C7CDD1; margin: 12px 0 } .ig-header { background: #F5F5F5; padding: 10px } .content a { display: block; padding: 10px } .collapsed_module .content { display: none } .card { width: 262px; display: inline-block; margin: 12px; box-shadow: 0 2px 5px #0006 } .card i { display: block; height: 146px; background-size: cover } .n { display: block; padding: 10px }`
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
  function shell(res, title, html, { course, news, status = 200 } = {}) {
    const menu = course ? `<div id="left-side"><nav>${tabList(course).filter(t => !t.hidden).map(t => `<a class="tab-${t.id}" href="${t.html_url}">${esc(t.label)}</a>`).join('')}</nav></div>` : ''
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' })
    res.end(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="csrf-token" content="SECRETTOKEN"><title>${esc(title)}</title><link rel="stylesheet" href="${F}/dist/main.css"><link rel="shortcut icon" href="${F}/dist/favicon.png"></head>
      <body class="course-menu-expanded" onload="window.x=1"><div id="flash_message_holder"><p>Oops message</p></div><header id="header"><span class="logomark"></span><span id="logo2" style="display:block;height:20px;background-image:var(--school-logo)"></span><img id="side-logo" src="${F}/dist/img/side.png" width="40"><a id="nav-dash" href="/">Dashboard</a><a id="nav-courses" href="/courses">Courses</a><a href="/calendar">Calendar</a></header>
      <div id="wrapper">${course ? '<button id="courseMenuToggle" type="button">Menu</button>' : ''}<h1 class="title">${esc(title)}</h1>${menu}<div id="content"></div></div>
      <form action="/logout" method="post"><input type="hidden" name="authenticity_token" value="SECRETTOKEN"></form>
      <script>window.ENV=${JSON.stringify({ html, news, token: 'SECRETTOKEN' }).replace(/</g, '\\u003c')}</script><script src="/app.js"></script></body></html>`)
  }
  const modulesHtml = () => `<button type="button" id="expand-all">Expand All</button><button type="button" id="danger">Delete everything</button>` + [['21', 'Week 1', items()], ['22', 'Week 2', [{ id: '950', title: 'Final key', html_url: `${O}${C}/modules/items/950` }]]].map(([id, name, list]) => `<div class="context_module collapsed_module" id="context_module_${id}"><div class="ig-header"><button type="button" class="expand_module_link">+</button><button type="button" class="collapse_module_link">-</button> ${name}</div><div class="content">${list.map(i => i.type === 'SubHeader' ? `<b>${i.title}</b>` : `<a id="item-${i.id}" href="/courses/1001/modules/items/${i.id}">${i.title}</a>`).join('')}</div></div>`).join('')

  function site(u, res) {
    const p = u.pathname.replace(/\/+$/, '') || '/'
    const see = (title, html, o) => { log.opened.push(p); shell(res, title, html, o) }
    const go = to => { res.writeHead(302, { location: O + to }); res.end() }
    if (p === '/') return see('Dashboard', courses.slice(0, 2).map(c => `<div class="card"><i style="background-image:url(/images/card.png);background-color:#1F7F6B"></i><a class="open-${c.id}" href="/courses/${c.id}">${esc(c.name)}</a></div>`).join('') + '<img id="lazy" loading="lazy" src="/images/card.png" width="50">')
    if (p === '/courses') return see('All Courses', courses.filter(c => c.name).map(c => `<p><a href="/courses/${c.id}">${esc(c.name)}</a></p>`).join(''))
    if (p === '/calendar') return see('Calendar', 'This month')
    if (p === '/grades') return see('Grades', 'All grades')
    const m = /^\/courses\/(\d+)(\/.*)?$/.exec(p)
    if (!m || !courses.some(c => c.id === m[1] && c.name)) return see('Page Not Found', 'Sorry', { status: 404 })
    const [, id, rest = ''] = m, o = { course: id }
    if (id !== '1001') return see(rest ? rest.slice(1) : courses.find(c => c.id === id).name, 'History things', o)
    let x
    if (rest === '') return see('Biology 101', '<h2>Welcome</h2>' + pages().welcome.body, o)
    if (rest === '/modules') return see('Modules', modulesHtml(), o)
    if ((x = /^\/modules\/items\/(\d+)$/.exec(rest))) { const i = items().find(i => i.id === x[1]); if (/Tool/.test(i.type)) log.tools++; return go(i.type === 'Page' ? `${C}/pages/${i.page_url}?module_item_id=${i.id}` : i.type === 'File' ? `${C}/files/${i.content_id}?module_item_id=${i.id}` : `${C}/modules`) }
    if (rest === '/wiki') return go(C + '/pages')
    if (rest === '/pages') return see('Pages', Object.values(pages()).map(p => `<p><a href="/courses/1001/pages/${p.url}">${p.title}</a></p>`).join(''), o)
    if ((x = /^\/pages\/(.+)$/.exec(rest))) { const q = { ...pages(), ...hidden }[x[1]]; return q ? see(q.title, q.locked_for_user ? 'This page is locked until June' : q.body, o) : see('Page Not Found', '', { status: 404 }) }
    if (rest === '/announcements') return see('Announcements', '<div id="news"></div>', { ...o, news: news().map(n => [n.title, n.html_url]) })
    if (rest === '/assignments') return see('Assignments', assignments().map(a => `<p><a href="${a.html_url}">${a.name}</a></p>`).join(''), o)
    if (rest === '/assignments/302') return go(C + '/quizzes/701')
    if (rest === '/quizzes/702') { log.tools++; return see('ONE TIME RESULTS', '', o) }
    if (rest === '/quizzes/701/history') return see('Attempt ' + u.searchParams.get('version'), '<p>Question 1: your answer was fern, 5 / 5 pts</p>', o)
    if (rest === '/assignments/syllabus') return see('Syllabus', '<p>Be kind.</p>', o)
    if (rest === '/assignments/303') { log.tools++; return see('tool', '', o) }
    if (rest === '/assignments/301/submissions/77') return see('Submission Details', 'Good work <iframe id="preview_frame" width="700" height="300" src="' + C + '/assignments/301/submissions/77/preview"></iframe>', o)
    if (rest === '/assignments/301/submissions/77/preview') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><a class="file-upload-submission-info__link" href="${O}${C}/assignments/301/submissions/77?download=601">my essay.pdf</a> <a class="modal_preview_link" data-dialog-title="my essay.pdf" data-canvadoc_session_url="/api/v1/canvadoc_session?blob=SECRETTOKEN" href="${O}${C}/assignments/301/submissions/77?download=601">View Feedback</a>`) }
    if ((x = /^\/assignments\/(\d+)$/.exec(rest))) { const a = assignments().find(a => a.id === x[1]); return see(a.name, a.description || 'This assignment is locked', o) }
    if (rest === '/discussion_topics') return see('Discussions', topics().map(t => `<p><a href="${t.html_url}">${t.title}</a></p>`).join(''), o)
    if (rest === '/discussion_topics/402') return see('broken', '', { status: 401 })
    if ((x = /^\/discussion_topics\/(\d+)$/.exec(rest))) { const t = [...topics(), ...news()].find(t => t.id === x[1]); return see(t.title, t.message + (t.id === '401' ? '<p>Fern!</p><textarea>draft</textarea><input type="checkbox" checked>' : ''), o) }
    if (rest === '/quizzes/701') return see('Reading quiz', '<a href="/courses/1001/quizzes/701/take">Take the Quiz</a> <a id="attempt-1" href="/courses/1001/quizzes/701/history?quiz_submission_id=9&version=1">Attempt 1</a> <a id="attempt-2" href="/courses/1001/quizzes/701/history?quiz_submission_id=9&version=2">Attempt 2</a><p>Score for this attempt: 9</p>', o)
    if (/take/.test(rest)) { log.tools++; return see('QUESTIONS', '', o) }
    if ((x = /^\/files\/(\d+)$/.exec(rest))) { const f = files[x[1]]; return see(f.display_name, `<h2>${esc(f.display_name)}</h2><a id="download" download href="/courses/1001/files/${f.id}/download?download_frd=1">Download</a> (${f.size} bytes)<br><iframe id="doc" width="700" height="400" src="${F}/embed/film"></iframe>`, o) }
    if (rest.startsWith('/files/folder/')) return see('Folder', decodeURIComponent(rest.split('/').pop()), o)
    if (['/grades', '/files', '/quizzes', '/users'].includes(rest)) return see(rest.slice(1), rest === '/files' ? '<a id="f501" href="/courses/1001/files/501?wrap=1">Week 1 slides.pdf</a><a id="sub" href="/courses/1001/files/folder/Lectures">Lectures</a>' : rest.slice(1) + ' list', o)
    see('Page Not Found', '', { status: 404 })
  }

  const main = createServer((req, res) => {
    const u = new URL(req.url, O), p = u.pathname
    if (p === '/login/go') { res.writeHead(302, { 'set-cookie': 'session=ok; Path=/; HttpOnly; SameSite=Lax', location: O + '/app-ready' }); return res.end() }
    if (p === '/app-ready') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('ready') }
    if (p === '/login') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<form><input type="password"></form>') }
    if (req.method === 'POST' && p === '/api/graphql') { let b = ''; req.on('data', d => { b += d }); return req.on('end', () => { if (/mutation/.test(b)) log.writes.push('graphql ' + b); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"data":{"name":"From GraphQL"}}') }) }
    if (req.method !== 'GET') { log.writes.push(req.method + ' ' + p); res.writeHead(200); return res.end('{}') }
    log.gets.push(req.url)
    if (p === '/app.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(appJs) }
    if (!ctl.signedIn || !/session=ok/.test(req.headers.cookie || '')) {
      if (p.startsWith('/api/')) { res.writeHead(401, { 'content-type': 'application/json' }); return res.end('{"status":"unauthenticated","errors":[{"message":"user authorization required"}]}') }
      res.writeHead(302, { location: O + '/login' }); return res.end()
    }
    if (limitEvery && ++n % limitEvery === 0) { log.limited++; res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8', 'x-rate-limit-remaining': '0.0' }); return res.end('403 Forbidden (Rate Limit Exceeded)\n') }
    if (p.startsWith('/api/v1')) return api(p.slice(7), u.searchParams, res)
    if (p === '/images/card.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(card) }
    if (p.startsWith('/equation_images/')) { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><text y="15">x2</text></svg>') }
    if (p.startsWith('/media_objects_iframe/')) { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<p>player</p>') }
    const f = /^(?:\/courses\/\d+)?\/files\/(\d+)\/(download|preview)$/.exec(p)
    if (f) { if (f[2] === 'download' && !u.searchParams.has('preview')) log.writes.push('file ticked as viewed ' + p); res.writeHead(302, { location: `${F}/store/${f[1]}` }); return res.end() }
    site(u, res)
  })
  // The separate file and design server, like the ones Canvas uses. It allows no cross-site reading.
  const store = createServer((req, res) => {
    const u = new URL(req.url, F), p = u.pathname
    if (/session=ok/.test(req.headers.cookie || '') && p.startsWith('/dist')) log.writes.push('sign-in sent to other server')
    const ok = (type, b) => { res.writeHead(200, { 'content-type': type, 'content-length': b.length }); res.end(b) }
    if (p === '/dist/main.css') return ok('text/css', Buffer.from(css()))
    if (p === '/dist/more.css') return ok('text/css', Buffer.from(':root { --school-logo: url("img/logo.png") } .logomark { display: block; height: 60px; background-image: var(--school-logo) } .title { color: rgb(10, 20, 200); background: url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) }'))
    if (p === '/dist/img/bg.png') return ok('image/png', png(20, 20, [255, 200, 0]))
    if (p === '/dist/img/logo.png' || p === '/dist/img/side.png' || p === '/dist/favicon.png') return ok('image/png', png(84, 60, [90, 30, 120]))
    if (p === '/dist/fonts/a.woff2') return ok('font/woff2', Buffer.from('wOF2fake'))
    if (p === '/brand.json') return ok('application/json', Buffer.from('{"ic-brand-global-nav-bgd":"#2D4F1E","ic-brand-primary":"red;}"}'))
    if (p === '/embed/film') return ok('text/html', Buffer.from('film'))
    const f = files[/^\/store\/(\d+)$/.exec(p)?.[1]]
    if (!f || f.id === '508') { res.writeHead(404); return res.end() }
    if (f.id === '505') { res.writeHead(200, { 'content-type': f['content-type'] }); return res.end(f.body.subarray(0, 100)) }
    setTimeout(() => ok(f['content-type'], f.body), ctl.slowFiles)
  })
  const up = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)))
  O = 'http://127.0.0.1:' + await up(main); F = 'http://localhost:' + await new Promise(r => store.listen(0, 'localhost', () => r(store.address().port)))
  return { origin: O, fileOrigin: F, log, ctl, files, BIG, close() { main.closeAllConnections(); store.closeAllConnections(); main.close(); store.close() } }
}
if (process.argv[1]?.endsWith('fake-canvas.mjs')) { const f = await startFake(); console.log(f.origin + '/login/go') }
