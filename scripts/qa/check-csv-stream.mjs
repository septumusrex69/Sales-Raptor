/**
 * The streaming CSV reader gives exactly what the whole-text reader gives (S24 · Raptor H22).
 *
 * The firm's actions export is 386 MB, too big to read whole in a browser tab (csv.ts says why), so the import
 * now streams it through CsvRowStream. The migration's numbers rest on the parser, so the stream is held against
 * parseCsv -- the reader every import before it used -- on the shapes Swordfish actually writes, with the text
 * cut into two pieces at EVERY position, and into one-character pieces. A piece boundary is the only thing the
 * stream has to get right that the whole-text reader never sees: above all a quote inside a quoted field (the
 * closing one, or the first half of a doubled one) as the last character of a piece.
 */
import { parseCsv, CsvRowStream } from '../../src/lib/csv.ts'
import { clientMatcher } from '../../src/lib/swordfishImport.ts'
import { readFileSync } from 'node:fs'

let pass = 0
const failures = []
const check = (label, actual, expected) => {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) { pass += 1; return }
  failures.push(`${label}\n    expected ${e}\n    got      ${a}`)
}

const streamed = (pieces) => {
  const rows = []
  const s = new CsvRowStream((r) => rows.push(r))
  for (const p of pieces) s.push(p)
  s.end()
  return rows
}

const SAMPLES = {
  'plain': 'Swordfish Reference,Action Date,Amount\nTST1/0001,2026/01/02,25\nTST1/0002,2026/01/03,0\n',
  'no newline at the end': 'a,b\n1,2\n3,4',
  'a BOM and a padded header': '﻿ Swordfish Reference , Amount\nX,1\n',
  'CRLF line ends': 'a,b\r\n1,2\r\n3,4\r\n',
  'quoted commas (client names)': 'Client,Ref\n"Smit & Seun, (Pty) Ltd",X1\n',
  'doubled quotes': 'Note,Ref\n"He said ""pay"" today",X1\n"""",X2\n"a""",X3\n',
  'an embedded newline (action comments)': 'Note,Ref\n"line one\nline two\r\nline three",X1\nnext,X2\n',
  'blank lines after the header': 'a,b\n\n1,2\n\n\n3,4\n',
  'a short row and a long row': 'a,b,c\n1\n1,2,3,4\n',
  'an empty quoted field at the end': 'a,b\n1,""\n2,""',
  'a quote closing at the very end': 'a,b\n1,"x"',
  'a lone inch mark mid-field (the firm\'s crash)': 'Ref,Note\nX1,pipe is 5" short\nX2,next line\nX3,a "quoted" word\n',
  'quote after text, then a quoted field': 'a,b\nab"c,"d,e"\n',
  'header only': 'a,b\n',
  'nothing': '',
}

for (const [name, text] of Object.entries(SAMPLES)) {
  const whole = parseCsv(text)
  check(`${name}: one piece`, streamed([text]), whole)
  check(`${name}: one character at a time`, streamed([...text]), whole)
  let bad = null
  for (let cut = 0; cut <= text.length; cut += 1) {
    const got = streamed([text.slice(0, cut), text.slice(cut)])
    if (JSON.stringify(got) !== JSON.stringify(whole)) { bad = { cut, got }; break }
  }
  check(`${name}: cut in two at every position`, bad, null)
}

/* QUOTES ONLY OPEN A FIELD (S24 · Raptor H22): a '"' after the first character is the character itself. One
   comment reading `pipe is 5" short` used to swallow the rest of a 386 MB export into one cell and kill the tab. */
check('a lone inch mark stays in its own row', parseCsv('Ref,Note\nX1,pipe is 5" short\nX2,next line\n'),
  [{ Ref: 'X1', Note: 'pipe is 5" short' }, { Ref: 'X2', Note: 'next line' }])
check('...and a field quoted from its start still reads as quoted', parseCsv('a,b\n1,"x, y"\n'), [{ a: '1', b: 'x, y' }])
/* A field that opens with a quote and never closes stops the read with the line, rather than taking the tab. */
{
  const runaway = 'Ref,Note\nX1,fine\nX2,"never closed\n' + 'X3,more\n'.repeat(200_000)
  const said = (f) => { try { f(); return 'no error' } catch (e) { return e.message } }
  check('a quote never closed names its line (whole text)', /^Line 3 of the file starts a field with a quote mark/.test(said(() => parseCsv(runaway))), true)
  check('...and so does the stream', /^Line 3 of the file starts a field with a quote mark/.test(said(() => streamed([runaway.slice(0, 50), runaway.slice(50)]))), true)
  check('...but a long comment that DOES close is read', parseCsv(`a\n"${'x\n'.repeat(1000)}"\n`).length, 1)
}

