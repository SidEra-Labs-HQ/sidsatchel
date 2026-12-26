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

// One plain, uncompressed zip of any size. Past 4 GB or 65,535 files it uses the Zip64 format,
// which Windows, macOS and 7-Zip all open.
export async function makeZip(entries, big = 0xffffffff, many = 0xffff) {
  const parts = [], central = []
  let offset = 0, count = 0, wide = false
  const extraOf = sizes => {
    const x = new DataView(new ArrayBuffer(sizes.length ? 4 + sizes.length * 8 : 0))
    if (sizes.length) { wide = true; x.setUint16(0, 1, true); x.setUint16(2, sizes.length * 8, true); sizes.forEach((n, i) => x.setBigUint64(4 + i * 8, BigInt(n), true)) }
    return x
  }
  for await (const { path, file } of entries) {
    let crc = 0
    for (const r = file.stream().getReader(); ;) { const { done, value } = await r.read(); if (done) break; crc = crc32(value, crc) }
    const name = new TextEncoder().encode(path)
    const huge = file.size >= big, far = offset >= big, short = huge ? 0xffffffff : file.size, sizes = huge ? [file.size, file.size] : []
    const here = extraOf(sizes), there = extraOf(far ? [...sizes, offset] : sizes)
    const common = extra => {
      const c = new DataView(new ArrayBuffer(26))
      c.setUint16(0, extra.byteLength ? 45 : 20, true); c.setUint16(2, 0x0800, true); c.setUint16(8, 0x21, true)
      c.setUint32(10, crc, true); c.setUint32(14, short, true); c.setUint32(18, short, true); c.setUint16(22, name.length, true); c.setUint16(24, extra.byteLength, true)
      return c
    }
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), common(here), name, here, file)
    const tail = new DataView(new ArrayBuffer(14)); tail.setUint32(10, far ? 0xffffffff : offset, true)
    central.push(Uint8Array.of(0x50, 0x4b, 1, 2, there.byteLength ? 45 : 20, 0), common(there), tail, name, there)
    offset += 30 + name.length + here.byteLength + file.size
    count++
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0), more = []
  if (offset >= big || count >= many) wide = true
  if (wide) {
    const z = new DataView(new ArrayBuffer(76))
    z.setUint32(0, 0x06064b50, true); z.setBigUint64(4, 44n, true); z.setUint16(12, 45, true); z.setUint16(14, 45, true)
    z.setBigUint64(24, BigInt(count), true); z.setBigUint64(32, BigInt(count), true); z.setBigUint64(40, BigInt(size), true); z.setBigUint64(48, BigInt(offset), true)
    z.setUint32(56, 0x07064b50, true); z.setBigUint64(64, BigInt(offset + size), true); z.setUint32(72, 1, true)
    more.push(z)
  }
  const end = new DataView(new ArrayBuffer(22)), n = wide ? 0xffff : count
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, n, true); end.setUint16(10, n, true)
  end.setUint32(12, size, true); end.setUint32(16, wide ? 0xffffffff : offset, true)
  return new Blob([...parts, ...central, ...more, end], { type: 'application/zip' })
}

// Wraps a file's bytes in a tiny script, one character per byte, so an offline page can read them back.
export function asScript(id, blob) {
  const codes = []
  for (const [k, v] of [[0, '\\x00'], [10, '\\n'], [13, '\\r'], [34, '\\"'], [92, '\\\\']]) codes[k] = new TextEncoder().encode(v)
  const text = t => new TextEncoder().encode(t)
  return blob.stream().pipeThrough(new TransformStream({
    start(c) { c.enqueue(text(`CANVAS_SAVE("${id}","`)) },
    transform(chunk, c) {
      let from = 0
      const parts = []
      for (let i = 0; i < chunk.length; i++) { const e = codes[chunk[i]]; if (e) { parts.push(chunk.subarray(from, i), e); from = i + 1 } }
      parts.push(chunk.subarray(from))
      const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
      let at = 0
      for (const p of parts) { out.set(p, at); at += p.length }
      c.enqueue(out)
    },
    flush(c) { c.enqueue(text('")\n')) }
  }))
}
