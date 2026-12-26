// Runs only in the windows this extension opens for copying (see the marker below).
// Canvas pages quietly send "mark as read" and similar updates. This stops anything that is not
// plain reading, and answers "ok" so the page still draws normally.
(() => {
  const MARK = 'canvas-offline-copy'
  try {
    if (location.hash === '#' + MARK) sessionStorage.setItem(MARK, '1')
    if (sessionStorage.getItem(MARK) !== '1') return
  } catch { return }
  const OK = 'data:application/json,%7B%7D'
  const isQuery = (url, body) => {
    if (!/\/api\/graphql(\?|$)/.test(String(url)) || typeof body !== 'string') return false
    try { return [JSON.parse(body)].flat().every(q => typeof q.query === 'string' && !/(^|[\s}])(mutation|subscription)\b/.test(q.query)) } catch { return false }
  }
  const reads = m => /^(GET|HEAD|OPTIONS)$/i.test(m || 'GET')
  const realFetch = window.fetch
  window.fetch = async function (input, init) {
    const req = input instanceof Request ? input : null
    const method = init?.method || req?.method || 'GET'
    if (!reads(method)) {
      const body = init?.body ?? (req ? await req.clone().text() : null)
      if (!isQuery(req ? req.url : input, body)) return new Response('{"data":{}}', { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return realFetch.apply(this, arguments)
  }
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send, setHeader = XMLHttpRequest.prototype.setRequestHeader
  const info = new WeakMap()
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    const safe = reads(method), graph = /\/api\/graphql(\?|$)/.test(String(url))
    info.set(this, { url, graph: !safe && graph, args: rest })
    return safe || graph ? open.call(this, method, url, ...(rest.length ? rest : [true])) : open.call(this, 'GET', OK, true)
  }
  XMLHttpRequest.prototype.send = function (body) {
    const i = info.get(this)
    if (i?.graph && !isQuery(i.url, body)) { open.call(this, 'GET', OK, true); return send.call(this) }
    return send.call(this, body)
  }
  XMLHttpRequest.prototype.setRequestHeader = function (...a) { return setHeader.apply(this, a) }
  navigator.sendBeacon = () => true
  HTMLFormElement.prototype.submit = function () {}
  addEventListener('submit', e => { e.preventDefault(); e.stopImmediatePropagation() }, true)
  window.open = () => null
  window.print = () => {}
})()
