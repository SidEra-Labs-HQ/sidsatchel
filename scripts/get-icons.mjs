// Re-creates extension/viewer/icons.js from the MIT-licensed @instructure/ui-icons package.
import { writeFileSync } from 'node:fs'
const names = 'dashboard courses user calendar-month inbox hamburger mini-arrow-down mini-arrow-right document assignment discussion announcement quiz paperclip link lock folder external-link image pdf download video syllabus gradebook clock home warning module lti info check audio ms-word ms-excel ms-ppt zipped integrations'.split(' ')
const out = {}
for (const n of names) {
  const r = await fetch(`https://unpkg.com/@instructure/ui-icons@11.7.12/svg/Line/${n}.svg`)
  if (!r.ok) { console.log('no icon', n); continue }
  const s = await r.text()
  out[n] = { box: /viewBox="([^"]+)"/.exec(s)[1], svg: s.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').trim() }
}
writeFileSync(new URL('../extension/viewer/icons.js', import.meta.url), '/* Icons: @instructure/ui-icons 11.7.12, MIT licence, (c) Instructure, Inc. See THIRD-PARTY.txt */\nwindow.CO_ICONS = ' + JSON.stringify(out, null, 1) + '\n')
console.log(Object.keys(out).length, 'icons')
