// Tiny made-up Word, Excel and PowerPoint files for the tests.
import { deflateRawSync } from 'node:zlib'
import { crc32 } from '../extension/lib/store.js'

function zip(parts) {
  const files = [], list = []
  let at = 0
  for (const [name, text] of Object.entries(parts)) {
    const raw = Buffer.from(text), data = deflateRawSync(raw), n = Buffer.from(name), h = Buffer.alloc(30), c = Buffer.alloc(46)
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26)
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); h.copy(c, 10, 8, 30); c.writeUInt16LE(n.length, 28); c.writeUInt16LE(0, 30); c.writeUInt32LE(at, 42)
    files.push(h, n, data); list.push(c, n); at += 30 + n.length + data.length
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22), k = Object.keys(parts).length
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(k, 8); end.writeUInt16LE(k, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...files, dir, end])
}
const R = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', T = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const rels = (...l) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${l.map(([id, type, target, far]) => `<Relationship Id="${id}" Type="${T}${type}" Target="${target}"${far ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`

export const docx = () => zip({
  'word/document.xml': `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" ${R}><w:body>
    <w:p><w:pPr><w:pStyle w:val="Big"/></w:pPr><w:r><w:t>Fern report</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>First step</w:t></w:r></w:p>
    <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>Second step</w:t></w:r></w:p>
    <w:p><w:hyperlink r:id="good"><w:r><w:t>Good link</w:t></w:r></w:hyperlink><w:hyperlink r:id="bad"><w:r><w:t>Bad link</w:t></w:r></w:hyperlink></w:p>
    <w:p><m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath></w:p>
    <w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="2000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Wide cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>`,
  'word/_rels/document.xml.rels': rels(['s', 'styles', 'styles.xml'], ['n', 'numbering', 'numbering.xml'], ['good', 'hyperlink', 'https://example.org/fern', 1], ['bad', 'hyperlink', 'javascript:window.HACKED=1', 1]),
  'word/styles.xml': '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Big"><w:rPr><w:b/><w:sz w:val="48"/></w:rPr></w:style></w:styles>',
  'word/numbering.xml': '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="upperRoman"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>'
})
export const xlsx = () => zip({
  'xl/workbook.xml': `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ${R}><sheets><sheet name="Sign-ups" sheetId="1" r:id="a"/><sheet name="Scores" sheetId="2" r:id="b"/><sheet name="Secret" sheetId="3" state="hidden" r:id="a"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': rels(['a', 'worksheet', 'worksheets/sheet1.xml'], ['b', 'worksheet', 'worksheets/sheet2.xml'], ['s', 'sharedStrings', 'sharedStrings.xml'], ['t', 'styles', 'styles.xml']),
  'xl/sharedStrings.xml': '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Catapult team</t></si></sst>',
  'xl/styles.xml': '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="10"/><xf numFmtId="4"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="3"><c r="B3" s="1"><v>46373</v></c><c r="C3" s="2"><v>0.125</v></c><c r="D3" s="3"><v>-1234.5</v></c></row></sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells></worksheet>',
  'xl/worksheets/sheet2.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>97</v></c></row></sheetData></worksheet>'
})
const P = `xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ${R}`
const box = (text, ph) => `<p:sp><p:nvSpPr><p:cNvPr id="2" name="x"/><p:cNvSpPr/><p:nvPr>${ph ? '<p:ph type="title"/>' : ''}</p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="952500" y="952500"/><a:ext cx="3810000" cy="952500"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="3200"/><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`
export const pptx = () => zip({
  'ppt/presentation.xml': `<p:presentation ${P}><p:sldIdLst><p:sldId id="256" r:id="b"/><p:sldId id="257" r:id="a"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>`,
  'ppt/_rels/presentation.xml.rels': rels(['a', 'slide', 'slides/slide1.xml'], ['b', 'slide', 'slides/slide2.xml']),
  'ppt/slides/slide1.xml': `<p:sld ${P}><p:cSld><p:spTree>${box('Last slide')}</p:spTree></p:cSld></p:sld>`,
  'ppt/slides/slide2.xml': `<p:sld ${P}><p:cSld><p:spTree>${box('First slide', true)}</p:spTree></p:cSld></p:sld>`,
  'ppt/slides/_rels/slide1.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/l.xml']), 'ppt/slides/_rels/slide2.xml.rels': rels(['l', 'slideLayout', '../slideLayouts/l.xml']),
  'ppt/slideLayouts/l.xml': `<p:sldLayout ${P}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`, 'ppt/slideLayouts/_rels/l.xml.rels': rels(['m', 'slideMaster', '../slideMasters/m.xml']),
  'ppt/slideMasters/m.xml': `<p:sldMaster ${P}><p:cSld><p:spTree>${box('Click to edit', true)}</p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1"/></p:sldMaster>`
})
