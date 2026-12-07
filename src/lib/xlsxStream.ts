/**
 * AN .xlsx READ A PIECE AT A TIME, IN A WORKER, KEEPING ONLY THE ROWS ASKED FOR (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec: some of the Swordfish exports are Excel, and the tab still died ("Aw, Snap") after the CSVs
 * were streamed. xlsx.ts unpacks the whole workbook and hands each part to the browser's DOMParser -- a node per
 * cell, many times the file's size in memory -- and a worker has no DOMParser at all, so workbooks were still read
 * on the page, whole. This reads them in the worker without a DOM: the zip's directory from the END of the file,
 * each part inflated as a stream (DecompressionStream), and the XML scanned tag by tag (XmlScan).
 *
 * THE RULES ARE xlsx.ts's, and e2e/xlsx-stream holds the two against each other in a real browser: the first
 * sheet found through the workbook's relationships, shared strings joined from every <t>, inline strings, booleans,
 * errors as blank, scientific-notation numbers written out (plainNumber), date styles (built-in and custom) as
 * yyyy/mm/dd, gaps in a row filled from the cell reference, the header trimmed, empty rows dropped.
 *
 * KEEPING ONLY SOME ROWS IS THE POINT, and a workbook makes it awkward: a cell's text is usually a pointer into the
 * shared-strings table, so a row cannot be judged until the strings are known, and the table holds the text of
 * every row -- other clients' comments included. So, with a filter:
 *   1. the header row, then only the header's strings;
 *   2. one pass of the sheet noting just the reference cell of each row, then just those strings;
 *   3. a second pass keeping only the wanted rows, then just THEIR strings.
 * Each pass streams; none holds the sheet or the whole strings table. Without a filter it is one pass of each.
 */
import { plainNumber } from './xlsx.ts'
import type { CsvRow } from './csv.ts'
import type { ZipEntry } from './zip.ts'

const EOCD = 0x06054b50
const EOCD64_LOCATOR = 0x07064b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50

const bytesOf = async (file: Blob, from: number, to: number) => new DataView(await file.slice(from, to).arrayBuffer())

/** The archive's entries, read from the directory at its end -- without reading the rest of the file. */
export async function zipEntriesOfFile(file: Blob): Promise<ZipEntry[]> {
  const tailFrom = Math.max(0, file.size - (0x10000 + 22 + 20))
  const tail = await bytesOf(file, tailFrom, file.size)
  let eocd = -1
  for (let i = tail.byteLength - 22; i >= 0; i -= 1) {
    if (tail.getUint32(i, true) === EOCD) { eocd = i; break }
  }
  if (eocd === -1) throw new Error('Not a zip file, or the archive is truncated.')
  let count = tail.getUint16(eocd + 10, true)
  let dirSize = tail.getUint32(eocd + 12, true)
  let dirOffset = tail.getUint32(eocd + 16, true)
  if (count === 0xffff || dirOffset === 0xffffffff || dirSize === 0xffffffff) {
    const at = eocd - 20
    if (at < 0 || tail.getUint32(at, true) !== EOCD64_LOCATOR) throw new Error('This archive needs ZIP64 and its ZIP64 record is missing.')
    const eocd64 = Number(tail.getBigUint64(at + 8, true))
    const rec = await bytesOf(file, eocd64, eocd64 + 56)
    count = Number(rec.getBigUint64(32, true))
    dirSize = Number(rec.getBigUint64(40, true))
    dirOffset = Number(rec.getBigUint64(48, true))
  }
  const dir = await bytesOf(file, dirOffset, dirOffset + dirSize)
  const decoder = new TextDecoder('utf-8')
  const entries: ZipEntry[] = []
  let p = 0
  for (let i = 0; i < count; i += 1) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== CENTRAL) break
    const method = dir.getUint16(p + 10, true)
    let compressedSize = dir.getUint32(p + 20, true)
    let uncompressedSize = dir.getUint32(p + 24, true)
    const nameLength = dir.getUint16(p + 28, true)
    const extraLength = dir.getUint16(p + 30, true)
    const commentLength = dir.getUint16(p + 32, true)
    let offset = dir.getUint32(p + 42, true)
    const name = decoder.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLength))
    /* ZIP64 sizes and offset live in an extra field (id 1), in this order, and only for the sentinels. */
    let x = p + 46 + nameLength
    const xEnd = x + extraLength
    while (x + 4 <= xEnd) {
      const id = dir.getUint16(x, true)
      const len = dir.getUint16(x + 2, true)
      if (id === 1) {
        let q = x + 4
        if (uncompressedSize === 0xffffffff) { uncompressedSize = Number(dir.getBigUint64(q, true)); q += 8 }
        if (compressedSize === 0xffffffff) { compressedSize = Number(dir.getBigUint64(q, true)); q += 8 }
        if (offset === 0xffffffff) { offset = Number(dir.getBigUint64(q, true)) }
      }
      x += 4 + len
    }
    entries.push({ name, method, compressedSize, uncompressedSize, offset })
    p += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

