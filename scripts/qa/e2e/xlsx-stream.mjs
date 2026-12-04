/**
 * Excel exports are read in the background, a piece at a time, and read exactly as before (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, after the CSVs were streamed: the tab still died ("Aw, Snap"), because their exports are "mixed
 * between excel and .csv" and a workbook was still unpacked whole and parsed with DOMParser on the page. Now
 * xlsxStream.ts reads it in the worker. Two halves, both in a real Chromium (a worker and DOMParser are browser
 * things; neither half can be run in Node):
 *
 *   1. THE SAME ROWS AS readXlsx, on a workbook built to have every shape xlsx.ts handles -- shared strings split
 *      into rich-text runs, entities, inline strings, booleans, errors, numbers in scientific notation, built-in
 *      and custom date styles, a '>' inside a number format, gaps in a row, a padded header, blank rows, the first
 *      tab pointing at sheet2.xml -- and enough rows that the stream arrives in many pieces. Filtered, it must give
 *      exactly readXlsx's rows with the others taken out, and say how many it dropped.
 *   2. A LARGE WORKBOOK THROUGH THE IMPORT SCREEN, two clients named of three: the tab lives, and the plan keeps
 *      exactly those clients' actions. MADE-UP data written to a temp folder; never the firm's (the repo is public).
 *
 * SIZE of the big sheet: LARGE_MB of sheet XML (default 150). LARGE_MB=600 is about the firm's actions export.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { PORT, chromium, makeRunner, signedInPage, startServer, stopServer } from './harness.mjs'
import { PROFILE } from './fixtures.mjs'

const t = makeRunner('xlsx-stream')
const ADMIN = { ...PROFILE, name: 'Stephan', role: 'Administrator' }
const TARGET_MB = Number(process.env.LARGE_MB ?? 150)

/* ------------------------------------------------------------------ a zip, written as a stream, in Node */

/** Writes a zip of the given parts; a part is text, or a function that writes its text in pieces. */
async function writeZip(file, parts) {
  const fd = fs.openSync(file, 'w')
  let at = 0
  const write = (buf) => { fs.writeSync(fd, buf); at += buf.length }
  const central = []
  for (const part of parts) {
    const name = Buffer.from(part.name)
    const offset = at
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x08, 6) // sizes in a data descriptor
    head.writeUInt16LE(8, 8); head.writeUInt16LE(name.length, 26)
    write(head); write(name)
    let crc = 0
    let size = 0
    let compressed = 0
    const deflate = zlib.createDeflateRaw({ level: 1 })
    deflate.on('data', (d) => { write(d); compressed += d.length })
    const done = new Promise((r) => deflate.on('end', r))
    const push = async (text) => {
      const b = Buffer.from(text)
      crc = zlib.crc32(b, crc); size += b.length
      if (!deflate.write(b)) await new Promise((r) => deflate.once('drain', r))
    }
    if (typeof part.text === 'string') await push(part.text)
    else await part.text(push)
    deflate.end()
    await done
    const desc = Buffer.alloc(16)
    desc.writeUInt32LE(0x08074b50, 0); desc.writeUInt32LE(crc >>> 0, 4); desc.writeUInt32LE(compressed, 8); desc.writeUInt32LE(size, 12)
    write(desc)
    central.push({ name, offset, crc, size, compressed })
  }
  const dirAt = at
  for (const c of central) {
    const h = Buffer.alloc(46)
    h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6); h.writeUInt16LE(0x08, 8); h.writeUInt16LE(8, 10)
    h.writeUInt32LE(c.crc >>> 0, 16); h.writeUInt32LE(c.compressed, 20); h.writeUInt32LE(c.size, 24)
    h.writeUInt16LE(c.name.length, 28); h.writeUInt32LE(c.offset, 42)
    write(h); write(c.name)
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length, 8); end.writeUInt16LE(central.length, 10)
  end.writeUInt32LE(at - dirAt, 12); end.writeUInt32LE(dirAt, 16)
  write(end)
  fs.closeSync(fd)
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const col = (i) => { let s = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }

