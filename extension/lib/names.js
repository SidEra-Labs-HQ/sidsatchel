// Makes file and folder names that Windows and the browser accept.
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i
const BLOCKED = /\.(lnk|url|scf|local|library-ms|search-ms|settingcontent-ms|desktop|crswap)$/i

export function cleanName(name, max = 80) {
  let s = String(name ?? '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_').replace(/\s+/g, ' ').replace(/^[\s.~]+|[\s.]+$/g, '')
  if (!s) s = 'file'
  if (RESERVED.test(s)) s = '_' + s
  if (BLOCKED.test(s) || /^desktop\.ini$/i.test(s)) s += '.txt'
  if (s.length > max) {
    const dot = s.lastIndexOf('.')
    const ext = dot > 0 && s.length - dot <= 10 ? s.slice(dot) : ''
    // Array.from keeps emoji whole when cutting.
    let head = s.slice(0, max - ext.length)
    if (/[\ud800-\udbff]$/.test(head)) head = head.slice(0, -1)
    s = head.replace(/[\s.]+$/, '') + ext
  }
  return s
}

// Picks a path nobody else uses. Windows treats "A.pdf" and "a.pdf" as the same file.
export function freePath(folder, name, id, used, maxPath = 150) {
  let dir = folder.map(f => cleanName(f, 50)).join('/')
  let file = cleanName(name)
  if ((dir + '/' + file).length > maxPath) { dir = folder[0] + '/' + folder[1] + '/_long names'; file = cleanName(name, 60) }
  let path = dir + '/' + file
  if (used.has(path.toLowerCase())) {
    const dot = file.lastIndexOf('.')
    const i = dot > 0 ? dot : file.length
    path = `${dir}/${file.slice(0, i)} (${id})${file.slice(i)}`
  }
  used.add(path.toLowerCase())
  return path
}