/** One entry as a stream of text, inflated as it is read. */
async function entryText(file: Blob, entry: ZipEntry): Promise<ReadableStream<string>> {
  const head = await bytesOf(file, entry.offset, entry.offset + 30)
  if (head.getUint32(0, true) !== LOCAL) throw new Error(`"${entry.name}" is not where the archive says it is.`)
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
  /* Typed loosely: lib.dom's stream generics disagree with themselves about Uint8Array and BufferSource. */
  let bytes = file.slice(start, start + entry.compressedSize).stream() as unknown as ReadableStream<BufferSource>
  if (entry.method === 8) bytes = bytes.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<BufferSource, BufferSource>)
  else if (entry.method !== 0) throw new Error(`"${entry.name}" uses compression method ${entry.method}, which is not deflate or stored.`)
  return bytes.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, BufferSource>)
}

/* ------------------------------------------------------------------ XML, tag by tag */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export function decodeXml(s: string): string {
  if (s.indexOf('&') < 0) return s
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITY[e] ?? m
  })
}

const ATTR = new Map<string, RegExp>()
export function attr(tag: string, name: string): string | null {
  let re = ATTR.get(name)
  if (!re) { re = new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}\\s*=\\s*("([^"]*)"|'([^']*)')`); ATTR.set(name, re) }
  const m = re.exec(tag)
  return m ? decodeXml(m[2] ?? m[3] ?? '') : null
}

function quotes(s: string, from: number, to: number): number {
  let n = 0
  for (let k = s.indexOf('"', from); k >= 0 && k < to; k = s.indexOf('"', k + 1)) n += 1
  return n
}

type TagFn = (name: string, body: string, kind: 'open' | 'close' | 'self') => void | 'stop'

/**
 * Tags and the text between them, from text that arrives in pieces. Text is handed over only when the next tag
 * starts, so an entity split across two pieces is never seen in halves. Prefixes are dropped (x:row is row).
 * Returns 'stop' from a handler to end the read early.
 */
