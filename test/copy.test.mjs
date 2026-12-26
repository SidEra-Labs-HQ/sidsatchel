import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fake, out, shots, copy, unzip, offline } from './helper.mjs'

let first

test('copies the picked courses and saves a zip by itself', { timeout: 260000 }, async () => {
  const t = Date.now()
  first = await copy({ pick: ['1001', '1002', fake.BIG] })
  console.log('copy took', ((Date.now() - t) / 1000).toFixed(0) + 's', first.issues)
  assert.match(first.msg, /Done/)
  assert.ok(first.listed.some(([n, , off]) => /closed by your school/.test(n) && off))
  assert.equal(unzip().length, 1)
  assert.ok(existsSync(join(out, 'index.html')))
  assert.ok(fake.log.limited > 2, 'the fake Canvas did push back')
})
test('changed nothing on Canvas and opened nothing risky', () => {
  assert.deepEqual(fake.log.writes, [])
  assert.equal(fake.log.tools, 0, 'no outside tool or quiz was started')
  assert.ok(!fake.log.opened.includes('/courses/1001/pages/must-read'), 'unviewed page left alone')
  assert.ok(!fake.log.opened.some(p => /outcomes|logout|take/.test(p)))
})
test('no secrets are left in the copy', () => {
  for (const f of readdirSync(join(out, 'pages'))) { const s = readFileSync(join(out, 'pages', f), 'utf8'); assert.ok(!s.includes('SECRETTOKEN'), f); assert.ok(!/@@CO/.test(s), f); assert.ok(!s.includes('Oops message'), f) }
  assert.ok(!existsSync(join(out, 'data/state.json')))
})
test('everything that failed is listed with a reason', () => {
  const all = first.issues.join('\n')
  for (const x of [/Broken\.pdf.*cut short/, /Answers\.pdf.*locked until later/i, /Gone\.pdf/, /Post first.*post your own/i, /Final key.*June/, /Locked project/, /1 page.*viewed/]) assert.match(all, x)
})
test('files arrive whole, even with awkward names', () => {
  const root = join(out, 'courses/BIO-101 1001/Files')
  assert.deepEqual(readFileSync(join(root, 'Lectures/Week 1 slides.pdf')), fake.files[501].body)
  assert.deepEqual(readFileSync(join(root, 'Lectures/Lab data.xlsx')), fake.files[507].body)
  assert.equal(readdirSync(root).filter(f => /^notes/i.test(f)).length, 2)
  assert.ok(!existsSync(join(root, 'Broken.pdf')) && !existsSync(join(root, 'Answers.pdf')))
  assert.ok(existsSync(join(out, 'courses/BIO-101 1001/My submissions/Essay/my essay.pdf')))
  assert.ok(readdirSync(join(out, 'courses')).some(d => d.endsWith(fake.BIG)), 'very long id kept exact')
})
test('opens offline and looks like the real pages', { timeout: 60000 }, async () => {
  const p = await offline()
  await p.goto(pathToFileURL(join(out, 'index.html')).href)
  await p.until(() => document.title === 'Dashboard' && document.readyState === 'complete')
  const look = () => p.eval(() => ({ title: getComputedStyle(document.querySelector('.title')).color, fast: getComputedStyle(document.querySelector('.fast')).color, graph: document.getElementById('graph').textContent, nav: getComputedStyle(document.getElementById('header')).backgroundImage, drawn: document.getElementById('drawn').src.slice(0, 14), broken: [...document.images].filter(i => !i.naturalWidth).map(i => i.src), scripts: [...document.scripts].map(s => s.src.split('/').pop()) }))
  let l = await look()
  assert.equal(l.title, 'rgb(10, 20, 200)', 'style from an imported sheet')
  assert.equal(l.fast, 'rgb(1, 100, 50)', 'style added by script')
  assert.equal(l.graph, 'From GraphQL')
  assert.match(l.nav, /file:.*assets/)
  assert.equal(l.drawn, 'data:image/png')
  assert.deepEqual(l.broken, [])
  assert.deepEqual(l.scripts, ['links.js', 'map.js', 'offline.js'])
  // The school logo sits in a style variable. Load each picture address to prove it is really there.
  const logos = await p.eval(async () => {
    const url = s => /url\("(.+?)"\)/.exec(getComputedStyle(document.querySelector(s)).backgroundImage)?.[1]
    const all = [url('.logomark'), url('#logo2'), document.getElementById('side-logo').src, document.querySelector('link[rel=icon]').href, url('.card i')]
    return Promise.all(all.map(u => new Promise(ok => { const i = new Image(); i.onload = () => ok(i.naturalWidth); i.onerror = () => ok('missing ' + u); i.src = u })))
  })
  assert.deepEqual(logos, [84, 84, 84, 84, 600], 'logos, tab icon and course picture')
  if (shots) await p.shot(join(shots, 'dashboard.png'))
  await p.click('.open-1001', 'Biology 101')
  await p.click('#to-lesson', 'Leaves')
  l = await look()
  assert.deepEqual(l.broken, [])
  if (shots) await p.shot(join(shots, 'lesson.png'))
  assert.equal(await p.eval(() => document.querySelector('video')?.src.includes('welcome.webm')), true, 'course video plays from the copy')
  assert.match(await p.eval(() => document.body.innerText), /Plant film[\s\S]*needs the internet/)
  const href = s => p.eval(s => document.querySelector(s).getAttribute('href'), s)
  assert.match(await href('#to-linked'), /Linked%20only\.pdf$/)
  assert.equal(await href('#to-out'), 'https://example.org/plants')
  assert.match(await href('#to-locked'), /simple\.html/)
  await p.click('#to-page', 'Hidden extra')
  await p.click('.tab-modules', 'Modules')
  assert.equal(await p.eval(() => getComputedStyle(document.querySelector('.context_module .content')).display), 'block', 'modules were unfolded')
  await p.eval(() => document.querySelector('.collapse_module_link').click())
  assert.equal(await p.eval(() => getComputedStyle(document.querySelector('.context_module .content')).display), 'none', 'folding works offline')
  if (shots) await p.shot(join(shots, 'modules.png'))
  // A file opens on Canvas's own file page. Its Download button leads to the exact saved file.
  await p.click('#item-903', 'Week 1 slides.pdf')
  const dl = await p.eval(() => document.getElementById('download').href)
  assert.deepEqual(readFileSync(fileURLToPath(dl)), fake.files[501].body)
  assert.equal(await p.eval(() => document.querySelector('iframe').src), dl, 'the document shows on the page')
  if (shots) { await new Promise(r => setTimeout(r, 1500)); await p.shot(join(shots, 'file-page.png')) }
  await p.goto(pathToFileURL(join(out, 'pages', readdirSync(join(out, 'pages')).find(f => f.startsWith('courses-1001-files-507')))).href)
  assert.deepEqual(readFileSync(fileURLToPath(await p.eval(() => document.getElementById('download').href))), fake.files[507].body)
  await p.click('.tab-modules', 'Modules')
  assert.equal(await href('#item-906'), 'https://example.org/society')
  await p.until(() => document.querySelector('#item-905').href.startsWith('file:'))
  await p.click('#item-905', 'Reading quiz')
  await p.click('.tab-assignments', 'Assignments')
  await p.click('.tab-announcements', 'Announcements')
  assert.match(await p.eval(() => document.getElementById('news').innerText), /News 1/)
  await p.eval(() => [...document.querySelectorAll('nav button')].find(b => b.textContent === '3').click())
  await p.until(() => /News 13/.test(document.getElementById('news')?.innerText) && document.readyState === 'complete', 8000)
  for (const t of ['pages', 'discussions', 'grades', 'files', 'syllabus', 'quizzes', 'people']) { const from = await p.path(); await p.click('.tab-' + t, ''); await p.until(from => decodeURIComponent(location.pathname.split('/').pop()) !== from && /1001/.test(location.pathname) && document.readyState === 'complete' && !!document.querySelector('.fast'), 8000, from) }
  await p.click('#nav-dash', 'Dashboard')
  await p.click('#header a[href*=calendar]', 'Calendar')
  await p.click('#nav-dash', 'Dashboard')
  await p.click('.open-1002', 'World History')
  assert.deepEqual(p.requests.filter(u => !/^(file|data|about|chrome-extension):/.test(u)), [], 'nothing tried to reach the internet')
  assert.deepEqual(p.errors.filter(e => !/a\.woff2|Failed to decode|OTS/.test(e)), [])
  await p.close()
})
test('every link inside the copy leads somewhere', async () => {
  const p = await offline()
  const bad = []
  for (const f of readdirSync(join(out, 'pages'))) {
    await p.goto(pathToFileURL(join(out, 'pages', f)).href)
    for (const h of await p.eval(() => [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => h.startsWith('file:')))) if (!existsSync(fileURLToPath(h.split('#')[0]))) bad.push(f + ' -> ' + h)
    const web = await p.eval(o => [...document.querySelectorAll('a[href]')].map(a => a.href).filter(h => h.startsWith(o)), fake.origin)
    if (web.length) bad.push(f + ' still points at Canvas: ' + web)
  }
  assert.deepEqual(bad, [])
  await p.close()
})
test('the simple view covers what was not captured', { timeout: 60000 }, async () => {
  const p = await offline()
  const open = async (hash, want) => { await p.goto('about:blank'); await p.goto(pathToFileURL(join(out, 'simple.html')).href + hash); await p.until(w => document.body.innerText.includes(w), 8000, want); return p.eval(() => document.body.innerText) }
  await open('#/go?' + encodeURIComponent(fake.origin + '/courses/1001/pages/must-read'), 'Read me first')
  await open('#/go?' + encodeURIComponent(fake.origin + '/conversations'), 'Not in this copy')
  await open('#/courses/1001/files/506', 'locked until later')
  await open('#/courses/1001/files/501', 'Open file')
  if (shots) { await new Promise(r => setTimeout(r, 1500)); await p.shot(join(shots, 'simple-file.png')) }
  await open('#/courses/1001/discussions/401', 'Newest reply')
  assert.equal(await p.eval(() => window.hacked), undefined, 'scripts in posts never run')
  await open('#/courses/1001/assignments/301', 'Very clear')
  await open('#/courses/1001/grades', '91.46%')
  await open('#/courses/1001/modules', 'Final key')
  if (shots) await p.shot(join(shots, 'simple-modules.png'))
  await open('#/courses/1001/files/folder/32', 'Lab data.xlsx')
  await open('#/courses/1001/pages/leaves', 'Leaves')
  assert.deepEqual(await p.eval(async () => { await new Promise(r => setTimeout(r, 300)); return [...document.images].filter(i => !i.naturalWidth).map(i => i.src) }), [])
  await open('#/report', 'About this copy')
  await open('', 'Coming Up')
  if (shots) await p.shot(join(shots, 'simple-dashboard.png'))
  assert.deepEqual(p.errors, [])
  await p.close()
})
