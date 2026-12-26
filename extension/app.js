import { Canvas, isStop } from './lib/canvas.js'
import { listCourses, runCopy } from './lib/run.js'
import { Crawler } from './lib/crawl.js'
import { Store, makeZips } from './lib/store.js'
import { cleanName } from './lib/names.js'

const $ = id => document.getElementById(id)
const EVERY_SITE = { origins: ['https://*/*'] }
let canvas, user, courses = [], stopper, running = false, saved = null
const h = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }

function say(text, bad) { $('msg').textContent = text || ''; $('msg').className = bad ? 'bad' : '' }
function screen(id) { for (const s of ['connect', 'choose', 'work', 'done']) $(s).hidden = s !== id }

function siteFrom(text) {
  text = text.trim()
  if (!text) return null
  try { const u = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text); return u.protocol === 'https:' || /^(localhost|127\.0\.0\.1)$/.test(u.hostname) ? u.origin : 'https://' + u.host } catch { return null }
}

$('connect').onsubmit = async e => {
  e.preventDefault()
  const origin = siteFrom($('site').value)
  if (!origin) return say('Type your school\'s Canvas address, such as school.instructure.com', true)
  say('Looking for your courses...')
  try {
    // Asked for here because Canvas keeps its files and pictures on several other addresses.
    if (!await chrome.permissions.request(EVERY_SITE)) return say('The copy needs that permission to read your Canvas pages. Nothing was copied.', true)
    canvas = new Canvas(origin)
    ;({ user, courses } = await listCourses(canvas))
    await chrome.storage.local.set({ origin })
  } catch (err) {
    return say(err.kind === 'signedout' ? 'You are not signed in there. Open Canvas in this browser, sign in, then try again.' : err.kind === 'missing' || err.kind === 'network' || err.kind === 'busy' ? 'That does not look like a Canvas site, or it is not answering. Check the address.' : err.message, true)
  }
  if (!courses.length) return say('Canvas shows no courses for this account.', true)
  say('')
  drawCourses()
  screen('choose')
}

function drawCourses() {
  $('who').textContent = user.name
  const terms = new Map()
  for (const c of courses) { const t = c.onDash ? 'On your dashboard' : c.term?.name && c.term.name !== 'Default Term' ? c.term.name : 'Other courses'; terms.set(t, [...(terms.get(t) || []), c]) }
  $('courses').replaceChildren(...[...terms].flatMap(([t, list]) => [h('h2', { textContent: t }), ...list.map(c => h('label', { className: c.closed ? 'off' : '' },
    h('input', { type: 'checkbox', value: c.id, checked: c.onDash && !c.closed, disabled: c.closed }), h('span', {}, (c.name || 'Course ' + c.id) + (c.closed ? ' (closed by your school)' : ''))))]))
  count()
}
const boxes = () => [...$('courses').querySelectorAll('input:not(:disabled)')]
function count() {
  const n = boxes().filter(b => b.checked).length
  $('start').disabled = !n
  $('start').textContent = n ? `Copy ${n} course${n === 1 ? '' : 's'}` : 'Pick at least one course'
  $('all').checked = n > 0 && n === boxes().length
}
$('courses').onchange = count
$('all').onchange = () => { boxes().forEach(b => { b.checked = $('all').checked }); count() }

const workName = () => cleanName(`${new URL(canvas.origin).host} ${user.id}`)
$('forget').onclick = async () => {
  if (!confirm('Delete the copy kept inside the browser? Zips and folders you already saved stay. The next copy will take longer.')) return
  const root = await navigator.storage.getDirectory()
  await root.removeEntry(workName(), { recursive: true }).catch(() => {})
  say('The working copy was deleted.')
}

$('start').onclick = async () => {
  const picked = new Set(boxes().filter(b => b.checked).map(b => b.value))
  let root, folder = ''
  if ($('folder').checked) {
    try { root = await showDirectoryPicker({ id: 'canvas-offline', mode: 'readwrite', startIn: 'documents' }) } catch (e) { return e.name === 'AbortError' ? undefined : say(e.message, true) }
    // Make a folder of our own, unless an earlier copy was picked.
    const isCopy = await root.getDirectoryHandle('data').then(d => d.getFileHandle('index.js')).then(() => true, () => false)
    if (!isCopy) root = await root.getDirectoryHandle('Canvas Offline', { create: true })
    folder = root.name
  } else {
    navigator.storage.persist?.()
    root = await (await navigator.storage.getDirectory()).getDirectoryHandle(workName(), { create: true })
  }
  const mb = $('limit').value
  const options = { again: $('again').checked, openUnviewed: $('unviewed').checked, maxBytes: mb === '' ? null : mb === '0' ? -1 : mb * 1048576 }
  stopper = new AbortController()
  running = true
  say('Keep this tab and the small Canvas windows open. You can keep working in other windows.')
  screen('work')
  $('stop').disabled = false
  chrome.power?.requestKeepAwake('system')
  const store = new Store(root)
  let p
  try {
    p = await runCopy({
      canvas: new Canvas(canvas.origin, { signal: stopper.signal }), user, courses: courses.filter(c => picked.has(c.id)), store, options,
      onProgress: draw, loadViewer: async f => (await fetch(chrome.runtime.getURL(f === 'simple.html' ? 'viewer/simple.html' : f))).blob(),
      crawler: x => new Crawler(x)
    })
    if (!folder && p.stopped?.kind !== 'full' && (p.pages || p.files)) await saveZip(store)
    finish(p, folder)
  } catch (e) {
    say(isStop(e) ? 'Stopped.' : e.message, true)
    screen('choose')
  } finally {
    running = false
    chrome.power?.releaseKeepAwake()
    // Hand the wide permission back as soon as the work is over.
    chrome.permissions.remove(EVERY_SITE).catch(() => {})
  }
}
$('stop').onclick = () => { $('stop').disabled = true; $('now').textContent = 'Stopping and saving what is done...'; stopper.abort() }
$('more').onclick = () => { say(''); screen('connect') }
$('show').onclick = () => saved && chrome.downloads.show(saved)
addEventListener('beforeunload', e => { if (running) e.preventDefault() })

