/**
 * A SERVER ROUTE THAT TOUCHES AN ACCOUNT ASKS WHAT THE DATABASE WOULD HAVE (Raptor H22, audit).
 *
 * Routes under api/ act as the service role, so no policy is looking: the rule the tables hold
 * (may_assist_account -- the collections side, any desk; not sales, not Read Only) has to be said
 * again in each one. Three do: the ticket raised off an email, the attachment on an account's
 * mail, and the SMS. The list is written in three places, and this holds them together.
 *
 * Run: node scripts/qa/check-account-server-routes.mjs
 */
import fs from 'node:fs'
const read = (p) => fs.readFileSync(new URL('../../' + p, import.meta.url), 'utf8')
let pass = 0
const failures = []
const ok = (name, cond) => { if (cond) pass += 1; else failures.push(name) }
const roles = (text) => [...text.matchAll(/'([A-Z][A-Za-z -]+)'/g)].map((m) => m[1]).sort().join('|')

const schema = read('supabase/schema.sql')
const at = schema.lastIndexOf('create or replace function public.may_assist_account(')
const fn = at < 0 ? '' : schema.slice(at, schema.indexOf('$$;', at))
const dbList = (fn.match(/role in \(([^)]*)\)/) ?? [])[1] ?? ''
ok('may_assist_account is there, with its roles', dbList.length > 0)

const auth = read('api/_lib/auth.ts')
const apiList = (auth.match(/export const ACCOUNT_ROLES = \[([^\]]*)\]/) ?? [])[1] ?? ''
ok('ACCOUNT_ROLES is there', apiList.length > 0)
ok('...and names exactly the roles the database does', dbList.length > 0 && roles(apiList) === roles(dbList))
ok('...sales and Read Only are in neither', !/Sales|Read Only/.test(apiList) && !/Sales|Read Only/.test(dbList))
const works = auth.slice(auth.indexOf('export async function worksAccounts'))
ok('worksAccounts refuses an Inactive profile and a missing one', /!!data && data\.status !== 'Inactive' && ACCOUNT_ROLES\.includes/.test(works))

const sms = read('api/_lib/sms/send.ts')
const smsList = (sms.match(/const collections = \[([^\]]*)\]/) ?? [])[1] ?? ''
ok('the SMS route names the same roles', smsList.length > 0 && roles(smsList) === roles(dbList))

const ticket = read('api/_lib/email/ticket.ts')
const tGuard = ticket.indexOf('await worksAccounts(admin, caller.id)')
ok('the ticket route asks', tGuard > 0 && /worksAccounts\(admin, caller\.id\)\)\) \{\s+res\.status\(403\)/.test(ticket))
ok('...before it reads the email or writes anything', tGuard > 0 && tGuard < ticket.indexOf(".from('account_emails')") && tGuard < ticket.indexOf('.insert('))

const att = read('api/_lib/email/attachment.ts')
const branch = att.slice(att.indexOf('if (accountEmailId && filename)'), att.indexOf('if (mailId)'))
const aGuard = branch.indexOf('await worksAccounts(admin, caller.id)')
ok('the account-mail attachment route asks', aGuard > 0 && /res\.status\(403\)/.test(branch))
ok('...before it opens anybody\'s mailbox', aGuard > 0 && aGuard < branch.indexOf(".from('email_connections')"))
ok('your own mail is still only your own', /\.eq\('id', mailId\)\s+\.eq\('user_id', caller\.id\)/.test(att))

if (failures.length) { console.log(`\n${failures.length} FAILED:\n`); for (const f of failures) console.log('  ✗ ' + f); process.exit(1) }
console.log(`${pass} passed, 0 failed`)
console.log(`
The ticket, the account-mail attachment and the SMS each ask for somebody who works accounts, and
the three lists name the same roles as the database's.`)
