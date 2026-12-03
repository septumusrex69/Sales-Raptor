/**
 * The last definition of every function in schema.sql is the one that is running (Raptor H22, finance review).
 *
 * schema.sql is a log: append-only, so a function changed fifteen times is in it fifteen times. supabase/current/
 * is the database itself, written out by scripts/db-snapshot/snapshot.sh with pg_get_functiondef -- one file per
 * function, nothing typed. This holds the two against each other:
 *
 *   1. every function that is live has a definition in schema.sql, and the LAST one is the live body;
 *   2. the snapshot's files are what the manifest says they are (nobody edited one by hand).
 *
 * WHAT IT WOULD HAVE CAUGHT: S23's mirror bug. A migration copied allocate_payment into schema.sql from a stale
 * copy, so the file's last definition lost the settlement split while staging kept it -- and the production
 * rebuild reads the file. That was found by eye, a week later.
 *
 * COMPARED WITH COMMENTS AND WHITE SPACE TAKEN OUT, because that is how the file and the database honestly differ:
 * a migration applied by editing a live definition in place leaves the same code under different comments.
 *
 * IT READS FILES ONLY. It cannot know the snapshot is stale -- it knows the file and the snapshot disagree, which
 * after a migration means "run snapshot.sh and commit it with the mirror".
 *
 *   node --experimental-strip-types --import ./scripts/qa/tsresolve.mjs scripts/qa/check-function-snapshot.mjs
 */
import fs from 'node:fs'
import crypto from 'node:crypto'

let failed = 0
let passed = 0
function ok(name, actual, detail = '') {
  if (actual === true) passed++
  else { failed++; console.log(`FAIL ${name}${detail ? `\n  ${detail}` : ''}`) }
}

/**
 * LIVE ON STAGING AND NOT IN THIS LINE'S schema.sql, each with why. Not a place to park a surprise: an entry here
 * is a migration somebody applied to the shared staging database from a branch that has not been merged yet.
 */
const KNOWN = {
  /* Raptor H22, WhatsApp kept on the account (branch claude/clever-euler-9lnvdr, not merged into this line). */
  account_whatsapp: 'the WhatsApp branch',
  wa_number_key: 'the WhatsApp branch',
  whatsapp_match_account: 'the WhatsApp branch',
  whatsapp_record_message: 'the WhatsApp branch',
  whatsapp_record_status: 'the WhatsApp branch',
  /* Its list of tables to clear gained the WhatsApp tables on staging, from the same branch. */
  clear_staging: 'the WhatsApp branch',
  /* Raptor H22, 3 Dec: client quotes, invoices and demand letters (branch claude/busy-shannon-g5eo18, not merged here). */
  cancel_client_invoice: 'the client documents branch',
  claim_demand_letter: 'the client documents branch',
  client_quotes_list: 'the client documents branch',
  demand_letters_paid: 'the client documents branch',
  issue_client_invoice: 'the client documents branch',
  next_document_number: 'the client documents branch',
  save_client_quote: 'the client documents branch',
  set_client_quote_status: 'the client documents branch',
  set_document_series: 'the client documents branch',
  /* Its capabilities for those screens were added to the list on staging, from the same branch. */
  role_capabilities: 'the client documents branch',
}

const bare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '').replace(/\s+/g, '').toLowerCase()

const manifest = JSON.parse(fs.readFileSync('supabase/current/manifest.json', 'utf8'))
ok('the snapshot is of staging', manifest.deployment === 'staging', `it says ${manifest.deployment}`)
ok('...and holds the functions', manifest.functions.length > 300, `${manifest.functions.length} listed`)

/* The body of every definition in schema.sql, in file order: `as $tag$ ... $tag$`, whatever the tag. */
const sql = fs.readFileSync('supabase/schema.sql', 'utf8')
const filed = new Map()
const head = /create (?:or replace )?function\s+(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi
for (let m = head.exec(sql); m; m = head.exec(sql)) {
  const as = /\bas\s+(\$[a-z_]*\$)/i.exec(sql.slice(m.index + m[0].length))
  if (!as) continue
  const from = m.index + m[0].length + as.index + as[0].length
  const to = sql.indexOf(as[1], from)
  if (to < 0) continue
  const name = m[1].toLowerCase()
  filed.set(name, [...(filed.get(name) ?? []), bare(sql.slice(from, to))])
}
ok('schema.sql was read', filed.size > 300, `${filed.size} functions found`)

/* The live bodies, read back out of the snapshot's own files -- and held to the manifest on the way. */
const live = new Map()
let edited = []
for (const f of manifest.functions) {
  const path = `supabase/current/functions/${f.name}.sql`
  if (!fs.existsSync(path)) { edited.push(`${f.name}: no file`); continue }
  const text = fs.readFileSync(path, 'utf8')
  const at = text.indexOf(`-- ${f.name}(${f.args})\n`)
  const as = at < 0 ? null : /\bAS\s+(\$[a-z_]*\$)/i.exec(text.slice(at))
  if (!as) { edited.push(`${f.name}(${f.args}): not in its file`); continue }
  const from = at + as.index + as[0].length
  const body = text.slice(from, text.indexOf(as[1], from))
  if (crypto.createHash('md5').update(body).digest('hex') !== f.md5) edited.push(`${f.name}(${f.args}): differs from the manifest`)
  live.set(f.name, [...(live.get(f.name) ?? []), bare(body)])
}
ok('every snapshot file is what the database gave (none edited by hand)', edited.length === 0, edited.slice(0, 8).join('; '))

const missing = []
const stale = []
for (const [name, bodies] of live) {
  const defs = filed.get(name)
  if (!defs) { if (!KNOWN[name]) missing.push(name); continue }
  if (!bodies.includes(defs[defs.length - 1]) && !KNOWN[name]) stale.push(name)
}
ok('every live function is in schema.sql', missing.length === 0,
  `live on staging and not in the file: ${missing.slice(0, 12).join(', ')} -- mirror the migration, or pull the branch that has it`)
ok('schema.sql\'s LAST definition of each function is the live one', stale.length === 0,
  `${stale.slice(0, 12).join(', ')} -- the file's last copy is not what is running. Take the body from staging `
  + '(pg_get_functiondef), not from the file; or, after a migration, run scripts/db-snapshot/snapshot.sh')

/* An exception that no longer applies is taken off the list, or the list stops meaning anything. */
const spent = Object.keys(KNOWN).filter((name) => {
  const defs = filed.get(name)
  return live.has(name) && defs && live.get(name).includes(defs[defs.length - 1])
})
ok('no known exception has quietly stopped being one', spent.length === 0, `${spent.join(', ')} now match: remove them from KNOWN`)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