export class XmlScan {
  private buf = ''
  stopped = false
  private readonly onTag: TagFn
  private readonly onText: (text: string) => void
  constructor(onTag: TagFn, onText: (text: string) => void = () => {}) {
    this.onTag = onTag
    this.onText = onText
  }
  push(chunk: string): void {
    if (this.stopped) return
    const buf = this.buf + chunk
    let i = 0
    for (;;) {
      const lt = buf.indexOf('<', i)
      if (lt < 0) break
      if (lt > i) this.onText(buf.slice(i, lt))
      /* A '>' may stand unescaped inside an attribute value (a number format like [>=100]), so a tag ends at
         the first '>' with its double quotes balanced. */
      let gt = buf.indexOf('>', lt)
      while (gt >= 0 && quotes(buf, lt, gt) % 2 === 1) gt = buf.indexOf('>', gt + 1)
      if (gt < 0) { i = lt; this.buf = buf.slice(i); return }
      const body = buf.slice(lt + 1, gt)
      i = gt + 1
      const c = body.charCodeAt(0)
      if (c === 63 /* ? */ || c === 33 /* ! */) continue
      const close = c === 47 /* / */
      const self = !close && body.charCodeAt(body.length - 1) === 47
      const raw = close ? body.slice(1) : self ? body.slice(0, -1) : body
      const sp = raw.search(/[\s/]/)
      let name = sp < 0 ? raw : raw.slice(0, sp)
      const colon = name.indexOf(':')
      if (colon >= 0) name = name.slice(colon + 1)
      if (this.onTag(name, raw, close ? 'close' : self ? 'self' : 'open') === 'stop') { this.stopped = true; this.buf = ''; return }
    }
    this.buf = buf.slice(i)
  }
}

async function scan(file: Blob, entry: ZipEntry, onTag: TagFn, onText?: (t: string) => void): Promise<void> {
  const reader = (await entryText(file, entry)).getReader()
  const xml = new XmlScan(onTag, onText)
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done || xml.stopped) break
      xml.push(value)
    }
  } finally {
    if (xml.stopped) await reader.cancel().catch(() => {})
  }
}

/* ------------------------------------------------------------------ the workbook */

const EXCEL_EPOCH = Date.UTC(1899, 11, 30)
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57])