/* The parts every workbook here shares. The first tab points at sheet2.xml, as a workbook with deleted tabs does. */
const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'
const WORKBOOK = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Report" sheetId="2" r:id="rId7"/><sheet name="Old" sheetId="1" r:id="rId1"/></sheets></workbook>'
const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/><Relationship Id="rId7" Type="x" Target="worksheets/sheet2.xml"/></Relationships>'
/* xf 0 general, 1 built-in date (14), 2 custom date, 3 a money format with '>' unescaped in it, 4 a custom date with a literal. */
const STYLES = '<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
  + '<numFmts count="3"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="[>=1000]#,##0;0.00"/><numFmt numFmtId="166" formatCode="&quot;Day &quot;d mmm"/></numFmts>'
  + '<cellXfs count="5"><xf numFmtId="0"/><xf numFmtId="14" applyNumberFormat="1"/><xf numFmtId="164"/><xf numFmtId="165"/><xf numFmtId="166"/></cellXfs></styleSheet>'

/* ------------------------------------------------------------------ 1. the tricky workbook */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'raptor-xlsx-'))
const trickyPath = path.join(dir, 'tricky.xlsx')
{
  const strings = ['Swordfish Reference', '  Comment ', 'Smit ', '& Seun', 'He said "pay"', 'TST1/0001', 'TST1/0002', 'SEH1/0001', '<tag> & éè €']
  const sst = ['<?xml version="1.0" encoding="UTF-8"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">']
  strings.forEach((s, i) => {
    if (i === 2) sst.push(`<si><r><rPr><b/></rPr><t xml:space="preserve">${esc(s)}</t></r><r><t>${esc(strings[3])}</t></r></si>`)
    else sst.push(`<si><t xml:space="preserve">${esc(s)}</t></si>`)
  })
  sst.push('<si/>') // an empty string, written short
  const EMPTY = strings.length
  /* Many more strings, so the table and the sheet both arrive in pieces. */
  const N = 30_000
  for (let i = 0; i < N; i += 1) sst.push(`<si><t>note ${i} &amp; more text to make the table long, line ${i}</t></si>`)
  sst.push('</sst>')
  const refFor = (i) => [5, 6, 7][i % 3]
  const rows = []
  /* Row 1, the header: a gap (no B1), a padded heading, the shared "Swordfish Reference", inline headings. */
  rows.push('<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c><c r="D1" t="inlineStr"><is><t>Date</t></is></c>'
    + '<c r="E1" t="inlineStr"><is><t>Amount</t></is></c><c r="F1" t="inlineStr"><is><t>Flag</t></is></c><c r="G1" t="inlineStr"><is><t>Phone</t></is></c>'
    + '<c r="H1" t="inlineStr"><is><t>Paid</t></is></c><c r="I1" t="inlineStr"><is><r><t>Rich </t></r><r><t>inline</t></r></is></c></row>')
  rows.push('<row r="2"/>') // a blank row, self-closed
  rows.push('<row r="3"><c r="A3" t="s"><v>5</v></c><c r="C3" t="s"><v>2</v></c><c r="D3" s="1"><v>45537</v></c><c r="E3" s="3"><v>1234.5</v></c>'
    + '<c r="F3" t="b"><v>1</v></c><c r="G3"><v>6.65550183E8</v></c><c r="H3" s="2"><v>45000.4</v></c><c r="I3" s="4"><v>45001</v></c></row>')
  rows.push('<row r="4"><c r="A4" t="s"><v>6</v></c><c r="B4" t="e"><v>#N/A</v></c><c r="C4" t="s"><v>4</v></c><c r="D4" s="2"><v>0</v></c>'
    + '<c r="E4"><f>SUM(E1:E3)</f><v>7</v></c><c r="F4" t="b"><v>0</v></c><c r="G4" t="s"><v>8</v></c><c r="H4" t="s"><v>' + EMPTY + '</v></c></row>')
  rows.push('<row r="5"><c r="B5" t="s"><v>' + EMPTY + '</v></c><c r="C5"/></row>') // a row that is only blanks
  rows.push('<row r="6"><c r="A6" t="s"><v>7</v></c><c r="C6" t="inlineStr"><is><t>  spaced  </t></is></c><c r="E6"><v>-1.5e-3</v></c></row>')
  for (let i = 0; i < N; i += 1) {
    const r = i + 7
    rows.push(`<row r="${r}"><c r="A${r}" t="s"><v>${refFor(i)}</v></c><c r="C${r}" t="s"><v>${EMPTY + 1 + i}</v></c>`
      + `<c r="D${r}" s="1"><v>${44000 + (i % 900)}</v></c><c r="E${r}"><v>${(i * 1.25).toFixed(2)}</v></c></row>`)
  }
  rows.push('<row r="99999"><c r="A99999" t="s"><v>' + EMPTY + '</v></c></row>') // a trailing blank row
  const sheet = '<?xml version="1.0" encoding="UTF-8"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
    + rows.join('\n') + '</sheetData></worksheet>'
  /* sheet1.xml is the tab nobody wants; if it were read, every check below would fail. */
  const decoy = '<?xml version="1.0"?><worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>WRONG SHEET</t></is></c></row></sheetData></worksheet>'
  await writeZip(trickyPath, [
    { name: '[Content_Types].xml', text: CONTENT_TYPES },
    { name: 'xl/workbook.xml', text: WORKBOOK },
    { name: 'xl/_rels/workbook.xml.rels', text: RELS },
    { name: 'xl/styles.xml', text: STYLES },
    { name: 'xl/sharedStrings.xml', text: sst.join('') },
    { name: 'xl/worksheets/sheet1.xml', text: decoy },
    { name: 'xl/worksheets/sheet2.xml', text: sheet },
  ])
}

