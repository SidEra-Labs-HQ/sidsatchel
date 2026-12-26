// Writes the copy into a folder. The folder is either one you picked, or the browser's own
// private storage (Brave has no folder picker), which is then handed over as a zip.
import { CanvasError } from './canvas.js'

const full = e => e?.name === 'QuotaExceededError' ? Object.assign(new CanvasError('full', 'This computer has run out of space')) : e

export class Store {
  constructor(root) { this.root = root; this.dirs = new Map() }

  dir(path) {
    if (!path) return Promise.resolve(this.root)
    if (!this.dirs.has(path)) {
      const cut = path.lastIndexOf('/')
      const p = this.dir(cut < 0 ? '' : path.slice(0, cut)).then(d => d.getDirectoryHandle(path.slice(cut + 1), { create: true }))
      p.catch(() => this.dirs.delete(path))
      this.dirs.set(path, p)
    }
    return this.dirs.get(path)
  }
  async handle(path, create) {
    const cut = path.lastIndexOf('/')
    try {
      return await (await this.dir(cut < 0 ? '' : path.slice(0, cut))).getFileHandle(path.slice(cut + 1), { create })
    } catch (e) {
      if (create && e instanceof TypeError) throw new CanvasError('name', 'The browser refuses to save a file with this name')
      throw full(e)
    }
  }
  // The real file is only replaced once everything has arrived, so a stop never leaves half a file.
  async save(path, stream, check) {
    const w = await (await this.handle(path, true)).createWritable()
    try {
      await stream.pipeTo(w, { preventClose: true })
      check?.()
      await w.close()
    } catch (e) {
      await w.abort().catch(() => {})
      // Asking for a new file creates an empty one. Do not leave that behind.
      if (await this.size(path) === 0) await this.remove(path).catch(() => {})
      throw full(e)
    }
  }
  write(path, data) { return this.save(path, new Blob([data]).stream()) }
  async file(path) { try { return await (await this.handle(path, false)).getFile() } catch { return null } }
  async remove(path) { const cut = path.lastIndexOf('/'); await (await this.dir(cut < 0 ? '' : path.slice(0, cut))).removeEntry(path.slice(cut + 1)) }
  async text(path) { return (await this.file(path))?.text() ?? null }
  async size(path) { return (await this.file(path))?.size ?? -1 }

  async *all(dir = this.root, base = '') {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'directory') yield* this.all(h, base + name + '/')
      else if (!name.endsWith('.crswap')) yield { path: base + name, file: await h.getFile() }
    }
  }
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
export function crc32(bytes, crc = 0) {
  crc = ~crc
  for (let i = 0; i < bytes.length; i++) crc = TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

// Plain, uncompressed zip files. Splits into parts so that each stays under the 4 GB zip limit.
export async function makeZips(entries, maxPart = 3.5e9) {
  const zips = [], tooBig = []
  let parts, central, offset, count
  const start = () => { parts = []; central = []; offset = 0; count = 0 }
  const finish = () => {
    if (!count) return
    const size = central.reduce((n, p) => n + p.byteLength, 0)
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, count, true); end.setUint16(10, count, true)
    end.setUint32(12, size, true); end.setUint32(16, offset, true)
    zips.push(new Blob([...parts, ...central, end], { type: 'application/zip' }))
  }
  start()
  for await (const { path, file } of entries) {
    if (file.size > 4e9) { tooBig.push(path); continue }
    if (count && (offset + file.size > maxPart || count >= 65000)) { finish(); start() }
    let crc = 0
    for (const r = file.stream().getReader(); ;) { const { done, value } = await r.read(); if (done) break; crc = crc32(value, crc) }
    const name = new TextEncoder().encode(path)
    const common = new DataView(new ArrayBuffer(26))
    common.setUint16(0, 20, true); common.setUint16(2, 0x0800, true); common.setUint16(8, 0x21, true)
    common.setUint32(10, crc, true); common.setUint32(14, file.size, true); common.setUint32(18, file.size, true); common.setUint16(22, name.length, true)
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), common, name, file)
    const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, offset, true)
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), common, tail, name)
    offset += 30 + name.length + file.size
    count++
  }
  finish()
  return { zips, tooBig }
}