function columnIndex(ref: string): number {
  const letters = /^([A-Z]+)/.exec(ref)?.[1] ?? 'A'
  let n = 0
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** A cell before its shared string is known: the string's index, or the cell's text already. */
type Raw = number | string

interface Book {
  file: Blob
  entries: ZipEntry[]
  sheet: ZipEntry
  strings: ZipEntry | null
  dateStyles: Set<number>
}

async function openBook(file: Blob): Promise<Book> {
  const entries = await zipEntriesOfFile(file)
  const find = (n: string) => entries.find((e) => e.name === n) ?? null
  const whole = async (e: ZipEntry | null, onTag: TagFn) => { if (e) await scan(file, e, onTag) }

  const dateStyles = new Set<number>()
  {
    const custom = new Map<number, string>()
    const xfs: number[] = []
    let inCellXfs = false
    await whole(find('xl/styles.xml'), (name, body, kind) => {
      if (name === 'numFmt' && kind !== 'close') custom.set(Number(attr(body, 'numFmtId')), attr(body, 'formatCode') ?? '')
      if (name === 'cellXfs') inCellXfs = kind === 'open'
      else if (name === 'xf' && inCellXfs && kind !== 'close') xfs.push(Number(attr(body, 'numFmtId') ?? 0))
    })
    xfs.forEach((id, i) => {
      const code = custom.get(id)
      const looksLikeDate = code !== undefined && /[dmyh]/i.test(code.replace(/\[[^\]]*\]/g, '').replace(/"[^"]*"/g, ''))
      if (BUILTIN_DATE_FORMATS.has(id) || looksLikeDate) dateStyles.add(i)
    })
  }

  const tabs: { name: string; rid: string | null }[] = []
  await whole(find('xl/workbook.xml'), (name, body, kind) => {
    if (name === 'sheet' && kind !== 'close') tabs.push({ name: attr(body, 'name') ?? '', rid: attr(body, 'r:id') })
  })
  const rels = new Map<string, string>()
  await whole(find('xl/_rels/workbook.xml.rels'), (name, body, kind) => {
    if (name === 'Relationship' && kind !== 'close') rels.set(attr(body, 'Id') ?? '', attr(body, 'Target') ?? '')
  })
  /* THE FIRST SHEET THAT IS THERE, as xlsx.ts takes it: by the relationships, else sheetN.xml. */
  let sheet: ZipEntry | null = null
  for (let i = 0; i < tabs.length && !sheet; i += 1) {
    const target = (tabs[i].rid ? rels.get(tabs[i].rid!) : null) ?? `worksheets/sheet${i + 1}.xml`
    sheet = find(target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`)
  }
  if (!sheet) throw new Error('That spreadsheet has no readable first sheet.')
  return { file, entries, sheet, strings: find('xl/sharedStrings.xml'), dateStyles }
}

/** The shared strings at the indexes wanted (all of them if `want` is null). Stops once every one is found. */
async function strings(book: Book, want: Set<number> | null): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  if (!book.strings || (want && want.size === 0)) return out
  let index = -1
  let parts: string[] | null = null
  let inT = false
  let highest = -1
  if (want) for (const n of want) highest = Math.max(highest, n)
  await scan(book.file, book.strings, (name, _body, kind) => {
    if (name === 'si') {
      if (kind === 'open') { index += 1; parts = (!want || want.has(index)) ? [] : null }
      else if (kind === 'close') {
        if (parts) out.set(index, parts.join(''))
        parts = null
        if (want && index >= highest) return 'stop'
      } else { index += 1; if (!want || want.has(index)) out.set(index, '') }
    } else if (name === 't') {
      if (kind === 'open') inT = true
      else if (kind === 'close') inT = false
      else if (parts) parts.push('')
    }
  }, (text) => { if (inT && parts) parts.push(decodeXml(text)) })
  return out
}

/** A finished cell: shared strings stay as their index; everything else is text now, by xlsx.ts's cellText. */
function cellRaw(type: string | null, style: string | null, v: string, inline: string[]): Raw {
  if (type === 'inlineStr') return inline.join('')
  const raw = v
  if (raw === '') return ''
  if (type === 's') return Number(raw)
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE'
  if (type === 'e') return ''
  const plain = plainNumber(raw)
  if (plain !== null) return plain
  return raw + '\u0000' + (style ?? '')
}

/**
 * The sheet's rows, each handed to `onRow` as an array of raw cells as it ends. A number cell carries its style
 * (after a NUL) until the date styles turn it into text. Return 'stop' from `onRow` to end the read there.
 */
async function sheetRows(book: Book, onRow: (cells: Raw[]) => void | 'stop'): Promise<void> {
  let cells: Raw[] | null = null
  let cType: string | null = null
  let cStyle: string | null = null
  let cRef = ''
  let v = ''
  let inV = false
  let inT = false
  let inline: string[] = []
  const finish = () => {
    if (!cells) return
    const index = columnIndex(cRef)
    while (cells.length < index) cells.push('')
    cells.push(cellRaw(cType, cStyle, v, inline))
  }
  await scan(book.file, book.sheet, (name, body, kind) => {
    if (name === 'row') {
      if (kind === 'open') cells = []
      else if (kind === 'self') { if (onRow([]) === 'stop') return 'stop' }
      else if (cells) { const done = cells; cells = null; if (onRow(done) === 'stop') return 'stop' }
    } else if (name === 'c') {
      if (kind === 'close') { finish(); return }
      cType = attr(body, 't'); cStyle = attr(body, 's'); cRef = attr(body, 'r') ?? ''
      v = ''; inline = []
      if (kind === 'self') finish()
    } else if (name === 'v') {
      inV = kind === 'open'
    } else if (name === 't') {
      if (kind === 'open') inT = true
      else if (kind === 'close') inT = false
      else inline.push('')
    }
  }, (text) => {
    if (inV) v += decodeXml(text)
    else if (inT) inline.push(decodeXml(text))
  })
}

function text(raw: Raw, shared: Map<number, string>, dateStyles: Set<number>): string {
  if (typeof raw === 'number') return shared.get(raw) ?? ''
  const nul = raw.indexOf('\u0000')
  if (nul < 0) return raw
  const value = raw.slice(0, nul)
  const style = Number(raw.slice(nul + 1) || -1)
  if (dateStyles.has(style)) {
    const serial = Number(value)
    if (Number.isFinite(serial) && serial > 0) {
      const d = new Date(EXCEL_EPOCH + Math.round(serial) * 86400000)
      const pad = (n: number) => String(n).padStart(2, '0')
      return `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`
    }
  }
  return value
}

/**
 * The first sheet as objects keyed by its header, matching xlsx.ts's readXlsx -- keeping only rows whose
 * `filter.column` is in `filter.wanted`, when a filter is given and the sheet has that column. `dropped` counts
 * the sheet rows left out, blank ones included.
 */
export async function readXlsxStreamed(
  file: Blob, filter?: { column: string; wanted: Set<string> } | null, progress?: (note: string) => void,
): Promise<{ rows: CsvRow[]; columns: string[]; dropped: number }> {
  const book = await openBook(file)
  /* HOW FAR, per pass and every 200 000 rows: the step a crashed tab is left showing (importBreadcrumb.ts). */
  let pass = ''
  let n = 0
  const tick = () => { n += 1; if (progress && n % 200_000 === 0) progress(`${pass}, ${n.toLocaleString('en-ZA')} rows`) }
  const startPass = (name: string) => { pass = name; n = 0; progress?.(name) }
  let headerRaw: Raw[] | null = null
  await sheetRows(book, (cells) => { headerRaw = cells; return 'stop' })
  if (!headerRaw) return { rows: [], columns: [], dropped: 0 }
  const hr = headerRaw as Raw[]
  const headShared = await strings(book, new Set(hr.filter((c): c is number => typeof c === 'number')))
  const header = hr.map((c) => text(c, headShared, book.dateStyles).trim())
  /* lastIndexOf: with a heading written twice, the row object (like readXlsx's) holds the last one. */
  const refCol = filter ? header.lastIndexOf(filter.column) : -1

  const build = (cells: Raw[], shared: Map<number, string>): CsvRow | null => {
    const values = cells.map((c) => text(c, shared, book.dateStyles))
    if (!values.some((s) => s.trim() !== '')) return null
    return Object.fromEntries(header.map((h, i) => [h, values[i] ?? '']))
  }

  /* NO FILTER, OR NOTHING TO FILTER BY: the whole sheet, one pass of each part. */
  if (!filter || refCol < 0) {
    startPass('the shared text')
    const shared = await strings(book, null)
    startPass('the rows')
    const rows: CsvRow[] = []
    let first = true
    await sheetRows(book, (cells) => {
      tick()
      if (first) { first = false; return }
      const r = build(cells, shared)
      if (r) rows.push(r)
    })
    return { rows, columns: header, dropped: 0 }
  }

  /* 2. EACH ROW'S REFERENCE, AND ONLY THOSE STRINGS. */
  const refIdx = new Set<number>()
  {
    startPass('pass 1 of 3, the references')
    let first = true
    await sheetRows(book, (cells) => {
      tick()
      if (first) { first = false; return }
      const c = cells[refCol]
      if (typeof c === 'number') refIdx.add(c)
    })
  }
  const refShared = await strings(book, refIdx)
  const isWanted = (c: Raw | undefined) => c !== undefined && filter.wanted.has(text(c, refShared, book.dateStyles).trim())

  /* 3. THE WANTED ROWS, THEN THEIR STRINGS. */
  const kept: Raw[][] = []
  let dropped = 0
  {
    startPass('pass 2 of 3, the wanted rows')
    let first = true
    await sheetRows(book, (cells) => {
      tick()
      if (first) { first = false; return }
      if (isWanted(cells[refCol])) kept.push(cells)
      else dropped += 1
    })
  }
  startPass(`pass 3 of 3, the text of ${kept.length.toLocaleString('en-ZA')} rows`)
  const need = new Set<number>()
  for (const cells of kept) for (const c of cells) if (typeof c === 'number') need.add(c)
  const shared = await strings(book, need)
  const rows: CsvRow[] = []
  for (const cells of kept) { const r = build(cells, shared); if (r) rows.push(r) }
  return { rows, columns: header, dropped }
}