/* ------------------------------------------------------------------ 2. the big workbook for the import */

const CLIENTS = [['Probe Trading (Pty) Ltd', 'TST1'], ['Karoo Fleet CC', 'KRF1'], ['Somebody Else Holdings', 'SEH1']]
const PER_CLIENT = 40
const refs = CLIENTS.flatMap(([, p]) => Array.from({ length: PER_CLIENT }, (_, i) => `${p}/${String(i + 1).padStart(4, '0')}`))
const included = new Set(refs.filter((r) => !r.startsWith('SEH1')))
const write = (name, text) => { const p = path.join(dir, name); fs.writeFileSync(p, text); return p }
const ACCOUNTS = write('accounts.csv', [
  'Client,Client Prefix,Swordfish Reference,Capital on Default,Surname,Load Date,Current Interest Rate',
  ...CLIENTS.flatMap(([name, p]) => Array.from({ length: PER_CLIENT }, (_, i) =>
    `"${name}",${p},${p}/${String(i + 1).padStart(4, '0')},10000,Mokoena,2025-02-03,24`)),
].join('\n'))
const PAYMENTS = write('payments.csv', 'Swordfish Reference,Payment Date,Payment Amount,Payment Type,Payment Unique ID\n'
  + refs.map((r, i) => `${r},2026-06-15,400,EFT,PU-${i}`).join('\n'))
const INTEREST = write('interest.csv', 'Swordfish Reference,Date From,Date To,Days,Interest Added\n'
  + refs.map((r) => `${r},2026-06-01,2026-06-30,30,25`).join('\n'))

/* The actions as a workbook, as Swordfish's Excel export writes it: references and action names as shared strings,
   each comment its own shared string (so the strings table is big too), dates as date-styled numbers. */
