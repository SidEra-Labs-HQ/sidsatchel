import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fake, out, shots, copy, unzip, offline } from './helper.mjs'

test('first copy', { timeout: 100000 }, async () => { assert.match((await copy({ pick: ['1001', '1002'] })).msg, /Done/) })
test('a second run only fetches what changed, and keeps old parts if Canvas fails', { timeout: 200000 }, async () => {
  fake.log.gets.length = 0; fake.log.opened.length = 0
  fake.ctl.extraPage = true
  fake.ctl.lessonText = 'Plants also need water.'
  fake.ctl.failSection = '/quizzes'
  const r = await copy({ pick: ['1001'] })
  assert.match(r.msg, /Done/)
  assert.ok(!fake.log.gets.some(g => /\/files\/501\/download/.test(g)), 'unchanged file not fetched again')
  assert.ok(fake.log.opened.includes('/courses/1001/pages/leaves') && fake.log.opened.includes('/courses/1001/pages/newest'))
  assert.ok(!fake.log.opened.includes('/courses/1001/pages/topic-1'), 'unchanged page not opened again')
  assert.match(r.issues.join('\n'), /Quizzes.*earlier copy was kept/)
  unzip()
  assert.ok(readdirSync(join(out, 'pages')).some(f => f.startsWith('courses-1002-modules')), 'the other course is still there')
  assert.match(readFileSync(join(out, 'pages', readdirSync(join(out, 'pages')).find(f => f.startsWith('courses-1001-pages-leaves'))), 'utf8'), /also need water/)
  fake.ctl.failSection = null
})
