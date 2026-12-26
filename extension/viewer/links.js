/* Works out what a Canvas link points at. Used by both the copier and the offline viewer. */
(function (root) {
  // Canvas sometimes writes long ids as "school~id". Turn that into the plain long number.
  function normId(id) {
    const m = /^(\d+)~(\d+)$/.exec(String(id))
    return m ? String(BigInt(m[1]) * 10000000000000n + BigInt(m[2])) : String(id)
  }
  function slug(s) { try { s = decodeURIComponent(s) } catch {} return s.toLowerCase() }
  const ID = '(\\d+(?:~\\d+)?)'
  const KINDS = { assignments: 'assignment', discussion_topics: 'discussion', announcements: 'discussion', quizzes: 'quiz' }
  const TABS = { modules: 'modules', assignments: 'assignments', pages: 'pages', wiki: 'pages', discussion_topics: 'discussions', announcements: 'announcements', files: 'files', quizzes: 'quizzes', grades: 'grades' }

  // -> null when it is not a Canvas address, else { kind, course, id, url }
  function parse(href, origin, courseId) {
    let u
    try { u = new URL(href, origin + '/courses/' + (courseId || '') + '/') } catch { return null }
    if (!/^https?:$/.test(u.protocol)) return null
    const path = u.pathname.replace(/^\/api\/v1(?=\/)/, '').replace(/\/+$/, '')
    const c = new RegExp('^/courses/' + ID + '(?=/|$)').exec(path)
    const course = c ? normId(c[1]) : null
    const same = u.origin === origin || (/\.instructure\.com$/.test(u.hostname) && course && course === String(courseId))
    if (!same) return null
    const rest = c ? path.slice(c[0].length) : path
    const out = (kind, id) => ({ kind, course, id, url: u.href })
    let m
    if ((m = new RegExp('^(?:/users/' + ID + ')?/files/' + ID + '(?:/|$)').exec(rest))) return Object.assign(out('file', normId(m[2])), { verifier: u.searchParams.get('verifier') })
    if ((m = new RegExp('^/media_attachments_iframe/' + ID).exec(rest))) return out('file', normId(m[1]))
    if ((m = /^\/(?:media_objects_iframe|media_objects)\/([^/]+)/.exec(rest))) return out('media', m[1])
    if (c) {
      if (rest === '') return out('home')
      if ((m = /^\/(?:pages|wiki)\/([^/]+)$/.exec(rest))) return out('page', slug(m[1]))
      if ((m = new RegExp('^/modules/items/' + ID).exec(rest))) return out('item', normId(m[1]))
      if ((m = new RegExp('^/(assignments|discussion_topics|announcements|quizzes)/' + ID).exec(rest))) return out(KINDS[m[1]], normId(m[2]))
      if (/^\/assignments\/syllabus$/.test(rest)) return out('syllabus')
      if ((m = /^\/([a-z_]+)$/.exec(rest)) && TABS[m[1]]) return out(TABS[m[1]])
      if (/^\/external_tools\//.test(rest)) return out('tool')
    }
    return out('other')
  }
  // One name per Canvas page, whatever small extras its address carries. null = not this Canvas.
  function pageKey(href, origin) {
    let u
    try { u = new URL(href, origin) } catch { return null }
    if (u.origin !== origin) return null
    let p = u.pathname.replace(/\/+$/, '') || '/'
    if (p === '/dashboard') p = '/'
    p = p.replace(/\/\d+~\d+(?=\/|$)/g, x => '/' + normId(x.slice(1))).replace(/^(\/courses\/\d+)\/wiki(?=\/|$)/, '$1/pages')
    p = p.replace(/^(\/courses\/\d+\/pages\/)(.+)$/, (_, a, b) => a + slug(b))
    if (/\/quizzes\/\d+\/history$/.test(p) && /^\d+$/.test(u.searchParams.get('version') || '')) return p + '?version=' + u.searchParams.get('version')
    const n = u.searchParams.get('co-page') ? 'co-page' : 'page'
    const v = u.searchParams.get(n)
    return p + (/^\d+$/.test(v || '') && v !== '1' ? '?' + n + '=' + v : '')
  }
  // What a browser can show by itself. '' means it saves the file instead.
  const kindOf = p => /\.pdf$/i.test(p) ? 'pdf' : /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i.test(p) ? 'image' : /\.(mp4|webm|m4v|ogv|mov)$/i.test(p) ? 'video' : /\.(mp3|m4a|wav|ogg|aac|flac|opus)$/i.test(p) ? 'audio' : /\.(txt|csv|json|xml|md|html?|css|js|log)$/i.test(p) ? 'text' : ''

  // Files our own reader can show.
  const officeOf = p => /\.(docx|docm|dotx|xlsx|xlsm|pptx|pptm|ppsx)$/i.test(p)

  // Which file a link is about. Canvas also puts the number after a "?" on submission and file-list pages.
  function fileId(href, origin, courseId) {
    let u
    try { u = new URL(href, origin) } catch { return null }
    const own = u.origin === origin || /\.instructure\.com$/.test(u.hostname)
    const q = own && ((/\/submissions\/[^/]+\/?$/.test(u.pathname) && u.searchParams.get('download')) || (/\/files(\/folder\/.*)?\/?$/.test(u.pathname) && u.searchParams.get('preview')))
    if (q && /^\d+(~\d+)?$/.test(q)) return normId(q)
    const l = parse(href, origin, courseId)
    return l && l.kind === 'file' ? l.id : null
  }
  root.COLinks = { parse, normId, slug, pageKey, kindOf, officeOf, fileId }
})(globalThis)
