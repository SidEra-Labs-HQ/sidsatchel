import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanName, freePath } from '../extension/lib/names.js'
import { crc32, makeZips } from '../extension/lib/store.js'
import { Pool } from '../extension/lib/canvas.js'
import '../extension/viewer/links.js'
const { parse, normId, pageKey } = globalThis.COLinks
const O = 'https://school.example'

test('file names are safe on Windows', () => {
  assert.equal(cleanName('a/b:c*?.pdf'), 'a_b_c__.pdf')
  assert.equal(cleanName('CON.txt'), '_CON.txt')
  assert.equal(cleanName('../../evil.exe'), '_.._evil.exe')
  assert.equal(cleanName('name. '), 'name')
  assert.equal(cleanName(''), 'file')
  assert.equal(cleanName('link.url'), 'link.url.txt')
  assert.equal(cleanName('x\u202Efdp.exe'), 'xfdp.exe')
  const long = cleanName('x'.repeat(300) + '.docx')
  assert.ok(long.length <= 80 && long.endsWith('.docx'))
})
test('two files never share a path', () => {
  const used = new Set()
  const a = freePath(['courses', 'A', 'Files'], 'Notes.txt', 1, used), b = freePath(['courses', 'A', 'Files'], 'notes.TXT', 2, used)
  assert.notEqual(a.toLowerCase(), b.toLowerCase())
  assert.ok(freePath(['courses', 'A', ...Array(9).fill('deep folder name')], 'f.pdf', 3, used).length <= 150)
})
test('links are understood', () => {
  assert.equal(normId('10000~123'), '100000000000000123')
  const k = (u, c) => { const l = parse(u, O, c); return l && [l.kind, l.course, l.id].join(' ') }
  assert.equal(k('/courses/1/pages/My-Page'), 'page 1 my-page')
  assert.equal(k(O + '/courses/1/files/22/download?verifier=x'), 'file 1 22')
  assert.equal(k('/users/3/files/9/preview'), 'file  9')
  assert.equal(k('/courses/1/assignments/syllabus'), 'syllabus 1 ')
  assert.equal(k('/courses/1/modules/items/5'), 'item 1 5')
  assert.equal(k('/media_objects_iframe/m-ab?type=video'), 'media  m-ab')
  assert.equal(k('/courses/1/external_tools/retrieve?url=x'), 'tool 1 ')
  assert.equal(k('https://other.example/courses/1/pages/x'), null)
  assert.equal(k('javascript:alert(1)'), null)
})
test('each page has one name', () => {
  assert.equal(pageKey(O + '/courses/1/pages/A?module_item_id=4#x', O), '/courses/1/pages/a')
  assert.equal(pageKey(O + '/courses/1/wiki/A', O), '/courses/1/pages/a')
  assert.equal(pageKey(O + '/dashboard', O), '/')
  assert.equal(pageKey(O + '/courses/1/users?page=2', O), '/courses/1/users?page=2')
  assert.equal(pageKey('https://else.example/', O), null)
})
test('checksums and the job limit work', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  const p = new Pool(3); let now = 0, most = 0
  await Promise.all(Array.from({ length: 20 }, () => p.run(async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 2)); now-- })))
  assert.equal(most, 3)
})

test('big files get their own Zip64 zip that Windows can open', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sidsatchel-zip-'))
  try {
    const body = 'x'.repeat(5000), all = [['a.txt', 'small'], ['big/huge file é.bin', body], ['b.txt', 'last']].map(([path, b]) => ({ path, file: new Blob([b]) }))
    // Pretends 4 GB is 4000 bytes, so the test stays quick.
    const zips = await makeZips(all, 3500, 4000)
    assert.equal(zips.length, 3)
    for (const [i, z] of zips.entries()) {
      writeFileSync(join(dir, i + '.zip'), Buffer.from(await z.arrayBuffer()))
      execFileSync('powershell', ['-NoProfile', '-Command', `$ErrorActionPreference='Stop'; Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory('${join(dir, i + '.zip')}', '${join(dir, 'out' + i)}')`])
    }
    assert.equal(readFileSync(join(dir, 'out1/big/huge file é.bin'), 'utf8'), body)
    assert.equal(readFileSync(join(dir, 'out0/a.txt'), 'utf8'), 'small')
    assert.equal(readFileSync(join(dir, 'out2/b.txt'), 'utf8'), 'last')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
