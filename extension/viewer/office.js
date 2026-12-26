/* Shows Word, Excel and PowerPoint files inside the saved copy. A simple reader made for this project:
   it needs no internet and no other program. The original file is never changed. */
(function () {
  'use strict'
  // ---- Small tools ----
  const make = (tag, css, ...kids) => { const e = document.createElement(tag); if (css) e.style.cssText = css; e.append(...kids.filter(k => k != null)); return e }
  const kids = (el, name) => el ? [...el.children].filter(c => !name || c.localName === name) : []
  const kid = (el, ...path) => { for (const n of path) { if (!el) return null; el = [...el.children].find(c => c.localName === n) || null } return el }
  const deep = (el, name) => el ? [...el.getElementsByTagNameNS('*', name)] : []
  const at = (el, name) => { if (el) for (const a of el.attributes) if (a.localName === name) return a.value; return null }
  // r:id, not the plain id next to it.
  const linkId = el => [...el.attributes].find(a => a.localName === 'id' && a.prefix)?.value
  const val = (el, ...path) => at(path.length ? kid(el, ...path) : el, 'val')
  const on = el => !!el && !['0', 'false', 'off', 'none'].includes(at(el, 'val') || '')
  const num = (x, d = 0) => { const n = parseFloat(x); return Number.isFinite(n) ? n : d }
  const safe = u => /^(https?|mailto):/i.test(u || '') ? u : null
  const css = o => Object.entries(o).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}:${v}`).join(';')
  const font = f => f && !/^\+/.test(f) ? `"${f.replace(/["\\;]/g, '')}",Calibri,Carlito,Arial,sans-serif` : null

  // These files are zips of XML.
  function open(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map()
    let e = bytes.length - 22
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--
    if (e < 0) throw new Error('Not an Office file')
    for (let i = v.getUint16(e + 10, true), p = v.getUint32(e + 16, true); i--;) {
      const n = v.getUint16(p + 28, true)
      files.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + n)), { how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) })
      p += 46 + n + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
    }
    const pics = new Map()
    const zip = {
      has: n => files.has(n),
      async bytes(n) {
        const f = files.get(n)
        if (!f) return null
        const from = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true), raw = bytes.subarray(from, from + f.size)
        return f.how ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : raw
      },
      async xml(n) { const b = await zip.bytes(n); return b && new DOMParser().parseFromString(new TextDecoder().decode(b), 'text/xml').documentElement },
      // What a part points to: id -> { type, target }
      async rels(n) {
        const cut = n.lastIndexOf('/'), out = {}
        for (const r of kids(await zip.xml(n.slice(0, cut + 1) + '_rels/' + n.slice(cut + 1) + '.rels'))) {
          const t = at(r, 'Target') || '', far = at(r, 'TargetMode') === 'External'
          out[at(r, 'Id')] = { type: (at(r, 'Type') || '').split('/').pop(), target: far ? t : new URL(t, 'http://x/' + n).pathname.slice(1).replace(/%20/g, ' ') }
        }
        return out
      },
      async picture(n) {
        const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp', wmf: 'image/svg+xml' }[(n || '').split('.').pop().toLowerCase()]
        if (!type) return null
        if (!files.has(n)) return null
        if (!pics.has(n)) pics.set(n, zip.bytes(n).then(b => b && /\.wmf$/i.test(n) ? wmf(b) : b).then(b => b && URL.createObjectURL(new Blob([b], { type }))).catch(() => null))
        return pics.get(n)
      },
      close() { for (const p of pics.values()) p.then(u => u && URL.revokeObjectURL(u)) }
    }
    return zip
  }

  // Old Windows clip art (WMF), redrawn as SVG. Shapes, lines and pictures only.
  function wmf(b) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength), placed = v.getUint32(0, true) === 0x9ac6cdd7, out = [], things = [], saved = []
    let p = placed ? 22 : 0, org = placed ? [v.getInt16(6, true), v.getInt16(8, true)] : [0, 0], ext = placed ? [v.getInt16(10, true) - org[0], v.getInt16(12, true) - org[1]] : [1000, 1000], pen = null, brush = null, rule = 'evenodd', here = [0, 0]
    const ink = q => `rgb(${v.getUint8(q)},${v.getUint8(q + 1)},${v.getUint8(q + 2)})`, i16 = q => v.getInt16(q, true), keep = o => { let i = things.findIndex(x => !x); if (i < 0) i = things.length; things[i] = o }
    const look = open => `fill="${open || !brush ? 'none' : brush}" fill-rule="${rule}" stroke="${pen ? pen.c : 'none'}" stroke-width="${pen ? Math.max(pen.w, Math.abs(ext[0]) / 500) : 0}"`
    const run = (q, n) => Array.from({ length: n }, (_, i) => i16(q + i * 4) + ' ' + i16(q + i * 4 + 2)).join('L')
    p += 18
    while (p + 6 <= b.length) {
      const size = v.getUint32(p, true) * 2, fn = v.getUint16(p + 4, true), q = p + 6
      if (size < 6 || !fn || p + size > b.length) break
      switch (fn) {
        case 0x020b: org = [i16(q + 2), i16(q)]; break
        case 0x020c: ext = [i16(q + 2), i16(q)]; break
        case 0x0106: rule = i16(q) === 2 ? 'nonzero' : 'evenodd'; break
        case 0x02fa: keep({ pen: (i16(q) & 15) === 5 ? null : { w: i16(q + 2), c: ink(q + 6) } }); break
        case 0x02fc: keep({ brush: i16(q) === 1 ? null : ink(q + 2) }); break
        case 0x02fb: case 0x01f9: case 0x0142: case 0x00f7: case 0x06ff: keep({}); break
        case 0x012d: { const o = things[v.getUint16(q, true)] || {}; if ('pen' in o) pen = o.pen; if ('brush' in o) brush = o.brush; break }
        case 0x01f0: things[v.getUint16(q, true)] = null; break
        case 0x001e: saved.push([pen, brush, rule, org, ext]); break
        case 0x0127: if (saved.length) [pen, brush, rule, org, ext] = saved.pop(); break
        case 0x0214: here = [i16(q + 2), i16(q)]; break
        case 0x0213: { const to = [i16(q + 2), i16(q)]; out.push(`<path d="M${here.join(' ')}L${to.join(' ')}" ${look(true)}/>`); here = to; break }
        case 0x0324: out.push(`<path d="M${run(q + 2, i16(q))}Z" ${look()}/>`); break
        case 0x0325: out.push(`<path d="M${run(q + 2, i16(q))}" ${look(true)}/>`); break
        case 0x0538: { const n = i16(q); let d = '', at = q + 2 + n * 2; for (let i = 0; i < n; i++) { const k = i16(q + 2 + i * 2); d += `M${run(at, k)}Z`; at += k * 4 } out.push(`<path d="${d}" ${look()}/>`); break }
        case 0x041b: case 0x0418: { const [y2, x2, y, x] = [0, 2, 4, 6].map(k => i16(q + k)); out.push(fn === 0x041b ? `<rect x="${Math.min(x, x2)}" y="${Math.min(y, y2)}" width="${Math.abs(x2 - x)}" height="${Math.abs(y2 - y)}" ${look()}/>` : `<ellipse cx="${(x + x2) / 2}" cy="${(y + y2) / 2}" rx="${Math.abs(x2 - x) / 2}" ry="${Math.abs(y2 - y) / 2}" ${look()}/>`); break }
        case 0x0f43: case 0x0b41: {
          const o = q + (fn === 0x0f43 ? 6 : 4), [h, w, y, x] = [8, 10, 12, 14].map(k => i16(o + k)), dib = b.subarray(o + 16, p + size)
          if (dib.length < 40 || !w || !h) break
          const d = new DataView(dib.buffer, dib.byteOffset), bits = d.getUint16(14, true), used = d.getUint32(32, true) || (bits <= 8 ? 1 << bits : 0), bmp = new Uint8Array(14 + dib.length), m = new DataView(bmp.buffer)
          m.setUint16(0, 0x4d42, true); m.setUint32(2, bmp.length, true); m.setUint32(10, 14 + d.getUint32(0, true) + used * 4 + (d.getUint32(16, true) === 3 ? 12 : 0), true); bmp.set(dib, 14)
          let t = ''; for (let i = 0; i < bmp.length; i += 8192) t += String.fromCharCode(...bmp.subarray(i, i + 8192))
          out.push(`<image x="${x}" y="${y}" width="${Math.abs(w)}" height="${Math.abs(h)}" preserveAspectRatio="none" href="data:image/bmp;base64,${btoa(t)}"/>`)
        }
      }
      p += size
    }
    if (!out.length) return null
    const [w, h] = ext.map(Math.abs)
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${Math.min(org[0], org[0] + ext[0])} ${Math.min(org[1], org[1] + ext[1])} ${w} ${h}" preserveAspectRatio="none">${ext[1] < 0 ? `<g transform="translate(0 ${2 * org[1] + ext[1]}) scale(1 -1)">` : '<g>'}${out.join('')}</g></svg>`
  }

  // ---- Colours ----
  const THEME = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' }
  async function theme(zip, n) {
    const x = n && await zip.xml(n), out = { ...THEME }, s = deep(x, 'clrScheme')[0]
    for (const c of kids(s)) { const e = c.firstElementChild; out[c.localName] = at(e, 'lastClr') || at(e, 'val') || out[c.localName] }
    const f = deep(x, 'fontScheme')[0]
    out.major = at(kid(f, 'majorFont', 'latin'), 'typeface'); out.minor = at(kid(f, 'minorFont', 'latin'), 'typeface')
    return out
  }
  const rgb = h => [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) || 0)
  // Lighter or darker, the way Office does it.
  function light(c, mul, add) {
    const [r, g, b] = c.map(x => x / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo
    let l = (hi + lo) / 2
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
    l = Math.min(1, Math.max(0, l * mul + add))
    const f = n => { const k = (n + h * 2) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) }
    return [f(0), f(8), f(4)]
  }
  const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', orange: 'FFA500' }
  function colour(box, t, own) {
    const c = box && [...box.children].find(e => /Clr$/.test(e.localName))
    if (!c) return null
    const v = at(c, 'val')
    let hex = c.localName === 'srgbClr' ? v : c.localName === 'sysClr' ? at(c, 'lastClr') || '000000' : c.localName === 'prstClr' ? PRESET[v] || '000000' : v === 'phClr' ? own : t[(t.map && t.map[v]) || ({ tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' })[v] || v]
    if (!hex) return null
    let p = /^#?[0-9a-f]{6}$/i.test(hex) ? rgb(hex.replace('#', '')) : (hex.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number), a = 1
    for (const m of c.children) {
      const n = num(at(m, 'val')) / 100000
      if (m.localName === 'lumMod') p = light(p, n, 0)
      else if (m.localName === 'lumOff') p = light(p, 1, n)
      else if (m.localName === 'shade') p = p.map(x => x * n)
      else if (m.localName === 'tint') p = p.map(x => 255 - (255 - x) * n)
      else if (m.localName === 'alpha') a = n
    }
    return `rgb(${p.map(Math.round).join(' ')}${a < 1 ? ' / ' + a : ''})`
  }

  // ---- Equations, drawn with the browser's own maths ----
  const MATH = 'http://www.w3.org/1998/Math/MathML'
  function math(el) {
    const m = (tag, ...k) => { const e = document.createElementNS(MATH, tag); e.append(...k); return e }
    const row = e => m('mrow', ...(e ? [...e.children].flatMap(one) : []))
    const part = (e, n) => row(kid(e, n))
    function one(e) {
      switch (e.localName) {
        case 'r': return (deep(e, 't').map(t => t.textContent).join('').match(/[\d.]+|[a-z]+|\s+|[^]/gi) || []).map(t => m(/^[\d.]+$/.test(t) ? 'mn' : /^[a-z\u0370-\u03ff]+$/i.test(t) ? 'mi' : /^\s+$/.test(t) ? 'mtext' : 'mo', t.replace(/\s/g, '\u00a0')))
        case 'f': return [m('mfrac', part(e, 'num'), part(e, 'den'))]
        case 'sSup': return [m('msup', part(e, 'e'), part(e, 'sup'))]
        case 'sSub': return [m('msub', part(e, 'e'), part(e, 'sub'))]
        case 'sSubSup': return [m('msubsup', part(e, 'e'), part(e, 'sub'), part(e, 'sup'))]
        case 'rad': return [kid(e, 'deg')?.children.length && !on(kid(e, 'radPr', 'degHide')) ? m('mroot', part(e, 'e'), part(e, 'deg')) : m('msqrt', part(e, 'e'))]
        case 'd': return [m('mrow', m('mo', val(e, 'dPr', 'begChr') ?? '('), ...kids(e, 'e').flatMap((x, i) => i ? [m('mo', val(e, 'dPr', 'sepChr') ?? '|'), row(x)] : [row(x)]), m('mo', val(e, 'dPr', 'endChr') ?? ')'))]
        case 'nary': return [m('munderover', m('mo', val(e, 'naryPr', 'chr') || '\u222b'), part(e, 'sub'), part(e, 'sup')), part(e, 'e')]
        case 'limLow': return [m('munder', part(e, 'e'), part(e, 'lim'))]
        case 'limUpp': return [m('mover', part(e, 'e'), part(e, 'lim'))]
        case 'acc': return [m('mover', part(e, 'e'), m('mo', val(e, 'accPr', 'chr') || '^'))]
        case 'bar': return [m('mover', part(e, 'e'), m('mo', '\u00af'))]
        case 'func': return [part(e, 'fName'), part(e, 'e')]
        case 'm': return [m('mtable', ...kids(e, 'mr').map(r => m('mtr', ...kids(r, 'e').map(c => m('mtd', row(c))))))]
        case 'eqArr': return [m('mtable', ...kids(e, 'e').map(r => m('mtr', m('mtd', row(r)))))]
        default: return /Pr$/.test(e.localName) ? [] : [...e.children].flatMap(one)
      }
    }
    return m('math', row(el))
  }

  // ---- Word ----
  const PT = x => num(x) / 20 + 'pt'
  const HIGH = { yellow: '#ff0', green: '#0f0', cyan: '#0ff', magenta: '#f0f', blue: '#00f', red: '#f00', darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000', darkYellow: '#808000', darkGray: '#808080', lightGray: '#c0c0c0', black: '#000' }
  const roman = n => [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v } return s }, '')
  const letter = n => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.ceil(n / 26))
  const count = (n, how) => ({ lowerLetter: letter(n), upperLetter: letter(n).toUpperCase(), lowerRoman: roman(n), upperRoman: roman(n).toUpperCase(), decimalZero: String(n).padStart(2, '0'), none: '', alphaLcPeriod: letter(n), alphaUcPeriod: letter(n).toUpperCase(), romanLcPeriod: roman(n), romanUcPeriod: roman(n).toUpperCase() })[how] ?? String(n)
  const BULLET = { '\uf0b7': '\u2022', '\uf0a7': '\u25aa', '\uf0d8': '\u27a2', '\uf0fc': '\u2713', '\uf076': '\u2756', '\uf0a8': '\u25a1', '\uf0b2': '\u25a1', '\uf06f': '\u25a1', o: '\u25cb', '\u00a7': '\u25aa', '\u00b7': '\u2022', '\u00d8': '\u27a2', '\u00fc': '\u2713' }
  const bullet = s => BULLET[s] || (/^[\uf000-\uf0ff]$/.test(s) ? '\u2022' : s)

  async function word(zip) {
    const main = 'word/document.xml'
    const doc = await zip.xml(main), rels = await zip.rels(main)
    const part = async type => { const r = Object.values(rels).find(r => r.type === type); return r && zip.xml(r.target) }
    const [styles, numbering] = [await part('styles'), await part('numbering')]
    const t = await theme(zip, Object.values(rels).find(r => r.type === 'theme')?.target)
    const byId = new Map(kids(styles, 'style').map(s => [at(s, 'styleId'), s]))
    const usual = kids(styles, 'style').find(s => at(s, 'type') === 'paragraph' && at(s, 'default') === '1')
    const chain = id => { const out = []; for (let s = byId.get(id), n = 0; s && n < 20; s = byId.get(val(s, 'basedOn')), n++) out.unshift(s); return out }

    const colourOf = c => c && (at(c, 'themeColor') && t[({ text1: 'dk1', background1: 'lt1', text2: 'dk2', background2: 'lt2', hyperlink: 'hlink', dark1: 'dk1', light1: 'lt1' })[at(c, 'themeColor')] || at(c, 'themeColor')] && !/^[0-9a-f]{6}$/i.test(at(c, 'val') || '') ? '#' + t[at(c, 'themeColor')] : /^[0-9a-f]{6}$/i.test(at(c, 'val') || '') ? '#' + at(c, 'val') : null)
    const fill = s => { const f = at(s, 'fill'); return /^[0-9a-f]{6}$/i.test(f || '') ? '#' + f : null }
    const line = b => b && !['nil', 'none'].includes(at(b, 'val')) ? `${Math.max(.75, num(at(b, 'sz'), 4) / 8)}pt ${at(b, 'val') === 'double' ? 'double' : /dash|dot/i.test(at(b, 'val')) ? 'dashed' : 'solid'} ${/^[0-9a-f]{6}$/i.test(at(b, 'color') || '') ? '#' + at(b, 'color') : '#000'}` : b ? 'none' : null
    function runCss(o, r) {
      for (const e of kids(r)) switch (e.localName) {
        case 'b': o['font-weight'] = on(e) ? 'bold' : 'normal'; break
        case 'i': o['font-style'] = on(e) ? 'italic' : 'normal'; break
        case 'u': o['text-decoration-line'] = on(e) ? 'underline' : 'none'; break
        case 'strike': case 'dstrike': if (on(e)) o['text-decoration-line'] = 'line-through'; break
        case 'color': o.color = colourOf(e) || (at(e, 'val') === 'auto' ? 'inherit' : o.color); break
        case 'sz': o['font-size'] = num(at(e, 'val')) / 2 + 'pt'; break
        case 'rFonts': { const a = at(e, 'asciiTheme'); o['font-family'] = font(at(e, 'ascii') || (a && (/^major/.test(a) ? t.major : t.minor))) || o['font-family']; break }
        case 'highlight': o['background-color'] = HIGH[at(e, 'val')]; break
        case 'shd': o['background-color'] = fill(e) || o['background-color']; break
        case 'vertAlign': { const v = at(e, 'val'); o['vertical-align'] = v === 'superscript' ? 'super' : v === 'subscript' ? 'sub' : null; if (o['vertical-align']) o.zoom = .7; break }
        case 'caps': if (on(e)) o['text-transform'] = 'uppercase'; break
        case 'smallCaps': if (on(e)) o['font-variant'] = 'small-caps'; break
        case 'vanish': if (on(e)) o.display = 'none'; break
      }
      return o
    }
    function paraCss(o, p) {
      for (const e of kids(p)) switch (e.localName) {
        case 'jc': o['text-align'] = ({ center: 'center', right: 'right', end: 'right', both: 'justify' })[at(e, 'val')] || 'left'; break
        case 'spacing':
          if (at(e, 'before') != null) o['margin-top'] = PT(at(e, 'before'))
          if (at(e, 'after') != null) o['margin-bottom'] = PT(at(e, 'after'))
          if (at(e, 'line')) o['line-height'] = (at(e, 'lineRule') || 'auto') === 'auto' ? 1.2 * num(at(e, 'line')) / 240 : PT(at(e, 'line'))
          break
        case 'ind': {
          const l = at(e, 'left') ?? at(e, 'start'), r = at(e, 'right') ?? at(e, 'end')
          if (l != null) o['margin-left'] = PT(l)
          if (r != null) o['margin-right'] = PT(r)
          if (at(e, 'hanging') != null) o['text-indent'] = '-' + PT(at(e, 'hanging')); else if (at(e, 'firstLine') != null) o['text-indent'] = PT(at(e, 'firstLine'))
          break
        }
        case 'shd': o['background-color'] = fill(e) || o['background-color']; break
        case 'pBdr': for (const b of kids(e)) if (['top', 'bottom', 'left', 'right'].includes(b.localName)) { o['border-' + b.localName] = line(b); o['padding-' + b.localName] = num(at(b, 'space')) + 'pt' } break
      }
      return o
    }
    // Lists: number -> its levels, and how far each has counted.
    const lists = new Map(), shapes = new Map(kids(numbering, 'abstractNum').map(a => [at(a, 'abstractNumId'), a])), counted = new Map()
    for (const n of kids(numbering, 'num')) {
      const id = val(n, 'abstractNumId'), a = shapes.get(id), lv = {}
      for (const l of kids(a, 'lvl')) lv[at(l, 'ilvl')] = l
      for (const o of kids(n, 'lvlOverride')) if (kid(o, 'lvl')) lv[at(o, 'ilvl')] = kid(o, 'lvl')
      lists.set(at(n, 'numId'), { key: kids(n, 'lvlOverride').some(o => kid(o, 'startOverride')) ? 'n' + at(n, 'numId') : id, lv })
    }
    function label(np) {
      const list = lists.get(val(np, 'numId')), i = num(val(np, 'ilvl')), l = list?.lv[i]
      if (!l) return null
      const c = counted.get(list.key) || counted.set(list.key, []).get(list.key), start = k => num(val(list.lv[k], 'start'), 1)
      for (let k = 0; k < i; k++) c[k] ??= start(k)
      c[i] = c[i] == null ? start(i) : c[i] + 1
      c.length = i + 1
      const how = val(l, 'numFmt'), text = val(l, 'lvlText') || ''
      return { l, text: how === 'bullet' ? bullet(text) : text.replace(/%(\d)/g, (_, d) => count(c[d - 1] ?? 1, val(list.lv[d - 1], 'numFmt'))) }
    }

    const cannot = what => make('span', 'display:inline-block;border:1px dashed #8B969E;padding:4px 8px;color:#556572;font-size:12px', what + ' that only Office can show')
    // A drawing can hold a picture, a box with text, or a group of both.
    async function picture(e) {
      const group = deep(e, 'wgp')[0] || deep(e, 'wpc')[0]
      const list = group ? [...deep(group, 'wsp'), ...deep(group, 'pic')].filter(x => deep(x, 'blip').length || deep(x, 'txbxContent').length) : []
      if (list.length) { const out = make('span'); for (const x of list) { const d = await one(x, e, true); if (d) out.append(d) } return out }
      return one(e, e)
    }
    async function one(e, all, inGroup) {
      const id = at(deep(e, 'blip')[0], 'embed') || at(deep(e, 'imagedata')[0], 'id'), text = deep(e, 'txbxContent')[0]
      const v = deep(e, 'shape')[0] || deep(e, 'rect')[0], box = inGroup ? deep(e, 'ext').find(x => at(x, 'cx')) : deep(e, 'extent')[0], shape = /width:([\d.]+)pt.*?height:([\d.]+)pt/.exec(at(v, 'style') || '')
      const w = box ? num(at(box, 'cx')) / 9525 : shape ? shape[1] * 4 / 3 : 0, h = box ? num(at(box, 'cy')) / 9525 : shape ? shape[2] * 4 / 3 : 0
      const side = deep(deep(all, 'positionH')[0], 'align')[0]?.textContent, wraps = deep(all, 'wrapSquare')[0] || deep(all, 'wrapTight')[0], float = wraps && !inGroup && (side === 'right' || side === 'left') ? side : null
      let img = null
      if (id) {
        const src = await zip.picture(rels[id]?.target)
        if (src) { img = make('img', css({ background: deep(e, 'pic').length || e.localName === 'pic' ? colour(kid(deep(e, 'spPr')[0], 'solidFill'), t) : null, 'max-width': '100%', width: w ? w + 'px' : null, height: 'auto', 'aspect-ratio': w && h ? `${w}/${h}` : null, 'vertical-align': 'bottom', float, margin: float ? '0 10px 6px' : null })); img.src = src; img.alt = at(deep(all, 'docPr')[0], 'descr') || '' } else if (!text) return cannot('Picture')
      }
      if (!text) return img || (deep(e, 'chart').length || deep(e, 'relIds').length ? cannot('Chart or diagram') : null)
      const pr = deep(e, 'spPr')[0], style = deep(e, 'wsp')[0] ? kid(deep(e, 'wsp')[0], 'style') : kid(e, 'style'), ln = kid(pr, 'ln'), flat = c => /^#[0-9a-f]{6}/i.test(c || '') ? c.slice(0, 7) : /^[a-z]+$/i.test(c || '') ? c : null
      const bg = kid(pr, 'noFill') ? null : colour(kid(pr, 'solidFill'), t) || (style && num(at(kid(style, 'fillRef'), 'idx')) ? colour(kid(style, 'fillRef'), t) : null) || (v && at(v, 'filled') !== 'f' ? flat(at(v, 'fillcolor')) : null)
      const ink = kid(ln, 'noFill') ? null : colour(kid(ln, 'solidFill'), t) || (style && num(at(kid(style, 'lnRef'), 'idx')) ? colour(kid(style, 'lnRef'), t) : null) || (v && at(v, 'stroked') !== 'f' ? '#000' : null)
      const d = make('div', css({ 'box-sizing': 'border-box', 'max-width': '100%', width: w ? w + 'px' : null, 'min-height': h && h < 900 ? h + 'px' : null, display: 'inline-block', 'vertical-align': 'top', border: ink ? '1px solid ' + ink : null, background: bg, color: colour(kid(style, 'fontRef'), t), padding: '4px 9px', 'text-indent': 0, float, margin: float ? '0 10px 6px' : null }))
      d.append(...(img ? [img] : []), ...await blocks(text))
      return d
    }
    async function runs(el, base) {
      const out = []
      for (const e of kids(el)) switch (e.localName) {
        case 'r': {
          const own = kid(e, 'rPr'), o = {}
          for (const s of chain(val(own, 'rStyle'))) runCss(o, kid(s, 'rPr'))
          runCss(o, own)
          const s = make('span', css(o))
          for (const c of kids(e)) switch (c.localName) {
            case 't': s.append(c.textContent); break
            case 'tab': s.append(make('span', 'display:inline-block;min-width:36pt')); break
            case 'br': case 'cr': s.append(make('br')); break
            case 'noBreakHyphen': s.append('\u2011'); break
            case 'sym': s.append(bullet(String.fromCharCode(parseInt(at(c, 'char'), 16) || 32))); break
            case 'drawing': case 'pict': case 'object': s.append(...[await picture(c)].filter(Boolean)); break
            case 'AlternateContent': { const d = kid(c, 'Choice') || kid(c, 'Fallback'); s.append(...[d && await picture(d)].filter(Boolean)); break }
          }
          if (s.childNodes.length) out.push(s)
          break
        }
        case 'hyperlink': {
          const to = safe(rels[at(e, 'id')]?.target), a = make(to ? 'a' : 'span', '', ...await runs(e, base))
          if (to) { a.href = to; a.target = '_blank'; a.rel = 'noopener noreferrer' }
          out.push(a); break
        }
        case 'oMath': out.push(math(e)); break
        case 'oMathPara': out.push(make('div', 'text-align:center;text-indent:0', ...kids(e, 'oMath').map(math))); break
        case 'ins': case 'smartTag': case 'fldSimple': case 'moveTo': case 'dir': case 'bdo': out.push(...await runs(e, base)); break
        case 'sdt': out.push(...await runs(kid(e, 'sdtContent'), base)); break
      }
      return out
    }
    async function paragraph(p) {
      const own = kid(p, 'pPr'), id = val(own, 'pStyle') || at(usual, 'styleId'), all = chain(id)
      const o = { margin: '0', 'min-height': '1.2em' }, r = {}
      runCss(r, kid(styles, 'docDefaults', 'rPrDefault', 'rPr')); paraCss(o, kid(styles, 'docDefaults', 'pPrDefault', 'pPr'))
      let np = null
      const step = pr => { if (kid(pr, 'numPr')) np = kid(pr, 'numPr') }
      for (const s of all) step(kid(s, 'pPr'))
      step(own)
      const mark = np && val(np, 'numId') !== '0' ? label(np) : null
      for (const s of all) { runCss(r, kid(s, 'rPr')); paraCss(o, kid(s, 'pPr')) }
      if (mark) paraCss(o, kid(mark.l, 'pPr'))
      paraCss(o, own)
      if (o['background-color'] == null) delete o['background-color']
      if (r.display) delete r.display
      const d = make('div', css({ ...r, ...o }), ...await runs(p, r))
      if (on(kid(own, 'contextualSpacing')) || all.some(s => on(kid(s, 'pPr', 'contextualSpacing')))) d.dataset.tight = id
      if (mark) {
        const lead = make('span', css({ ...runCss({}, kid(mark.l, 'rPr')), 'font-family': null, display: 'inline-block', 'min-width': (o['text-indent'] || '').startsWith('-') ? o['text-indent'].slice(1) : '18pt', 'text-indent': 0 }), mark.text + '\u00a0')
        d.prepend(lead)
      }
      return d
    }
    async function table(x) {
      const pr = kid(x, 'tblPr'), all = chain(val(pr, 'tblStyle')), edges = {}
      for (const p of [...all.map(s => kid(s, 'tblPr')), pr]) for (const b of kids(kid(p, 'tblBorders'))) edges[b.localName] = line(b)
      const cols = kids(kid(x, 'tblGrid')).map(c => num(at(c, 'w')) / 20), wide = cols.reduce((a, b) => a + b, 0)
      const tb = make('table', css({ 'border-collapse': 'collapse', width: wide ? wide + 'pt' : null, 'max-width': '100%', 'text-indent': 0, margin: val(pr, 'jc') === 'center' ? '0 auto' : null }))
      if (wide) tb.append(make('colgroup', '', ...cols.map(w => make('col', `width:${w / wide * 100}%`))))
      const above = []
      const rows = kids(x).flatMap(e => e.localName === 'tr' ? [e] : e.localName === 'sdt' ? kids(kid(e, 'sdtContent'), 'tr') : [])
      for (const [ri, r] of rows.entries()) {
        const tr = make('tr', css({ height: val(r, 'trPr', 'trHeight') ? PT(val(r, 'trPr', 'trHeight')) : null }))
        const cells = kids(r).flatMap(e => e.localName === 'tc' ? [e] : e.localName === 'sdt' ? kids(kid(e, 'sdtContent'), 'tc') : [])
        let col = num(val(r, 'trPr', 'gridBefore'))
        if (col) { const e = make('td'); e.colSpan = col; tr.append(e) }
        for (const c of cells) {
          const p = kid(c, 'tcPr'), span = num(val(p, 'gridSpan'), 1), merge = kid(p, 'vMerge')
          if (merge && at(merge, 'val') !== 'restart' && above[col]) { above[col].rowSpan++; col += span; continue }
          const b = Object.fromEntries(kids(kid(p, 'tcBorders')).map(e => [e.localName, line(e)]))
          let first = null
          if (ri === 0) for (const s of all) for (const q of kids(s, 'tblStylePr')) if (at(q, 'type') === 'firstRow' && at(kid(pr, 'tblLook'), 'firstRow') !== '0') first = q
          const td = make('td', css({
            'vertical-align': { center: 'middle', bottom: 'bottom' }[val(p, 'vAlign')] || 'top', padding: '0 5.4pt',
            'border-top': b.top ?? (ri ? edges.insideH : edges.top), 'border-bottom': b.bottom ?? (ri < rows.length - 1 ? edges.insideH : edges.bottom),
            'border-left': b.left ?? b.start ?? (col ? edges.insideV : edges.left), 'border-right': b.right ?? b.end ?? (col + span < cols.length ? edges.insideV : edges.right),
            'background-color': fill(kid(p, 'shd')) || fill(kid(first, 'tcPr', 'shd')), ...runCss({}, kid(first, 'rPr'))
          }), ...await blocks(c))
          if (span > 1) td.colSpan = span
          for (let k = 0; k < span; k++) above[col + k] = merge ? td : null
          tr.append(td); col += span
        }
        tb.append(tr)
      }
      return tb
    }
    async function blocks(el) {
      const out = []
      for (const e of kids(el)) {
        if (e.localName === 'p') {
          const d = await paragraph(e), last = out.at(-1)
          if (d.dataset.tight && last?.dataset?.tight === d.dataset.tight) { last.style.marginBottom = 0; d.style.marginTop = 0 }
          out.push(d)
        } else if (e.localName === 'tbl') out.push(await table(e))
        else if (e.localName === 'sdt') out.push(...await blocks(kid(e, 'sdtContent')))
        else if (e.localName === 'ins') out.push(...await blocks(e))
      }
      return out
    }
    const body = kid(doc, 'body')
    if (!body) throw new Error('Empty')
    const page = kid(body, 'sectPr') || deep(body, 'sectPr').at(-1), size = kid(page, 'pgSz'), m = kid(page, 'pgMar')
    const head = make('div')
    {
      const all = kids(page, 'headerReference'), r = all.find(e => at(e, 'type') === 'first' && kid(page, 'titlePg')) || all.find(e => at(e, 'type') === 'default'), n = r && rels[at(r, 'id')]?.target
      if (n) { const old = { ...rels }; Object.assign(rels, await zip.rels(n)); head.append(...await blocks(await zip.xml(n))); for (const k in rels) delete rels[k]; Object.assign(rels, old) }
    }
    return make('div', css({
      'box-sizing': 'border-box', width: PT(at(size, 'w') || 12240), 'max-width': '100%', margin: '20px auto', background: '#fff', color: '#000', 'overflow-wrap': 'break-word', 'box-shadow': '0 1px 6px rgba(0,0,0,.3)', 'min-height': PT(at(size, 'h') || 15840),
      padding: ['top', 'right', 'bottom', 'left'].map(s => PT(Math.abs(num(at(m, s), 1440)))).join(' '), 'font-size': '10pt', 'font-family': font(t.minor) || 'Calibri,Arial,sans-serif', 'line-height': 1.2, 'white-space': 'pre-wrap'
    }), head.textContent.trim() || head.querySelector('img') ? head : null, ...await blocks(body))
  }

  // ---- Excel ----
  const DATES = { 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm', 45: 'mm:ss', 46: 'h:mm:ss', 47: 'mm:ss' }
  const PLAIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 37: '#,##0', 38: '#,##0', 39: '#,##0.00', 40: '#,##0.00', 44: '$#,##0.00', 48: '0.0E+0' }
  const MONTHS = 'January February March April May June July August September October November December'.split(' '), DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
  function show(n, code, y1904) {
    const general = () => String(Math.abs(n) >= 1e11 || (n && Math.abs(n) < 1e-9) ? n.toExponential(5) : +n.toPrecision(11))
    if (!code || /^general$/i.test(code)) return general()
    const parts = code.split(';'), piece = (n < 0 && parts[1]) || (n === 0 && parts[2]) || parts[0]
    const bare = piece.replace(/\[(?!h|m|s)[^\]]*\]/gi, '').replace(/\\(.)/g, '"$1"').replace(/_./g, '').replace(/\*./g, '')
    const codes = bare.replace(/"[^"]*"/g, '')
    if (/[ymdhs]/i.test(codes) && !/[#0]/.test(codes)) {
      const d = new Date(Math.round((n - (y1904 ? 24107 : 25569)) * 86400) * 1000), half = /am\/pm|a\/p/i.test(codes), two = x => String(x).padStart(2, '0')
      if (isNaN(d)) return general()
      let clock = false
      return bare.replace(/"([^"]*)"|\[h+\]|am\/pm|a\/p|y+|m+|d+|h+|s+(\.0+)?/gi, (x, q) => {
        if (q != null) return q
        const k = x.toLowerCase(), l = k.length
        if (k[0] === '[') return Math.floor(n * 24)
        if (k[0] === 'a') return d.getUTCHours() < 12 ? 'AM' : 'PM'
        if (k[0] === 'y') return l > 2 ? d.getUTCFullYear() : two(d.getUTCFullYear() % 100)
        if (k[0] === 'd') return l > 3 ? DAYS[d.getUTCDay()] : l > 2 ? DAYS[d.getUTCDay()].slice(0, 3) : l > 1 ? two(d.getUTCDate()) : d.getUTCDate()
        if (k[0] === 'h') { clock = true; const h = half ? d.getUTCHours() % 12 || 12 : d.getUTCHours(); return l > 1 ? two(h) : h }
        if (k[0] === 's') { clock = false; return two(d.getUTCSeconds()) }
        if (clock || /^m+:s/i.test(codes)) { clock = false; return l > 1 ? two(d.getUTCMinutes()) : d.getUTCMinutes() }
        const mo = d.getUTCMonth(); return l > 3 ? MONTHS[mo] : l > 2 ? MONTHS[mo].slice(0, 3) : l > 1 ? two(mo + 1) : mo + 1
      })
    }
    if (!/[#0?]/.test(codes)) return bare.replace(/"([^"]*)"/g, '$1').replace('@', n) || general()
    if (/e[+-]/i.test(codes)) return n.toExponential((/\.(0+)/.exec(codes) || ['', ''])[1].length).toUpperCase()
    if (/\//.test(codes)) return general()
    const pct = codes.includes('%'), places = /\.([0#?]+)/.exec(codes)?.[1] || ''
    const text = Math.abs(n * (pct ? 100 : 1)).toLocaleString('en-US', { minimumFractionDigits: (places.match(/0/g) || []).length, maximumFractionDigits: places.length, useGrouping: /[#0],[#0]/.test(codes), minimumIntegerDigits: Math.min(20, Math.max(1, (/^[^.]*/.exec(codes)[0].match(/0/g) || []).length)) })
    const out = bare.replace(/"([^"]*)"|[#0?][#0?,.]*/g, (x, q) => q != null ? q : '\u0001').replace('\u0001', text).replace(/\u0001/g, '')
    return (n < 0 && !parts[1] ? '-' : '') + out.trim()
  }
  const colName = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s }
  const spot = r => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(r) || [0, 'A', 1]; return [[...m[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1, m[2] - 1] }
  const ROWS = 2000, COLS = 150

  async function excel(zip) {
    const bookAt = 'xl/workbook.xml', book = await zip.xml(bookAt), rels = await zip.rels(bookAt), find = type => Object.values(rels).find(r => r.type === type)?.target
    const t = await theme(zip, find('theme')), styles = await zip.xml(find('styles') || ''), y1904 = at(kid(book, 'workbookPr'), 'date1904') === '1'
    const pick = c => {
      if (!c) return null
      let h = at(c, 'rgb')?.slice(-6)
      if (at(c, 'theme') != null) h = t[['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'][at(c, 'theme')]]
      if (at(c, 'indexed') != null) h = at(c, 'indexed') < 16 ? ['000000', 'FFFFFF', 'FF0000', '00FF00', '0000FF', 'FFFF00', 'FF00FF', '00FFFF'][at(c, 'indexed') % 8] : null
      if (!h) return null
      const tint = num(at(c, 'tint')), p = tint ? tint < 0 ? light(rgb(h), 1 + tint, 0) : light(rgb(h), 1 - tint, tint) : rgb(h)
      return `rgb(${p.map(Math.round).join(' ')})`
    }
    const face = f => ({ 'font-weight': on(kid(f, 'b')) ? 'bold' : null, 'font-style': on(kid(f, 'i')) ? 'italic' : null, 'text-decoration': on(kid(f, 'u')) ? 'underline' : on(kid(f, 'strike')) ? 'line-through' : null, color: pick(kid(f, 'color')), 'font-size': val(f, 'sz') ? val(f, 'sz') + 'pt' : null, 'font-family': font(val(f, 'name') || val(f, 'rFont')) })
    const formats = Object.fromEntries(kids(kid(styles, 'numFmts')).map(f => [at(f, 'numFmtId'), at(f, 'formatCode')]))
    const fonts = kids(kid(styles, 'fonts')).map(face)
    const fills = kids(kid(styles, 'fills')).map(f => at(kid(f, 'patternFill'), 'patternType') === 'solid' ? pick(kid(f, 'patternFill', 'fgColor')) : null)
    const borders = kids(kid(styles, 'borders')).map(b => Object.fromEntries(kids(b).filter(e => at(e, 'style') && ['left', 'right', 'top', 'bottom'].includes(e.localName)).map(e => ['border-' + e.localName, `${/thick/.test(at(e, 'style')) ? 3 : /medium|double/.test(at(e, 'style')) ? 2 : 1}px ${/double/.test(at(e, 'style')) ? 'double' : /dash|dot/i.test(at(e, 'style')) ? 'dashed' : 'solid'} ${pick(kid(e, 'color')) || '#000'}`])))
    const looks = kids(kid(styles, 'cellXfs')).map(x => {
      const a = kid(x, 'alignment'), id = at(x, 'numFmtId')
      return { code: formats[id] || DATES[id] || PLAIN[id], h: at(a, 'horizontal'), css: { ...fonts[at(x, 'fontId')], 'background-color': fills[at(x, 'fillId')], ...borders[at(x, 'borderId')], 'vertical-align': { top: 'top', center: 'middle' }[at(a, 'vertical')] || 'bottom', 'white-space': at(a, 'wrapText') === '1' ? 'pre-wrap' : 'nowrap', 'padding-left': at(a, 'indent') ? 4 + 9 * num(at(a, 'indent')) + 'px' : null } }
    })
    const rich = si => { const r = kids(si, 'r'); return r.length ? r.map(x => make('span', css(face(kid(x, 'rPr'))), kid(x, 't')?.textContent || '')) : [kid(si, 't')?.textContent || ''] }
    const shared = kids(await zip.xml(find('sharedStrings') || ''), 'si')

    async function sheet(target) {
      const x = await zip.xml(target), far = await zip.rels(target), wrap = make('div')
      const cols = {}, spans = new Map(), hidden = new Set(), links = {}
      for (const c of kids(kid(x, 'cols'))) for (let i = at(c, 'min') - 1; i < Math.min(COLS, at(c, 'max')); i++) cols[i] = at(c, 'hidden') === '1' ? 0 : num(at(c, 'width')) * 7 + 5
      for (const m of kids(kid(x, 'mergeCells'))) {
        const [a, b] = at(m, 'ref').split(':').map(spot)
        spans.set(a.join(), [b[0] - a[0] + 1, b[1] - a[1] + 1])
        for (let r = a[1]; r <= Math.min(b[1], ROWS); r++) for (let c = a[0]; c <= Math.min(b[0], COLS); c++) if (r !== a[1] || c !== a[0]) hidden.add(c + ',' + r)
      }
      for (const h of kids(kid(x, 'hyperlinks'))) links[at(h, 'ref')] = safe(far[at(h, 'id')]?.target)
      const rows = kids(kid(x, 'sheetData')), grid = new Map()
      let wide = 0, tall = 0
      for (const [i, r] of rows.entries()) {
        const n = num(at(r, 'r'), i + 1) - 1, cells = new Map()
        kids(r, 'c').forEach((c, j) => { const k = at(c, 'r') ? spot(at(c, 'r'))[0] : j; cells.set(k, c); if (c.children.length && k < COLS) wide = Math.max(wide, k + 1) })
        grid.set(n, { r, cells })
        if (kids(r, 'c').some(c => c.children.length)) tall = n + 1
      }
      for (const [k, [w, h]] of spans) { const [c, r] = k.split(',').map(Number); if (grid.get(r)?.cells.get(c)?.children.length) { wide = Math.min(COLS, Math.max(wide, c + w)); tall = Math.max(tall, r + h) } }
      if (!tall) return make('p', 'padding:20px', 'This sheet is empty.')
      const usual = num(at(kid(x, 'sheetFormatPr'), 'defaultColWidth'), 8.43) * 7 + 5, w = i => cols[i] ?? usual
      const edge = 'background:#F5F5F5;color:#556572;font:12px Arial,sans-serif;text-align:center;border:1px solid #C7CDD1;position:sticky;', all = Array.from({ length: wide }, (_, i) => i)
      const tb = make('table', `border-collapse:collapse;table-layout:fixed;width:${all.reduce((n, i) => n + w(i), 40)}px;background:#fff;color:#000`,
        make('colgroup', '', make('col', 'width:40px'), ...all.map(i => make('col', w(i) ? `width:${w(i)}px` : 'visibility:collapse'))),
        make('thead', '', make('tr', '', make('th', edge + 'top:0'), ...all.map(i => make('th', edge + 'top:0;z-index:1', colName(i))))))
      const body = make('tbody')
      for (let r = 0; r < Math.min(tall, ROWS); r++) {
        const row = grid.get(r)
        const tr = make('tr', css({ height: (at(row?.r, 'ht') ? num(at(row.r, 'ht')) * 4 / 3 : 20) + 'px', display: at(row?.r, 'hidden') === '1' ? 'none' : null }), make('th', edge + 'left:0', String(r + 1)))
        for (const c of all) {
          if (hidden.has(c + ',' + r)) continue
          const e = row?.cells.get(c), look = looks[at(e, 's') || 0] || { css: {} }, kind = at(e, 't'), v = kid(e, 'v')?.textContent
          let put = [], side = null
          if (kind === 's') put = rich(shared[v])
          else if (kind === 'inlineStr') put = rich(kid(e, 'is'))
          else if (kind === 'b') { put = [v === '1' ? 'TRUE' : 'FALSE']; side = 'center' }
          else if (kind === 'str' || kind === 'e') put = [v || '']
          else if (v != null && v !== '') { put = [show(+v, look.code, y1904)]; side = 'right' }
          const to = links[colName(c) + (r + 1)]
          if (to) { const a = make('a', '', ...put); a.href = to; a.target = '_blank'; a.rel = 'noopener noreferrer'; put = [a] }
          const next = row?.cells.get(c + 1)
          const td = make('td', css({ border: '1px solid #E1E3E5', padding: '0 4px', overflow: look.css['white-space'] === 'pre-wrap' || side || next?.children.length ? 'hidden' : 'visible', ...look.css, 'text-align': { center: 'center', centerContinuous: 'center', right: 'right', left: 'left', justify: 'justify' }[look.h] || side }), ...put)
          const s = spans.get(c + ',' + r)
          if (s) { td.colSpan = Math.min(s[0], wide - c); td.rowSpan = s[1] }
          tr.append(td)
        }
        body.append(tr)
      }
      tb.append(body); wrap.append(tb)
      if (tall > ROWS || wide >= COLS) wrap.append(make('p', 'padding:12px 20px', `This sheet is very big. The first ${ROWS} rows and ${COLS} columns are shown. Press Download for the rest.`))
      return wrap
    }
    const tabs = kids(kid(book, 'sheets')).filter(s => !/hidden/i.test(at(s, 'state') || '') && rels[at(s, 'id')]?.type === 'worksheet')
    if (!tabs.length) throw new Error('No sheets')
    const area = make('div', 'flex:1;min-height:0;overflow:auto;background:#fff'), bar = make('div', 'flex:none;display:flex;gap:2px;overflow-x:auto;background:#E8EAEC;padding:0 8px;border-top:1px solid #C7CDD1')
    bar.setAttribute('role', 'tablist')
    const go = async i => {
      for (const [k, b] of [...bar.children].entries()) { b.setAttribute('aria-selected', k === i); b.style.background = k === i ? '#fff' : 'none'; b.style.fontWeight = k === i ? 'bold' : 'normal' }
      try { area.replaceChildren(await sheet(rels[at(tabs[i], 'id')].target)) } catch { area.replaceChildren(make('p', 'padding:20px', 'This sheet could not be shown. Press Download to open it in Excel.')) }
      area.scrollTo(0, 0)
    }
    tabs.forEach((s, i) => { const b = make('button', 'font:14px Arial,sans-serif;border:0;padding:9px 16px;cursor:pointer;white-space:nowrap;color:#2D3B45', at(s, 'name')); b.setAttribute('role', 'tab'); b.onclick = () => go(i); bar.append(b) })
    await go(0)
    return make('div', 'height:100%;display:flex;flex-direction:column', area, bar)
  }

  // ---- PowerPoint ----
  const PX = x => num(x) / 9525
  async function slides(zip) {
    const at0 = 'ppt/presentation.xml', show0 = await zip.xml(at0), rels0 = await zip.rels(at0)
    const size = kid(show0, 'sldSz'), W = PX(at(size, 'cx') || 9144000), H = PX(at(size, 'cy') || 6858000), cache = new Map()
    const load = n => { if (!cache.has(n)) cache.set(n, (async () => ({ n, x: await zip.xml(n), rels: await zip.rels(n) }))()); return cache.get(n) }
    const next = (p, type) => Object.values(p?.rels || {}).find(r => r.type === type)?.target
    const out = make('div', 'padding:20px 16px;box-sizing:border-box')
    const list = kids(kid(show0, 'sldIdLst')).map(s => rels0[linkId(s)]?.target).filter(Boolean)
    let shown = 0
    for (const n of list) {
      const slide = await load(n)
      if (at(slide.x, 'show') === '0') continue
      shown++
      const layout = await load(next(slide, 'slideLayout')), master = await load(next(layout, 'slideMaster')), t = { ...await theme(zip, next(master, 'theme')), map: {} }
      for (const a of kid(master.x, 'clrMap')?.attributes || []) t.map[a.localName] = a.value
      const paint = async (box, part, own) => {
        if (!box) return null
        const f = [...box.children].find(e => ['solidFill', 'gradFill', 'blipFill', 'noFill', 'pattFill'].includes(e.localName))
        if (!f) return null
        if (f.localName === 'solidFill') return colour(f, t, own)
        if (f.localName === 'pattFill') return colour(kid(f, 'fgClr'), t, own)
        if (f.localName === 'noFill') return 'none'
        if (f.localName === 'gradFill') { const s = kids(kid(f, 'gsLst')).map(g => [num(at(g, 'pos')) / 1000, colour(g, t, own)]).sort((a, b) => a[0] - b[0]); return s.length ? `linear-gradient(${num(at(kid(f, 'lin'), 'ang')) / 60000 + 90}deg,${s.map(([p, c]) => `${c} ${p}%`).join()})` : null }
        const src = await zip.picture(part.rels[at(kid(f, 'blip'), 'embed')]?.target)
        return src ? `url("${src}") center/100% 100% no-repeat` : null
      }
      const kind = e => kid(kids(e).find(c => /^nv/.test(c.localName)), 'nvPr', 'ph')
      // The same box on the layout or master, which holds its place and text style.
      const same = (part, ph) => {
        if (!ph) return null
        const all = deep(part.x, 'sp').filter(s => kind(s)), type = at(ph, 'type') || 'body', idx = at(ph, 'idx')
        const like = a => a === 'ctrTitle' ? 'title' : a === 'subTitle' || a === 'obj' ? 'body' : a
        return (idx && part !== master && all.find(s => at(kind(s), 'idx') === idx)) || all.find(s => like(at(kind(s), 'type') || 'body') === like(type)) || null
      }
      async function text(body, s, part, chainOf, styleName, base) {
        const area = [], bodyPr = kid(body, 'bodyPr'), scale = num(at(kid(bodyPr, 'normAutofit'), 'fontScale'), 100000) / 100000, less = num(at(kid(bodyPr, 'normAutofit'), 'lnSpcReduction')) / 100000, c = {}
        for (const p of kids(body, 'p')) {
          const pr = kid(p, 'pPr'), lvl = num(at(pr, 'lvl')), key = `lvl${lvl + 1}pPr`
          const from = [kid(show0, 'defaultTextStyle', key), kid(master.x, 'txStyles', styleName, key), ...chainOf.map(e => kid(e, 'txBody', 'lstStyle', key)), kid(body, 'lstStyle', key), pr].filter(Boolean)
          const get = a => from.reduce((v, e) => at(e, a) ?? v, null), sub = (...path) => from.reduce((v, e) => kid(e, ...path) || v, null)
          const look = rp => {
            const o = { 'font-size': '18pt', color: base }
            for (const d of [...from.map(e => kid(e, 'defRPr')), rp].filter(Boolean)) {
              if (at(d, 'sz')) o['font-size'] = at(d, 'sz') / 100 * scale + 'pt'
              if (at(d, 'b')) o['font-weight'] = at(d, 'b') === '1' ? 'bold' : 'normal'
              if (at(d, 'i')) o['font-style'] = at(d, 'i') === '1' ? 'italic' : 'normal'
              if (at(d, 'u')) o['text-decoration'] = at(d, 'u') === 'none' ? 'none' : 'underline'
              if (at(d, 'cap') === 'all') o['text-transform'] = 'uppercase'
              if (at(d, 'baseline') && at(d, 'baseline') !== '0') { o['vertical-align'] = num(at(d, 'baseline')) > 0 ? 'super' : 'sub'; o.zoom = .7 }
              o.color = colour(kid(d, 'solidFill') || kid(d, 'gradFill', 'gsLst', 'gs'), t) || o.color
              const f = at(kid(d, 'latin'), 'typeface')
              if (f) o['font-family'] = font(f === '+mj-lt' ? t.major : f === '+mn-lt' ? t.minor : f)
            }
            return o
          }
          const gap = (n, dflt) => { const e = sub(n), pts = val(e, 'spcPts'), pct = val(e, 'spcPct'); return pts ? num(pts) / 100 + 'pt' : pct ? num(pct) / 100000 + 'em' : dflt }
          const runs = [], first = look(kid(kid(p, 'r'), 'rPr') || kid(p, 'endParaRPr'))
          for (const r of kids(p)) {
            if (r.localName === 'r' || r.localName === 'fld') {
              const to = safe(part.rels[at(kid(r, 'rPr', 'hlinkClick'), 'id')]?.target), s = make(to ? 'a' : 'span', css(look(kid(r, 'rPr'))), kid(r, 't')?.textContent || '')
              if (to) { s.href = to; s.target = '_blank'; s.rel = 'noopener noreferrer'; s.style.color = '#' + t.hlink }
              runs.push(s)
            } else if (r.localName === 'br') runs.push(make('br'))
            else if (r.localName === 'm' || r.localName === 'AlternateContent') runs.push(...deep(kid(r, 'Choice') || r, 'oMath').map(math))
          }
          const marL = PX(get('marL') || 0), indent = PX(get('indent') || 0)
          let bu = null
          for (const e of from) for (const b of kids(e)) if (/^bu(None|Char|AutoNum|Blip)$/.test(b.localName)) bu = b
          let mark = null
          if (runs.length && bu && bu.localName !== 'buNone') {
            if (bu.localName === 'buAutoNum') { c[lvl] = (c[lvl] ?? num(at(bu, 'startAt'), 1) - 1) + 1; const how = at(bu, 'type') || ''; mark = count(c[lvl], how.replace(/(Period|ParenR|ParenBoth)$/, 'Period')) + (/ParenR|ParenBoth/.test(how) ? ')' : '.') } else mark = bu.localName === 'buChar' ? bullet(at(bu, 'char')) : '\u2022'
          }
          for (const k in c) if (k > lvl || (k == lvl && bu?.localName !== 'buAutoNum')) delete c[k]
          const tall = val(sub('lnSpc'), 'spcPct'), fixed = val(sub('lnSpc'), 'spcPts')
          area.push(make('div', css({ 'margin-top': area.length ? gap('spcBef', 0) : 0, 'margin-bottom': gap('spcAft', 0), 'padding-left': marL + 'px', 'text-indent': indent + 'px', 'text-align': { ctr: 'center', r: 'right', just: 'justify' }[get('algn')] || 'left', 'line-height': fixed ? num(fixed) / 100 + 'pt' : 1.2 * (num(tall, 100000) / 100000 - less), 'font-size': first['font-size'] }),
            mark && make('span', css({ ...first, 'font-weight': 'normal', 'text-decoration': 'none', color: colour(sub('buClr'), t) || first.color, display: 'inline-block', 'min-width': Math.max(0, -indent) + 'px', 'text-indent': 0 }), mark + (indent < 0 ? '' : ' ')), ...(runs.length ? runs : [make('br')])))
        }
        return area
      }
      async function draw(e, part, fit) {
        const n = e.localName
        if (n === 'AlternateContent') { const d = kid(e, 'Choice') || kid(e, 'Fallback'); return (await Promise.all(kids(d).map(c => draw(c, part, fit)))).flat() }
        if (!['sp', 'pic', 'grpSp', 'graphicFrame', 'cxnSp'].includes(n)) return []
        const ph = kind(e)
        if (ph && part !== slide) return []
        const up = part === slide ? [same(master, ph), same(layout, ph)].filter(Boolean) : []
        const x = kid(e, 'spPr', 'xfrm') || kid(e, 'grpSpPr', 'xfrm') || kid(e, 'xfrm') || up.map(u => kid(u, 'spPr', 'xfrm')).filter(Boolean).at(-1)
        const off = kid(x, 'off'), ext = kid(x, 'ext')
        const b = { x: fit.x + PX(at(off, 'x')) * fit.sx, y: fit.y + PX(at(off, 'y')) * fit.sy, w: PX(at(ext, 'cx')) * fit.sx, h: PX(at(ext, 'cy')) * fit.sy }
        if (n === 'grpSp') {
          const co = kid(x, 'chOff'), ce = kid(x, 'chExt'), sx = PX(at(ce, 'cx')) ? b.w / PX(at(ce, 'cx')) : fit.sx, sy = PX(at(ce, 'cy')) ? b.h / PX(at(ce, 'cy')) : fit.sy
          const inner = x ? { x: b.x - PX(at(co, 'x')) * sx, y: b.y - PX(at(co, 'y')) * sy, sx, sy } : fit, all = []
          for (const c of kids(e)) all.push(...await draw(c, part, inner))
          return all
        }
        const turn = [at(x, 'rot') ? `rotate(${at(x, 'rot') / 60000}deg)` : '', at(x, 'flipH') === '1' && n !== 'sp' ? 'scaleX(-1)' : '', at(x, 'flipV') === '1' && n !== 'sp' ? 'scaleY(-1)' : ''].join(' ').trim()
        const place = { position: 'absolute', left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px', transform: turn || null, 'box-sizing': 'border-box' }
        if (n === 'graphicFrame') {
          const tb = deep(e, 'tbl')[0], data = part.rels[at(deep(e, 'relIds')[0], 'dm')]?.target
          // Diagrams come with a ready-made drawing of themselves.
          const drawn = data && part.rels[at(deep((await load(data)).x, 'dataModelExt')[0], 'relId')]?.target
          if (drawn) {
            const d = await load(drawn), all = []
            for (const c of kids(kid(d.x, 'spTree'))) all.push(...await draw(c, d, { x: b.x, y: b.y, sx: fit.sx, sy: fit.sy }))
            if (all.length) return all
          }
          if (!tb) return [make('div', css({ ...place, border: '1px dashed #8B969E', display: 'flex', 'align-items': 'center', 'justify-content': 'center', color: '#556572', background: '#F5F5F5' }), 'Chart or diagram that only Office can show')]
          const g = make('table', css({ ...place, height: null, 'border-collapse': 'collapse', 'table-layout': 'fixed' }), make('colgroup', '', ...kids(kid(tb, 'tblGrid')).map(c => make('col', `width:${PX(at(c, 'w')) * fit.sx}px`)))), top = at(kid(tb, 'tblPr'), 'firstRow') === '1', band = at(kid(tb, 'tblPr'), 'bandRow') === '1'
          for (const [i, r] of kids(tb, 'tr').entries()) {
            const tr = make('tr', `height:${PX(at(r, 'h')) * fit.sy}px`)
            for (const c of kids(r, 'tc')) {
              if (at(c, 'hMerge') === '1' || at(c, 'vMerge') === '1') continue
              const pr = kid(c, 'tcPr'), head = top && !i, bg = await paint(pr, part), side = q => { const l = kid(pr, q); return l ? kid(l, 'noFill') ? 'none' : `${Math.max(1, PX(at(l, 'w') || 12700))}px solid ${colour(kid(l, 'solidFill'), t) || '#000'}` : '1px solid #fff' }
              const td = make('td', css({ background: bg || (head ? '#' + t.accent1 : band && i % 2 ? `color-mix(in srgb,#${t.accent1} 25%,#fff)` : null), 'border-left': side('lnL'), 'border-right': side('lnR'), 'border-top': side('lnT'), 'border-bottom': side('lnB'), padding: '4px 8px', 'vertical-align': { ctr: 'middle', b: 'bottom' }[at(pr, 'anchor')] || 'top', 'font-weight': head ? 'bold' : null }), ...await text(kid(c, 'txBody'), c, part, [], 'otherStyle', head && !bg ? '#' + t.lt1 : '#' + t[t.map.tx1 || 'dk1']))
              td.colSpan = num(at(c, 'gridSpan'), 1); td.rowSpan = num(at(c, 'rowSpan'), 1)
              tr.append(td)
            }
            g.append(tr)
          }
          return [g]
        }
        const pr = kid(e, 'spPr'), style = kid(e, 'style'), shape = at(kid(pr, 'prstGeom'), 'prst')
        let bg = await paint(pr, part)
        for (const u of up) bg ??= await paint(kid(u, 'spPr'), layout)
        if (bg == null && style && num(at(kid(style, 'fillRef'), 'idx'))) bg = colour(kid(style, 'fillRef'), t)
        const ln = kid(pr, 'ln'), ink = kid(ln, 'noFill') || kid(pr, 'effectLst', 'softEdge') ? null : colour(kid(ln, 'solidFill'), t) || (style && num(at(kid(style, 'lnRef'), 'idx')) ? colour(kid(style, 'lnRef'), t) : null), thick = Math.max(1, PX(at(ln, 'w') || 9525))
        if (n === 'cxnSp' || shape === 'line') {
          if (!ink) return []
          const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), l = document.createElementNS(NS, 'line'), flip = (at(x, 'flipH') === '1') !== (at(x, 'flipV') === '1')
          s.style.cssText = css({ ...place, transform: at(x, 'rot') ? `rotate(${at(x, 'rot') / 60000}deg)` : null, width: Math.max(1, b.w) + 'px', height: Math.max(1, b.h) + 'px', overflow: 'visible' })
          for (const [k, v] of Object.entries({ x1: 0, y1: flip ? b.h : 0, x2: b.w, y2: flip ? 0 : b.h, stroke: ink, 'stroke-width': thick })) l.setAttribute(k, v)
          s.append(l); return [s]
        }
        const round = ['ellipse', 'noSmoking', 'donut', 'flowChartConnector'].includes(shape) ? '50%' : /^round/.test(shape || '') ? Math.min(b.w, b.h) * num((/val (\d+)/.exec(at(deep(kid(pr, 'prstGeom'), 'gd')[0], 'fmla') || '') || [])[1], 16667) / 100000 + 'px' : null
        const cut = { triangle: 'polygon(50% 0,100% 100%,0 100%)', diamond: 'polygon(50% 0,100% 50%,50% 100%,0 50%)', rtTriangle: 'polygon(0 0,100% 100%,0 100%)', rightArrow: 'polygon(0 25%,65% 25%,65% 0,100% 50%,65% 100%,65% 75%,0 75%)', leftArrow: 'polygon(100% 25%,35% 25%,35% 0,0 50%,35% 100%,35% 75%,100% 75%)', downArrow: 'polygon(25% 0,75% 0,75% 65%,100% 65%,50% 100%,0 65%,25% 65%)', upArrow: 'polygon(25% 100%,75% 100%,75% 35%,100% 35%,50% 0,0 35%,25% 35%)', chevron: 'polygon(0 0,75% 0,100% 50%,75% 100%,0 100%,25% 50%)', homePlate: 'polygon(0 0,80% 0,100% 50%,80% 100%,0 100%)', parallelogram: 'polygon(20% 0,100% 0,80% 100%,0 100%)', hexagon: 'polygon(20% 0,80% 0,100% 50%,80% 100%,20% 100%,0 50%)' }[shape]
        const frame = { ...place, 'border-radius': round, border: ink ? `${thick}px solid ${ink}` : null }
        if (n === 'pic') {
          const f = kid(e, 'blipFill'), src = await zip.picture(part.rels[at(kid(f, 'blip'), 'embed')]?.target), c = kid(f, 'srcRect')
          if (!src) return [make('div', css({ ...frame, border: '1px dashed #8B969E', color: '#556572', display: 'flex', 'align-items': 'center', 'justify-content': 'center' }), 'Picture that only Office can show')]
          const [l, r, u, d] = ['l', 'r', 't', 'b'].map(k => num(at(c, k)) / 100000), i = make('img', `position:absolute;width:${100 / (1 - l - r)}%;height:${100 / (1 - u - d)}%;left:${-100 * l / (1 - l - r)}%;top:${-100 * u / (1 - u - d)}%;max-width:none`)
          i.src = src; i.alt = at(kid(e, 'nvPicPr', 'cNvPr'), 'descr') || ''
          return [make('div', css({ ...frame, overflow: 'hidden' }), i)]
        }
        const back = make('div', css({ position: 'absolute', inset: 0, background: bg === 'none' ? null : bg, 'clip-path': cut || null, 'border-radius': round })), body = kid(e, 'txBody')
        // Shapes we don't know are only filled when they hold text.
        if (!cut && !body && shape && !/^(rect|ellipse|round|flowChart|snip)/.test(shape)) back.style.opacity = .5
        const box = make('div', css(cut ? { ...frame, border: null } : frame), back)
        if (body) {
          const bp = [...up, e].map(u => kid(u, 'txBody', 'bodyPr')).filter(Boolean), get = (a, d) => bp.reduce((v, p) => at(p, a) ?? v, d), type = at(ph, 'type')
          const base = colour(kid(style, 'fontRef'), t) || '#' + t[t.map.tx1 || 'dk1']
          const name = ph ? /title/i.test(type || '') ? 'titleStyle' : ['dt', 'ftr', 'sldNum'].includes(type) ? 'otherStyle' : 'bodyStyle' : 'otherStyle'
          box.append(make('div', css({ position: 'absolute', inset: 0, display: 'flex', 'flex-direction': 'column', 'justify-content': { ctr: 'center', b: 'flex-end' }[get('anchor')] || 'flex-start', padding: `${PX(get('tIns', 45720))}px ${PX(get('rIns', 91440))}px ${PX(get('bIns', 45720))}px ${PX(get('lIns', 91440))}px`, 'box-sizing': 'border-box', 'white-space': get('wrap') === 'none' ? 'pre' : 'pre-wrap', 'overflow-wrap': 'break-word' }), make('div', '', ...await text(body, e, part, up, name, base))))
        }
        return [box]
      }
      let bg = null
      for (const p of [slide, layout, master]) {
        const b = kid(p.x, 'cSld', 'bg')
        bg = b && (await paint(kid(b, 'bgPr'), p) || colour(kid(b, 'bgRef'), t))
        if (bg) break
      }
      const page = make('div', css({ position: 'relative', width: W + 'px', height: H + 'px', overflow: 'hidden', background: bg && bg !== 'none' ? bg : '#fff', 'font-family': font(t.minor) || 'Calibri,Arial,sans-serif' }))
      const layers = at(slide.x, 'showMasterSp') === '0' ? [slide] : at(layout.x, 'showMasterSp') === '0' ? [layout, slide] : [master, layout, slide]
      for (const p of layers) for (const e of kids(kid(p.x, 'cSld', 'spTree'))) { try { page.append(...await draw(e, p, { x: 0, y: 0, sx: 1, sy: 1 })) } catch {} }
      const holder = make('div', 'margin:0 auto 20px;box-shadow:0 1px 6px rgba(0,0,0,.4);overflow:hidden', page)
      out.append(holder)
    }
    if (!shown) throw new Error('No slides')
    // Slides grow and shrink with the window.
    const fit = () => { const z = Math.min(1.25, Math.max(200, out.clientWidth - 32) / W); for (const h of out.children) { h.firstChild.style.zoom = z; h.style.width = W * z + 'px' } }
    new ResizeObserver(fit).observe(out)
    return out
  }

  // bytes + file name -> something to put on the page
  window.CO_OFFICE = async (bytes, name) => {
    const zip = open(bytes), kind = /\.(xls[xm]|xlt[xm])$/i.test(name) ? excel : /\.(ppt[xm]|pps[xm]|pot[xm])$/i.test(name) ? slides : word
    // Its own little world, so the saved Canvas page's style does not leak in.
    const host = make('div', 'width:100%;height:100%;background:#E8EAEC;overflow:auto;text-align:left;font-weight:normal'), root = host.attachShadow({ mode: 'open' })
    const style = make('style'); style.textContent = 'a{color:#0563C1}img{max-width:100%}*{letter-spacing:normal}'
    root.append(style, await kind(zip))
    return host
  }
})()
