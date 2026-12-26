import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { fake, out, shots, copy, unzip, offline } from './helper.mjs'

test('being signed out stops cleanly with a clear message', { timeout: 90000 }, async () => {
  const r = await copy({ pick: ['1001'], options: { again: true }, during: async p => { await p.until(() => !document.getElementById('work').hidden); await new Promise(r => setTimeout(r, 3000)); fake.ctl.signedIn = false } })
  assert.match(r.msg, /signed you out/)
  assert.match(unzip()[0], /^Canvas Offline \d{4}-\d\d-\d\d\.zip$/)
  fake.ctl.signedIn = true
})
