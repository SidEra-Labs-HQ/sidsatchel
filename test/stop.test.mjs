import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fake, out, shots, copy, unzip, offline } from './helper.mjs'

test('stopping part way keeps a usable copy, and running again finishes it', { timeout: 250000 }, async () => {
  fake.ctl.slowFiles = 400
  const r = await copy({ pick: ['1001'], options: { again: true }, during: async p => { await p.until(() => +(/^(\d+) of/.exec(document.getElementById('now').textContent)?.[1] || 0) >= 6, 90000); await p.eval(() => document.getElementById('stop').click()) } })
  assert.match(r.msg, /Stopped/)
  unzip()
  assert.ok(existsSync(join(out, 'index.html')))
  fake.ctl.slowFiles = 0
  const again = await copy({ pick: ['1001'], options: { unviewed: true } })
  assert.match(again.msg, /Done/)
  assert.ok(fake.log.opened.includes('/courses/1001/pages/must-read'), 'opened once you agree')
  assert.deepEqual(fake.log.writes, [])
})
