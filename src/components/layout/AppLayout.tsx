import { Outlet, useLocation } from 'react-router-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { notePage } from '../../lib/backLink'
import type { FirmClock } from '../../lib/clock.ts'
import { loadClock } from '../../lib/clockLoad'
import { StagingClockBar } from './StagingClockBar'
import { WorkflowsPausedBar } from './WorkflowsPausedBar'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { TitleSlotProvider } from './TitleSlot'
import { ReminderWatcher } from '../reminders/ReminderWatcher'
import { NewWorkPopup } from '../collections/NewWorkPopup'
import { NewClientPopup } from '../companies/NewClientPopup'
import { ErrorBoundary } from '../ErrorBoundary'

const TITLES: { test: RegExp; title: string }[] = [
  { test: /^\/$/, title: 'Dashboard' },
  { test: /^\/leads\/[^/]+$/, title: 'Lead Details' },
  { test: /^\/leads/, title: 'Leads' },
  { test: /^\/deals\/[^/]+$/, title: 'Deal Details' },
  { test: /^\/deals/, title: 'Deals' },
  { test: /^\/contacts\/[^/]+$/, title: 'Contact Details' },
  { test: /^\/contacts/, title: 'Contacts' },
  { test: /^\/companies\/[^/]+$/, title: 'Client Details' },
  { test: /^\/companies/, title: 'Clients' },
  { test: /^\/tasks/, title: 'Tasks' },
  { test: /^\/requests/, title: 'Requests' },
  { test: /^\/calendar/, title: 'Calendar' },
  { test: /^\/activities/, title: 'Activities' },
  { test: /^\/reports/, title: 'Reports' },
  { test: /^\/settings/, title: 'Settings' },
  /*
   * THE TWO WORKSPACES. Specific before general, as everywhere in this table: /trust/payover
   * would otherwise be headed "Trust" and somebody landing on a payover run from a link would
   * have no idea which screen they were on.
   *
   * The rail says which workspace you are in and this bar says which screen -- the two halves of
   * "where am I", and the reason the rail keeps the workspace's name even when it is folded.
   */
  /* payments-out BEFORE payments: /^\/trust\/payments/ matches it too, and headed it "Payments in". */
  { test: /^\/trust\/payments-out/, title: 'Payments out' },
  { test: /^\/trust\/payments/, title: 'Payments in' },
  { test: /^\/trust\/check/, title: 'Payment history' },
  { test: /^\/trust\/payover/, title: 'Payover runs' },
  { test: /^\/trust\/runs/, title: 'Payover run' },
  { test: /^\/trust\/exceptions/, title: 'To sort' },
  { test: /^\/trust\/statement/, title: 'Bank statement' },
  { test: /^\/trust\/unaccounted/, title: 'Not accounted for' },
  { test: /^\/trust\/clients\/all/, title: 'Client balances' },
  { test: /^\/trust\/clients/, title: 'Clients owe us' },
  { test: /^\/trust\/settings/, title: 'Trust settings' },
  { test: /^\/trust/, title: 'Trust' },
  { test: /^\/business\/expenses/, title: 'Expenses' },
  { test: /^\/business\/back-office/, title: 'Back office' },
  { test: /^\/business/, title: 'Business' },
  { test: /^\/reps\/[^/]+$/, title: 'Rep Performance' },
  /*
   * The two Collections routes, which were missing from this table entirely — so the bar above
   * them carried no heading at all. That mattered less while the panel underneath opened with
   * the word "Collections" in gold; the firm's own design for it does not, and a screen that
   * names itself nowhere is a screen somebody lands on from a link with no idea what they are
   * looking at. The specific route first: /performance/<id> would otherwise match the general
   * one and a collector's own figures would be titled with the whole floor's screen.
   */
  { test: /^\/performance\/[^/]+$/, title: 'Collector' },
  { test: /^\/performance/, title: 'Collections' },
  /* /accounts/workflows now redirects into the library, so it needs no title of its own -- but
     the static-before-dynamic ordering below still matters for anything added later. */
  { test: /^\/accounts\/[^/]+$/, title: 'Account' },
  { test: /^\/accounts/, title: 'Accounts' },
  /* The one query before the board, or /queries/:id would be headed "Disputes" -- and a query
     about a client's handover sheet is precisely not one. Static-before-dynamic, as above. */
  { test: /^\/queries\/[^/]+$/, title: 'Query' },
  { test: /^\/queries/, title: 'Disputes' },
  /* The workflows first: /library/workflows would otherwise be titled "Library", which is the
     same mistake /accounts/workflows was written to avoid one section up. */
  { test: /^\/library\/workflows/, title: 'Workflows' },
  { test: /^\/library\/letterhead/, title: 'Letterhead' },
  { test: /^\/library/, title: 'Library' },
]

export function AppLayout() {
  const location = useLocation()
  // No fallback to 'Dashboard': a route missing from this table would then sit under a heading
  // naming a different page, which is how /accounts spent its first day calling itself Dashboard.
  // An empty heading is visibly unfinished; a wrong one is not.
  const title = TITLES.find((t) => t.test.test(location.pathname))?.title ?? ''
  /* Remembered for the next page's back link (lib/backLink): this page's address and name. */
  useEffect(() => { notePage(location.pathname, location.search, title) }, [location.pathname, location.search, title])

  /*
   * THE FIRM'S CLOCK, READ ONCE PER PAGE LOAD AND BEFORE ANY PAGE DRAWS (prompt 10).
   *
   * Every date decision in the app reads lib/clock, and lib/clock is only right once this has
   * answered -- so the page waits for it. Not long: one small read, and a failure releases the page
   * on the machine's own clock rather than holding it (clockLoad says why that is the right answer).
   */
  const [clock, setClock] = useState<FirmClock | null>(null)
  const [clockRead, setClockRead] = useState(false)
  useEffect(() => {
    let live = true
    void loadClock().then((c) => { if (live) { setClock(c); setClockRead(true) } })
    return () => { live = false }
  }, [])

  /*
   * MAIN'S REAL HEIGHT, as --main-h, for the workspace rails (WorkspaceRail). The only honest
   * source: the staging clock bar, the top bar and a phone's browser chrome all take a share of
   * the window, and a rail sized from 100dvh by subtraction was wrong as soon as one of them was.
   */
  const mainRef = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const el = mainRef.current
    if (!el) return
    const set = () => document.documentElement.style.setProperty('--main-h', `${el.clientHeight}px`)
    set()
    const observer = new ResizeObserver(set)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <TitleSlotProvider>
      <div className="app-layout flex h-dvh w-full overflow-clip">
        <Sidebar />
        <div className="app-content flex-1 flex flex-col min-w-0">
          <StagingClockBar clock={clock} />
          <WorkflowsPausedBar />
          <Topbar title={title} />
          <main ref={mainRef} className="app-main flex-1 overflow-y-auto p-6">
            <ErrorBoundary>{clockRead ? <Outlet /> : null}</ErrorBoundary>
          </main>
        </div>
        {/*
          Mounted around every page, not on the account it belongs to. A reminder that only
          appeared on that account would be useless by definition — the whole point is that an
          hour has passed and you are somewhere else.
        */}
        <ReminderWatcher />
        {/*
          Also around every page, and for the same reason: a clerk is told that seven accounts
          landed wherever they happen to be, not only if they think to open the book. It decides
          for itself whether there is anything to say — see newWorkPopup, which is null nearly
          always.
        */}
        <NewWorkPopup />
        <NewClientPopup />
      </div>
    </TitleSlotProvider>
  )
}