const bigPath = path.join(dir, 'actions.xlsx')
let keptExpected = 0
let sheetBytes = 0
{
  const HEAD = ['Swordfish Reference', 'Action Date', 'Action Name', 'Action Cost (excl VAT)', 'Comment']
  const target = TARGET_MB * 1e6
  /* Decide the lines first (cheaply), so the strings table can be written before the sheet. */
  const fixed = [...HEAD, ...refs, 'Telephone call to debtor']
  const idx = new Map(fixed.map((s, i) => [s, i]))
  const lineBytes = 150
  const lines = Math.ceil(target / lineBytes)
  const refOf = (i) => (i % 100 === 0 ? refs[i % 80] : refs[80 + (i % 40)])
  await writeZip(bigPath, [
    { name: '[Content_Types].xml', text: CONTENT_TYPES },
    { name: 'xl/workbook.xml', text: WORKBOOK },
    { name: 'xl/_rels/workbook.xml.rels', text: RELS },
    { name: 'xl/styles.xml', text: STYLES },
    { name: 'xl/sharedStrings.xml', text: async (push) => {
      await push('<?xml version="1.0" encoding="UTF-8"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">')
      let buf = fixed.map((s) => `<si><t>${esc(s)}</t></si>`).join('')
      for (let i = 0; i < lines; i += 1) {
        buf += `<si><t xml:space="preserve">Spoke to debtor, said "next week" &amp; will call back ${i}</t></si>`
        if (buf.length > 1e6) { await push(buf); buf = '' }
      }
      await push(buf + '</sst>')
    } },
    { name: 'xl/worksheets/sheet2.xml', text: async (push) => {
      const head = '<?xml version="1.0" encoding="UTF-8"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
        + `<row r="1">${HEAD.map((h, c) => `<c r="${col(c)}1" t="s"><v>${idx.get(h)}</v></c>`).join('')}</row>`
      await push(head); sheetBytes += head.length
      let buf = ''
      for (let i = 0; i < lines; i += 1) {
        const r = i + 2
        const ref = refOf(i)
        if (included.has(ref)) keptExpected += 1
        buf += `<row r="${r}"><c r="A${r}" t="s"><v>${idx.get(ref)}</v></c><c r="B${r}" s="1"><v>${43831 + (i % 2000)}</v></c>`
          + `<c r="C${r}" t="s"><v>${idx.get('Telephone call to debtor')}</v></c><c r="D${r}"><v>0</v></c>`
          + `<c r="E${r}" t="s"><v>${fixed.length + i}</v></c></row>`
        if (buf.length > 1e6) { await push(buf); sheetBytes += buf.length; buf = '' }
      }
      buf += '</sheetData></worksheet>'
      await push(buf); sheetBytes += buf.length
    } },
  ])
}
t.ok(`the made-up actions workbook holds ${Math.round(sheetBytes / 1e6)} MB of sheet (${Math.round(fs.statSync(bigPath).size / 1e6)} MB zipped)`, sheetBytes >= TARGET_MB * 1e6)

/* ------------------------------------------------------------------ in the browser */