let queued = 0
function draw(p) {
  if (queued) return
  queued = setTimeout(() => {
    queued = 0
    if (stopper.signal.aborted) return
    const all = p.pagesTotal + p.filesTotal
    $('bar').value = all ? (p.pages + p.files) / all : 0
    $('now').textContent = `${p.pages} of ${p.pagesTotal} pages, ${p.files} of ${p.filesTotal} files (${(p.bytes / 1048576).toFixed(0)} MB)${p.now ? '. Now: ' + p.now : ''}`
    $('each').replaceChildren(...p.courses.map(c => h('li', {}, h('span', { textContent: c.name }), h('span', { textContent: c.text }))))
  }, 150)
}

async function saveZip(store) {
  $('now').textContent = 'Putting everything into one zip...'
  async function* files() { for await (const f of store.all()) if (f.path !== 'data/state.json') yield f }
  const { zips, tooBig } = await makeZips(files())
  const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-')
  for (const [i, z] of zips.entries()) {
    const url = URL.createObjectURL(z)
    const id = await chrome.downloads.download({ url, filename: `Canvas Offline ${day}${zips.length > 1 ? ` part ${i + 1}` : ''}.zip`, conflictAction: 'uniquify', saveAs: false })
    await new Promise((ok, no) => {
      const on = x => { if (x.id !== id || !x.state) return; if (x.state.current === 'in_progress') return; chrome.downloads.onChanged.removeListener(on); URL.revokeObjectURL(url); x.state.current === 'complete' ? ok() : no(new Error('The zip could not be saved to Downloads. Check that there is enough free space, then run the copy again. It will be quick.')) }
      chrome.downloads.onChanged.addListener(on)
      chrome.downloads.search({ id }).then(([x]) => x && on({ id, state: { current: x.state } }))
    })
    saved = id
  }
  saved = { id: saved, parts: zips.length, tooBig }
}

function finish(p, folder) {
  const zip = saved
  const why = p.stopped && (p.stopped.kind === 'signedout' ? 'Canvas signed you out. Sign in again and run the copy again to finish.' : p.stopped.kind === 'full' ? 'This computer has run out of space.' : p.stopped.closed ? 'A Canvas window was closed, so the copy stopped. Run it again to carry on from here.' : 'Stopped. Run it again to carry on from here.')
  say(why || 'Done. Your Canvas is saved.', !!why)
  const open = h('li', {}, 'Open ', h('b', { textContent: 'index.html' }), '. It works without the internet.')
  $('how').replaceChildren(folder ? h('ol', {}, h('li', {}, 'Go to the folder ', h('b', { textContent: folder }), '.'), open)
    : zip ? h('ol', {}, h('li', {}, zip.parts > 1 ? `Go to Downloads. There are ${zip.parts} zips. Extract them all into the same folder.` : 'Go to Downloads. Right-click the Canvas Offline zip and pick Extract All.'), open) : '')
  $('show').hidden = !zip
  if (zip) { $('show').onclick = () => chrome.downloads.show(zip.id) }
  saved = null
  const list = [...(p.general || []).map(i => ({ ...i, course: 'Canvas' })), ...p.courses.flatMap(c => (c.issues || []).map(i => ({ ...i, course: c.name }))), ...(zip?.tooBig || []).map(f => ({ name: f, reason: 'Over 4 GB, too big for a zip. Use the folder option', course: '' }))]
  if (p.held) list.unshift({ name: `${p.held} page${p.held === 1 ? '' : 's'}`, course: '', reason: 'Saved in the simple style, because opening them marks them as viewed on Canvas. To open them anyway, see Options' })
  $('issuesum').textContent = list.length ? `${list.length} things to know` : 'Everything was copied exactly'
  $('issues').replaceChildren(...list.map(i => h('tr', {}, h('td', {}, i.name + (i.course ? ` (${i.course})` : '')), h('td', {}, i.reason))))
  $('issuebox').hidden = false
  $('issuebox').open = list.length > 0 && list.length < 8
  screen('done')
}

if (!window.showDirectoryPicker) $('folderline').hidden = true
const from = new URLSearchParams(location.search).get('from')
const { origin } = await chrome.storage.local.get('origin')
$('site').value = from && !/^https:\/\/(www\.)?(google|bing)\./.test(from) ? from : origin || ''
screen('connect')
