/**
 * Raptor H23 -- A LEAD STAYS A LEAD, AND DEBT COLLECTION IS NEVER A DEAL (Stephan, 10 Dec).
 *
 * "It's as if the leads doesn't stay there. They all just go immediately to deals ... Leads is just
 * everybody that's coming in ... then we need to have leads that are distinguished to be for debt
 * collection services, and then the deals area is purely for the letter of demands, listings, all
 * the other services except the debt collection."
 *
 * Adding a lead used to open a deal for every service ticked. This holds the three parts of the
 * separation: nothing is opened when a lead is added, no screen offers debt collection as a deal,
 * and the board draws quoted services only.
 */
import { readFileSync } from 'node:fs'
import { isDealService, isBoardDeal, isDebtCollectionLead, leadGroup } from '../../src/lib/dealKind.ts'

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
let pass = 0
const failures = []
const ok = (name, cond) => (cond ? pass++ : failures.push(name))

/* The rule itself. */
ok('debt collection is not a deal service', isDealService('Debt Collection') === false)
ok('a letter-of-demand style service is', isDealService('Litigation') && isDealService('Executive Listing') && isDealService('Tracing'))
ok('a handover deal is not on the board, by kind', isBoardDeal({ kind: 'Handover', service: 'Debt Collection' }) === false)
ok('...nor by service where an old deal carries no kind', isBoardDeal({ service: 'Debt Collection' }) === false)
ok('a service deal is on the board', isBoardDeal({ kind: 'Service', service: 'Tracing' }) === true)
ok('a lead asking for debt collection is a debt collection lead', leadGroup({ services: ['Debt Collection'] }) === 'debt-collection')
ok('...also when it asks for another service too', leadGroup({ services: ['Tracing', 'Debt Collection'] }) === 'debt-collection')
ok('a lead asking only for other services is on that list', leadGroup({ services: ['Tracing'] }) === 'services')
ok('a lead that has said nothing is on neither', leadGroup({ services: [] }) === 'undecided' && leadGroup({}) === 'undecided')
ok('an old lead is read off its single service', isDebtCollectionLead({ serviceInterested: 'Debt Collection' }) === true)

/* Adding a lead opens nothing. */
const store = strip(read('src/store/AppStore.tsx'))
const addStart = store.indexOf('const addLead = useCallback')
const addEnd = store.indexOf('const updateLead = useCallback')
ok('addLead is where it was', addStart > 0 && addEnd > addStart)
const addLead = addStart > 0 && addEnd > addStart ? store.slice(addStart, addEnd) : ''
ok('adding a lead inserts no deal', addLead.length > 0 && !/insertRow\('deals'/.test(addLead) && !/setDeals\(/.test(addLead))
ok('...and makes no client for one', addLead.length > 0 && !/ensureLeadCompany\(/.test(addLead))
const leadDealStart = store.indexOf('const addLeadDeal = useCallback')
const leadDeal = leadDealStart > 0 ? store.slice(leadDealStart, leadDealStart + 700) : ''
ok('a deal opened from a lead refuses debt collection', /kindForService\(input\.service\) === 'Handover'\) return undefined/.test(leadDeal))
ok('conversion still records the signed mandate', /kind: kindForService\(entry\.service\)/.test(store) && /mandateSignedAt: nowIso\(\)/.test(store))

/* No deal form offers it. */
const modals = strip(read('src/components/QuickModals.tsx'))
ok('Add Deal on a lead or client lists deal services only',
  /const dealServices = services\.filter\(isDealService\)/.test(modals) && /dealServices\.map\(/.test(modals)
  && !/\{services\.map\(/.test(modals.slice(modals.indexOf('<Modal title="Add Deal"'))))
const quick = strip(read('src/components/layout/QuickAdd.tsx'))
const dealForm = quick.slice(quick.indexOf('export function DealForm'))
ok('Add Deal in the top bar lists deal services only', /services\.filter\(isDealService\)\.map\(/.test(dealForm) && !/\{services\.map\(/.test(dealForm))

/* The board and the list. */
const board = strip(read('src/pages/deals/DealsBoard.tsx'))
ok('the Deals board reads service deals only', /const deals = useMemo\(\(\) => store\.deals\.filter\(isBoardDeal\)/.test(board))
ok('...and takes no other deals off the store', !/const \{ deals,/.test(board))
const list = strip(read('src/pages/leads/LeadsList.tsx'))
ok('the Leads page has the three lists and everybody', ['All leads', 'Debt collection', 'Other services', 'No service yet'].every((l) => list.includes(`label: '${l}'`)))
ok('...filtered by the lead\'s own services', /inEveryGroup\.filter\(\(l\) => leadGroup\(l\) === whichLeads\)/.test(list))
const dash = strip(read('src/pages/Dashboard.tsx'))
ok('the sales dashboard counts open service deals only', /count: openServices\.length/.test(dash))
ok('...and reads the book in play off debt collection leads', /isActiveLead\(l\) && isDebtCollectionLead\(l\)/.test(dash))

/* Which way a lead goes, and where the invoice is raised (Stephan's second note, 10 Dec). */
const leadPage = strip(read('src/pages/leads/LeadDetail.tsx'))
ok('a lead for another service is offered Open deal up front', /wantsService && \(\s*<RecordAction icon=\{Handshake\} label="Open deal"/.test(leadPage))
ok('...and it is the main button only when there is no debt collection on it', /primary=\{!wantsCollection\}/.test(leadPage))
ok('the mandate is put up front only for debt collection, or a lead that has not said',
  /\(wantsCollection \|\| !wantsService\) && \(\s*<RecordAction icon=\{FileSignature\}/.test(leadPage))
const dealPage = strip(read('src/pages/deals/DealDetail.tsx'))
ok('the deal page raises the quote and the invoice', /tab === 'Quotes' && company && <ClientQuotesPanel company=\{company\} \/>/.test(dealPage))
ok('...behind the quoting tick only', /company && canRaiseQuotes\(currentUser\) \? \[\{ id: 'Quotes' as const/.test(dealPage))

if (failures.length) {
  console.error(`check-lead-stays-lead: ${failures.length} failed, ${pass} passed\n  ✗ ${failures.join('\n  ✗ ')}`)
  process.exit(1)
}
console.log(`check-lead-stays-lead: ${pass} passed, 0 failed`)