/* The header is readable once its line has ended, which is what lets the worker decide whether to filter. */
{
  const s = new CsvRowStream(() => {})
  s.push('Swordfish Reference,Am')
  check('no header until its line ends', s.columns(), null)
  s.push('ount\nX,1\n')
  check('...then the header, trimmed', s.columns(), ['Swordfish Reference', 'Amount'])
}

/* ROWS ARE HANDED OVER AS THEY END, so a caller that keeps some never holds the rest. */
{
  const seen = []
  const s = new CsvRowStream((r) => seen.push(r.Ref))
  s.push('Ref\nA\nB\n')
  check('rows arrive before the end of the text', seen, ['A', 'B'])
}

/* ---------- the client filter the worker keeps lines by ---------- */
/* The worker drops every line whose account the plan will not take, so the two must use ONE rule (clientMatcher). */
check('no names is the whole book', clientMatcher('  '), null)
check('...and so is nothing at all', clientMatcher(undefined), null)
{
  const m = clientMatcher('Probe, karoo; ')
  check('several names, commas or semicolons, any case', ['Probe Trading (Pty) Ltd', 'KAROO FLEET CC', 'Somebody Else'].map(m), [true, true, false])
  check('one name still means "contains", as it always did', clientMatcher('Agri Saad')('Agri Saad Boerdery'), true)
}
{
  const plan = readFileSync(new URL('../../src/lib/swordfishImport.ts', import.meta.url), 'utf8')
  const worker = readFileSync(new URL('../../src/lib/importPlan.worker.ts', import.meta.url), 'utf8')
  check('the plan picks its accounts with clientMatcher', /exports\.accounts\.filter\(\(r\) => inOnly\(r\['Client'\] \?\? ''\)\)/.test(plan), true)
  check('...and the worker keeps lines by the same rule', /clientMatcher\(ask\.options\.only\)/.test(worker), true)
  check('...streaming the big files, not reading them whole', /new CsvRowStream\(take\)/.test(worker) && !/await file\.text\(\)/.test(worker), true)
  /* ONLY THE COLUMNS THE PLAN READS ARE KEPT of the actions export (the firm's crash box: 370 529 of 400 000 lines
     kept, ~1 KB each). The list and the fee loop must agree in BOTH directions: a column read but not kept arrives
     blank on every imported fee, and nothing else would notice. */
  {
    const { ACTION_COLUMNS } = await import('../../src/lib/swordfishImport.ts')
    const loopAt = plan.indexOf('for (const a of exports.actions) {')
    const loopEnd = plan.indexOf('\n  }\n', loopAt)
    const loop = loopAt >= 0 && loopEnd > loopAt ? plan.slice(loopAt, loopEnd) : ''
    const read = [...new Set([...loop.matchAll(/\ba\['([^']+)'\]/g)].map((m) => m[1]))].sort()
    check('the fee loop was found and reads columns', read.length > 5, true)
    check('ACTION_COLUMNS is exactly the columns the fee loop reads', [...ACTION_COLUMNS].sort(), read)
    check('...and the worker keeps only those of the actions export',
      /KEEP_COLUMNS: Record<string, readonly string\[\]> = \{ actions: ACTION_COLUMNS \}/.test(worker)
      && /KEEP_COLUMNS\[f\.key\] \?\? null\)/.test(worker), true)
  }
  /* EXCEL TOO (the firm's exports are "mixed between excel and .csv"): a workbook goes to the worker and is streamed
     and filtered there; the page keeps only the old .xls, to refuse it. e2e/xlsx-stream holds the reader itself. */
  const client = readFileSync(new URL('../../src/lib/importPlanClient.ts', import.meta.url), 'utf8')
  check('a workbook is streamed in the worker, filtered by the same references',
    /readXlsxStreamed\(file, wanted \? \{ column: REF, wanted \} : null, progress\)/.test(worker), true)
  const onPage = /export function readsOnPage[\s\S]*?\n\}/.exec(client)?.[0] ?? ''
  check('...and only the old .xls is left on the page', onPage !== '' && /'\.xls'\)/.test(onPage) && !/xlsx|xlsm/.test(onPage), true)
}

if (failures.length) {
  console.error(failures.join('\n'))
  console.error(`check-csv-stream: ${pass} passed, ${failures.length} failed`)
  process.exit(1)
}
console.log(`check-csv-stream: ${pass} passed, 0 failed`)