const handlers = [
  [(u) => u.includes('/auth/v1/user'), () => ({ body: { id: ADMIN.id, email: ADMIN.email } })],
  [(u) => u.includes('/rest/v1/profiles'), () => ({ body: [ADMIN] })],
  [(u) => /\/rest\/v1\//.test(u), () => ({ body: [] })],
  [(u) => /\/rpc\//.test(u), () => ({ body: [] })],
]

const server = await startServer()
const browser = await chromium.launch()
try {
  const { page } = await signedInPage(browser, ADMIN, handlers, [])
  let crashed = false
  page.on('crash', () => { crashed = true })
  await page.goto(`http://127.0.0.1:${PORT}/settings?tab=Data%20Import`, { waitUntil: 'domcontentloaded' })
  await page.getByText('Client Account Summary').first().waitFor({ timeout: 20000 })

  /* 1. Equivalence. The file goes in through a file input so the page holds a real File, as the import does. */
  await page.evaluate(() => {
    const i = document.createElement('input'); i.type = 'file'; i.id = '__xlsx'; document.body.appendChild(i)
  })
  await page.locator('#__xlsx').setInputFiles(trickyPath)
  const got = await page.evaluate(async () => {
    const file = document.getElementById('__xlsx').files[0]
    const { readXlsx } = await import('/src/lib/xlsx.ts')
    const { readXlsxStreamed } = await import('/src/lib/xlsxStream.ts')
    const old = await readXlsx(await file.arrayBuffer())
    const all = await readXlsxStreamed(file)
    const wanted = new Set(['TST1/0001', 'SEH1/0001'])
    const some = await readXlsxStreamed(file, { column: 'Swordfish Reference', wanted })
    const none = await readXlsxStreamed(file, { column: 'No Such Column', wanted })
    const expectSome = old.filter((r) => wanted.has((r['Swordfish Reference'] ?? '').trim()))
    return {
      oldCount: old.length, sample: old.slice(0, 4), header: Object.keys(old[0] ?? {}),
      same: JSON.stringify(all.rows) === JSON.stringify(old),
      firstDiff: (() => { for (let i = 0; i < old.length; i += 1) if (JSON.stringify(all.rows[i]) !== JSON.stringify(old[i])) return { i, old: old[i], got: all.rows[i] }; return all.rows.length === old.length ? null : { lengths: [old.length, all.rows.length] } })(),
      columns: all.columns,
      filteredSame: JSON.stringify(some.rows) === JSON.stringify(expectSome),
      filteredCount: some.rows.length, expectCount: expectSome.length,
      dropped: some.dropped, droppedExpected: old.length - expectSome.length,
      noColumnWhole: JSON.stringify(none.rows) === JSON.stringify(old) && none.dropped === 0,
    }
  })
  console.log(`  tricky workbook: ${got.oldCount} rows; first rows by readXlsx:`, JSON.stringify(got.sample).slice(0, 600))
  t.ok('the tricky workbook has its many rows (so the stream came in pieces)', got.oldCount > 30_000)
  t.ok('readXlsx read the right tab (not the decoy), so the comparison means something', got.header.includes('Swordfish Reference') && !got.header.includes('WRONG SHEET'))
  t.check('the streamed reader gives exactly readXlsx\'s rows', got.firstDiff, null)
  t.ok('...byte for byte', got.same)
  t.check('...and the same headings', JSON.stringify(got.columns), JSON.stringify(got.header))
  t.ok(`filtered to two references, exactly readXlsx's rows for them (${got.filteredCount} of ${got.expectCount})`, got.filteredSame && got.filteredCount > 0)
  /* `dropped` is every sheet row left out, the three blank ones included (rows 2, 5 and 99999), which readXlsx
     never returned at all. Nothing reads the count but a progress line; it is held so it stays a true count. */
  t.check('...and it says how many it left out', got.dropped, got.droppedExpected + 3)
  t.ok('a sheet without the filter\'s column is kept whole, not emptied', got.noColumnWhole)

  /* 2. The big one through the import screen. */
  const pick = async (label, p) => page.locator('label', { hasText: label }).first().locator('input[type=file]').setInputFiles(p)
  await pick('Client Account Summary', ACCOUNTS)
  await pick('Payments', PAYMENTS)
  await pick('Actions performed per Client', bigPath)
  await pick('Interest per Period', INTEREST)
  await page.getByPlaceholder('e.g. Agri Saad, Rinda Roo').fill('Probe, karoo')
  const started = Date.now()
  await page.getByRole('button', { name: 'Read the exports' }).click()
  const go = page.getByRole('button', { name: /^Import \d+ accounts?$/ })
  await Promise.race([go.waitFor({ timeout: 600_000 }), page.getByText(/stopped|failed|error/i).first().waitFor({ timeout: 600_000 })]).catch(() => {})
  const took = Math.round((Date.now() - started) / 1000)
  console.log(`  read a ${Math.round(sheetBytes / 1e6)} MB sheet in ${took} s`)
  t.check('the tab did not crash', crashed, false)
  const label = crashed ? '' : await go.innerText().catch(() => '')
  t.check('two names took both clients\' accounts, and only theirs', label, `Import ${included.size} accounts`)
  if (!crashed && label) {
    const review = await page.locator('body').innerText()
    const fees = Number((/^fees\s*\n\s*([\d  ]+)$/im.exec(review)?.[1] ?? '').replace(/[\s ]/g, '')) || 0
    t.check('every action of the included accounts was kept from the workbook, and none of the other client\'s', fees, keptExpected)
    await t.shot(page, 'xlsx-stream-import')
  } else if (!crashed) {
    console.log('  page said:', (await page.locator('body').innerText({ timeout: 10_000 }).catch(() => '(the page did not answer -- frozen or dead)')).slice(0, 2000))
  }
} finally {
  await browser.close()
  stopServer(server)
  fs.rmSync(dir, { recursive: true, force: true })
}
if (!t.finish('Excel exports read in the background give readXlsx\'s rows, filtered, and a big one no longer kills the tab.')) process.exitCode = 1
