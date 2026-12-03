# Raptor

A CRM and collections system for **Bredell Ferreira**, a South African debt-collection firm.
Sales side (leads, deals, clients) and collections side (the book, the diary, mail, disputes) in
one app.

Read this before changing anything. Most of it is here because getting it wrong once cost real
time, and a few items are here because getting them wrong would cost the firm money or a client.

**SAY WHICH PROJECT AND WHICH HANDOVER, ON EVERYTHING.** The firm's administrator runs more than one
project (Raptor, Remus) and asked, 26 Oct: *"for every little thing, just make sure that ... Remus or
Raptor is mentioned clearly, and then the handoff number. Remus handoff 5 or ... Raptor handoff 6."*
So every session, commit subject, handover file, brief, pull request, scheduled task and reply to him
carries **"Raptor · Handover N"**, where N is the handover the session started from (the session that
started from Handover 12 is S12 and writes Handover 13). Commit subjects start `Raptor H12: ...`.

**"HANDOVER", NOT "HANDOFF" (Stephan, 28 Oct).** He asked for the word to change on every reply, commit
and section from Handover 14 on. Handovers before that say "Handoff" and stay as written. **The file
keeps its name, `HANDOFF.md`**: two checks and Ryno's brief open it by that name, and a renamed file is
one every running session would look for and not find. What is inside it says handover. (Not to be
confused with a handover in the FIRM's sense -- one account a client hands over; see below. The context
always tells them apart: "Raptor · Handover 14" is never an account.)

**Then read `HANDOFF.md`.** This file is the law and moves slowly; HANDOFF.md is where the work
stands today — what shipped last, what the firm has asked for and nobody has started, what they
have not yet decided, and which tools in this repo fail in ways that look like success. It exists
so a new session does not have to read the last one's transcript. Update it before you finish.

---

## The vocabulary is the firm's, not the database's

The single most common mistake is showing a person a column instead of an answer.
`status = 'Active: Unfrozen'` describes how a row got into the table. It says nothing about the
debtor. Four vocabularies exist and they are not interchangeable:

| Layer | Where | What it is |
|---|---|---|
| **Client position** | `src/lib/clientPosition.ts` | The 13 rungs a client is reported on: Paying, Arranged, Broken arrangement, Refusing to pay, Cannot pay, Negotiating, In progress, Tracing, Disputed, Legal, Under administration, Frozen, Closed. **Derived**, never stored. |
| **Account band** | `src/lib/collectorGrade.ts` | Generic / High value (R25 000) / Major (R50 000). Decides who may be given the account. Derived from balance, lifted by a hard position. |
| **Collector grade** | `src/lib/collectorGrade.ts` | Junior → Skilled → Senior → Elite. Set by a team leader, **never computed**. |
| **Diary kind** | `src/lib/diaryPriority.ts` | The work ladder: Broken PTP → New account → PTP due → Callback → Dispute chase → No contact → Trace → Review. Mirrored in SQL by `diary_priority()`. A **campaign call** sits wherever its campaign put it — worked now, above everything — beside the account's own diary date, never instead of it (`callCampaign.ts`). |

**Grade decides WHICH accounts, never HOW MANY.** Company standard is 500 on the book and 50 a
day for everybody; a junior and an elite carry the same volume. Per-person overrides live on
`profiles.book_ceiling` / `diary_capacity` / `diary_reserve`; null means the standard.

**A routine review is the LAST rung, below even a trace.** It is the only kind with no event
behind it.

**A HANDOVER IS ONE ACCOUNT.** The firm, asked directly: *"an endeavour file can have many
handovers, but each handover is an account. If I refer to accounts or I refer to handovers, I'm
referring to the same thing."* Raptor's `handovers` TABLE is the **batch** they arrived in — the
same word for a different thing, which is fine in the database and not on a screen. So a screen
about the batch says **batch**; a screen about one account may say handover. "Import Handover" on
the client page meant "record the numbers for a batch", was singular where the firm means one
account, and imported nothing at all.

---

## Rules that are law, not preference

- **In duplum** (NCA s103(5)) — once in default, interest + fees + costs may not exceed the
  capital outstanding. `in_duplum` and `in_duplum_ceiling` enforce the ceiling; nothing may grow
  non-capital past it.
- **Section 129 is NOT legal action.** It is the statutory demand *before* court. An account on
  Section 129 is `in_progress`, not `legal`. 279 accounts carry it.
- **Annexure B tariff** (`src/lib/annexureB.ts`) prices every chargeable action: email R25, SMS
  R3.50/segment capped at 10 a month, consultation R60, disputes R25, receiving email R13.
  Fees are raised on the action and only become billable once money is recovered.
- **Fees are charged on ACCOUNTS ONLY** — never on leads or deals. The sales side raises nothing.
- **Correspondence with the CLIENT about an account is still charged to the debtor** — R25 under
  item 1(a) on what the liaison sends, R13 under item 6 on the client's reply. Asked whether the
  R13 should go once client mail left the debtor's Emails tab, the firm: *"No, you can just keep it
  there. Because it's correspondence regarding the [debtor's account]."* Where a message is SHOWN
  (`account_emails.correspondent`) and what it COSTS are separate questions; `check-client-
  correspondence` holds the charge ungated on who wrote it.
- **Financial records are immutable** once remittance has run or a payment is processed.
- **IMPORTED HISTORY IS FROZEN AT WHAT WAS IMPORTED.** The firm's own instruction: "what we
  import, the data has to stay exactly like that, because we can't change the remittances that
  has already been passed." Swordfish's figures are what the client was invoiced on, so they are
  the record — not our arithmetic about what they should have been. Where the two differ, write
  Swordfish's and REPORT the difference; `swordfishImport.ts` rule 1 already says this and it is
  the reason it says it. Recalculating an imported fee or commission against a current schedule
  rewrites an invoice a client has already paid.
  **Corrections are the firm's decision, made case by case, never a migration that sweeps.** If a
  discrepancy needs fixing, ask — do not fix it.
- **New charges are priced on the schedule in force on the day of the action**, which from now on
  means 2026. `scheduleFor(date)` decides this and it takes the ACTION's date, never today's —
  a 2019 fee re-read today is still a 2019 fee.
- **Refusing to pay ≠ cannot pay.** One is a legal decision, the other is a pensioner. Never put
  them on one list.

---

## Architecture, and where it bites

**Two data paths, on purpose.** `AppStore` holds the sales side (a few hundred rows a person
edits). The collections book is hundreds of thousands of rows and is queried directly, paged,
with every filter applied in the database. A list that loads the book to count it stops working
the month it matters.

**Hand-written row mappers drop columns silently.** `AuthContext.mapProfileRow` and
`accountBook.toAccount` list every field by hand. A column present in the database, in the type
and in the `select('*')` but missing from the mapper reads as `undefined` for ever and nothing
fails. `diary_capacity` sat in that state for months. `firmSettings.ts` keeps FIVE such lists —
the select, the `Row`, the interface, the mapper and the update — so `check-firm-settings.mjs`
holds all of them against `schema.sql` **in both directions**; a column added to the table and
forgotten in one of them is a failure there rather than a blank trust account on a section 129.

**One clause builder.** `applyAccountFilters()` turns an `AccountQuery` into clauses and both the
list and every bulk action go through it. Written twice they drift, and the failure is not a
wrong list — it is changing accounts nobody saw.

**A letter is typed on the page, and the page is not what is stored.** `LetterPageEditor` is one
contenteditable A4 sheet with the firm's letterhead behind it — the firm asked for the page rather
than a stack of blocks, and there is deliberately no separate preview. `letterToHtml` draws the
model onto it and `documentHtmlToBlocks` reads it back against a closed list of shapes; the
browser's markup is never stored. Two rules follow and neither is optional: **the parse must be
total** — every top-level element contributes a block, so an element nobody recognises cannot take
the rest of the notice with it — and **the sheet is never `transform: scale()`d**, because a
browser hit-tests the caret in unscaled coordinates. A preview may be photographed down; a thing
you type in may not.

**The page breaks are live, and the push is a pixel margin.** `planPageBreaks`
(`src/lib/pageBreaks.ts`) is measured against the rendered sheet on every edit, and any block that
would cross a boundary is given a top margin **in pixels** so its whole box starts on the next
page. Three things there are load-bearing: **a margin, not padding** (padding moves the text and
leaves the box — a bordered table then prints its rule across the letterhead's footer); **pixels,
not millimetres**, because `mmOf` reads only `mm`, which is what keeps the page layout out of the
saved document; and **the collapsed gap added back**, or CSS collapses the push into the existing
margin and every break lands short. The letterhead is `repeat-y`, once per page.

**Anything inserted into the sheet goes in at the TOP LEVEL** —
`insertAtTopLevel`, never `execCommand('insertHTML')`. execCommand leaves the result where the
caret was, so pasting with the cursor in a list nested a whole notice inside the `<ul>`: drawn
correctly, parsed as nothing (`topLevelBlocks` reads depth zero), saved as the blocks it started
with, and gone on the next render. **A string search of the sheet's innerHTML cannot see this** —
assert on the sheet's `children`.

**A paste keeps its shape and still not its markup.** `clipboardToLetterHtml`
(`src/lib/letterPaste.ts`) converts what is on the clipboard **into** the same closed tag set —
rich text through a sanitiser, Markdown through a converter, and an ordinary sentence not at all
(it returns null and the caller inserts plain text). This replaced a plain-text paste, which was
the wrong trade for the way the firm works: a whole section 129 pasted in arrived as forty lines
of body text with "1 YOUR DEFAULT" in the middle of one. **The honesty was never in the plain
text, it was in the closed set** — so do not "fix" this back. Two things it must keep doing:
a `<span class="ltr-n">` copied out of the editor carries the **drawn** section number, which has
to be dropped while the numbering itself survives; and `<style>` contents are not text.

**A PDF can only print Windows-1252.** `letterPdf` draws in the 14 standard PDF faces, which every
reader already has, so the repertoire is fixed and `src/lib/winAnsi.ts` writes it out
(check-win-ansi holds it against pdf-lib character by character). Two kinds of character it cannot
draw, treated oppositely: **invisibles are fixed quietly** — a **tab** above all, because a Word
table copied as plain text separates its cells with tabs, and that is what stopped the firm
attaching a section 129 — while a character that is a **real word** is reported and the build
refuses, because substituting would change what the debtor is told. The **soft hyphen is encodable
and still dropped**: WinAnsi draws it as a real hyphen, mid-word. The **non-breaking space is
kept**, so Rand amounts do not break across lines — and `letterLayout` does not treat it as a
place a line may end, which is the half that actually does the keeping (`\s` includes U+00A0).

**One font is embedded, and only one: Charter**, because the firm asked for it off their own
section 129. `src/lib/charter.ts` carries the argument and `check-charter.mjs` holds it up. The
two reasons the standard-faces rule existed were the licence and the size, and neither survived
for this face: Bitstream's grant lets a public repository ship Charter (the notice in
`public/fonts/charter/LICENCE.txt` **must stay beside the files** — the permission is conditional
on it), and a **subsetted** embed puts a four-page notice at about 17 kB, not the megabyte a full
Unicode embed would cost. **The repertoire did not widen**: Charter is subsetted to Windows-1252,
so winAnsi still decides what a letter may contain. **An embedded face can be missing a character
the encoding has** — `FaceGaps`, and Charter has three: the **non-breaking space is drawn as a
space** (it has no glyph, and a missing glyph prints as a hollow box in the middle of every Rand
amount), the soft hyphen never reaches it, and the **euro is refused** because a currency symbol
is a word. A letter set in anything else is unchanged, and a Charter letter whose font files did
not load **falls back to Times rather than refusing** — a notice in the wrong serif went out; a
notice that would not attach did not.

**An email cannot carry a font, so Charter is asked for and Georgia is what draws.** Gmail,
Outlook and Apple Mail all ignore `@font-face`, so `CHARTER_EMAIL_STACK` names Charter first and
**Georgia second on purpose** — Georgia is Matthew Carter's too, the screen-drawn relative of
Charter, so the attached notice and the covering email are one hand rather than two. Never a
sans-serif in that stack. The picker **says so in the label**; a bare "Charter" there would
promise the firm something a debtor's inbox cannot honour. And the **compose box is now set in
the firm's own face** (`emailBodyCss`, parsed from the very rule that wraps the outgoing message,
so the two cannot drift) — it was the app's sans-serif, which meant where a paragraph ended on
screen had nothing to do with where it ended in the inbox. `emailStyle.ts` holds these apart from
`firmSettings.ts` precisely so a check can import them: firmSettings pulls in the Supabase client
and can only be read back as text. **An SMS has no font at all** — the thing that costs money
there is the non-breaking space, above.

**In an email a blank line is a PARAGRAPH and a single newline is a LINE.** The firm, looking at
a final notice that had gone out: "you should remember the spaces in the email. This is how it
came out." The composer turned every newline into one `<br>`, so four paragraphs of a statutory
notice drew as one block. `emailBodyHtml` (`emailStyle.ts`) splits on blank lines and joins with
`<br><br>` — **two breaks rather than `<p>`**, because a `<p>`'s margin is a default every mail
client picks for itself and two `<br>`s are the one construction all of them draw alike. It also
**escapes**, which it did not: a debtor called "Smit & Seun" put a raw ampersand into the markup
of a legal notice. The stored templates carry the blank lines, so the paragraphing is content the
firm can see and edit rather than a guess in a renderer; **three runs stay tight** — "Label:
value" lines, a numbered list and the colon line above it, and the signature.

**A MERGE FIELD THE BOOK CANNOT ANSWER IS OPTIONAL, AND ITS LINE LEAVES WITH IT.** The firm ran
their first handover workflow and both steps held on day 0: the email because the account had no
identity number, the SMS because the email had not gone. The account was not unusual — **19 668
of the 19 912 live accounts have no ID number, 97% of the book**, and all 32 collections
templates quote it — so the guard that stops a notice going out with `{{debtor_id_masked}}` in it
would have stopped nearly every notice the firm sends. The firm: *"we should account for people
that don't have ID numbers... in all of the writings."* `MergeField.optional` marks such a field
and `renderTemplate` REMOVES it rather than reporting it, so nothing holds. **Two shapes, because
the firm's templates have two**: on a label line of its own (`Identity number: {{…}}`) the whole
line goes, and inside a sentence (`{{debtor_name}}, {{…}}. We emailed you`) only the field and
the comma holding it in go. **It never empties the message** — a template that is nothing but the
optional field holds instead, because an empty SMS still costs the debtor a segment under item
1(c). It is **marked on the FIELD, not per use**: whether a field is answerable is a fact about
the column behind it, and a per-use syntax means remembering it on thirty-two templates. Only
`debtor_id_masked` and `debtor_reg_no` are optional — the same column read two ways — and
`check-optional-fields` holds that list to exactly those two, because a balance or a respond-by
date quietly dropping out of a section 129 is a defective demand. **Cut before the SMS is
measured**, or the segments quoted are for words the debtor never reads.

**A NOTICE NEEDS THE SAME THING DONE A BLOCK AT A TIME.** All four letters — section 129, final
notice, listing notice, intended summons — carry the identity number as a PARAGRAPH of its own
under the debtor's name, and a letter is rendered span by span, so that paragraph *is* the span.
The message rule refuses to empty what it is given (an empty SMS still costs a segment), which
would leave the braces standing on a statutory demand. So `documentWithoutOptional`
(`letterDocument.ts`) takes the block out, and **both renderers run it** — `letterToHtml` for the
screen and `planLetter` for the PDF — **before the page breaks are measured**, because a block
removed afterwards moves every break after it. It is **not a tidy-up pass**: a block goes only if
the removal is what emptied it, so a blank paragraph the author typed as spacing stays exactly
where they put it. `workflowSend` reads the attachment's fields off the thinned document too, so
what is measured is what is drawn.

**A table with no widths is sized to its CONTENT, not split evenly.** `autoColumnWidths`
(`src/lib/tableWidths.ts`) is CSS `table-layout: auto`, near enough — a column is never narrower
than its widest word, never wider than its longest cell on one line, and the slack is shared in
proportion. **The even split it replaced was invisible on screen and wrong on paper**: a bulleted
list pasted out of Word arrives as a table whose first cell is the bullet, a browser shrinks that
column to fit, and the PDF printed a bullet alone in the left half of the page. Whenever the
editor and the PDF disagree, suspect something the browser computes and the layout engine assumes.
(A `•` or `1.` followed by a tab is also now read as a **list** at paste time, which is the
honest half of the same fix.)

**The PDF is the only page-accurate view, so there is a preview of it.** `PreviewPdf` draws it
with **pdf.js onto a canvas, never an `<iframe>`** — Safari on iOS will not render a PDF in one
and the firm works on an iPad. It reads the live draft, not the saved row. The editor's own
pagination is measured in the browser's fonts and can differ from the PDF by a line near a
boundary; this is the one that prints.

**Three directions of money, three places, and mixing any two is found at month end.** A debtor
pays **in** to the firm's TRUST account; a client pays the firm **in** to its BUSINESS account,
for commission still outstanding — both on `firm_settings`. `companies.banking_details` is
neither: remittance goes **out** to the client whose book it is. They are separate columns under
separate headings, and — this is the part that is load-bearing — **offered to separate halves of
the merge vocabulary**. No `collections` field names the business account, and `templateProblems`
refuses a field outside the template's scope, so a section 129 asking for it does not save. The
protection is the closed list, not a warning. Bank and branch code are stored apart at the firm's
instruction; `{{firm_bank}}` still prints them joined, and `bankLine` is the only place that join
happens, because the same account written two ways across two notices reads as two accounts.

**TRUST AND BUSINESS ARE TWO WORKSPACES, NOT TWO TABS.** The firm: *"the trust and the business
should be separated. It shouldn't be in the same tab in finance. It should be like outside, for
example. So the trust, we have one place where we manage the trust and we have another place
outside where we manage the business."* `Finance` is gone as a word — it was the word doing the
damage, because one heading over both books says they are one pot with two drawers. `/trust/*` and
`/business/*`, a sidebar item each, and a `WorkspaceRail` inside each one rather than the six-tab
strip they replaced (*"that pane where you toggle between the top... just make it look messy"*).
**Two ticks, which is what pays for the split**: `finance.view` is unchanged and still gates trust
— it is written into RLS and into live profiles' grants, so renaming it would be a migration about
who may see client money — and `business.view` is new, Administrator-only, and deliberately **not**
`inDatabase` until the first business table arrives with a policy. A bookkeeper capturing supplier
invoices has no business moving client trust money. **Back office changed workspace**, not only
address: it is the firm's own income and spent its life fifth in a strip of trust screens.
**Every `/finance/*` address still redirects** — the payover queue is linked from mail the firm has
already sent.

**THE FIRM MAY SETTLE A CLIENT'S DEBT OUT OF THAT CLIENT'S OWN TRUST MONEY, AND ONLY THAT.** The
firm, working it through: *"now we're taking money for the business out of the trust for somebody
else that owes us, you know, instead of owing the trust. But basically, if they owe the trust, they
owe us so we can do that."* Which is right, and the reason it is right is the whole rule: the firm
is not taking business money out of the trust account in general — it is **reducing what it hands
this client, by what this client owes it**. Settling one client's invoice from another client's
trust credit, from a debtor's overpayment, or from a receipt nobody has placed yet is a trust
shortfall however it is later repaid; those are different people's money in one bank account.
So `client_charges.settlement` is part of the CHARGE (`off_payover` or `invoice`), decided when it
is raised rather than at payover time, and `off_payover` requires that the client has a credit to
take it from. **Where the two books meet is the CLIENT**, not either workspace — the running
statement on the client record — because the firm does not settle "an invoice from trust", it
settles Rinda Roo's invoice from Rinda Roo's money.

**A new account nobody worked is carried into the day, not filed into the backlog.** The firm:
"the remaining 10 should automatically carry over as priority on the next day's diary, not on the
backlog", and the team leader is told. `src/lib/newAccounts.ts` decides it and three things there
are load-bearing. **The date never moves** — re-diarising is what the old system did, and
`diary.ts` says what it cost ("nobody can say how much work was missed last year"); the entry
keeps the day it was always due, because that date is the only evidence of the miss and it is
what the leader's report counts. So the carry happens in the **view** (`DiaryPage` reshapes
`DayOfWork`; nothing writes). **Derived, never stored**, like `isMissed` — a stored flag needs a
nightly job, and a night it does not run is a night the diary lies. **Working days, not 24
hours**, or an account loaded at four on a Friday is late on Saturday morning with nobody in the
building. It applies to **new accounts only** — the two-list diary is deliberate, and this is the
narrow exception the firm asked for. The over-capacity number is **shown, not solved**: ten
carried onto fifty is sixty, and quietly pushing routine reviews out to make it read fifty would
remove the only signal that somebody is underwater.

**EVERYBODY LANDS ON THE COMPANY DASHBOARD, and exactly one screen wears the photograph.** The
firm: *"it's important for everybody in the company to understand that we are a collective. So
it's important to go into the company dashboard as the first thing that you see. And then you
should go to your own stuff."* `/` used to route by role — Administrator to the admin overview,
Communications to theirs, the pre-legal roles to the floor, everybody else to SALES — so a rep
and a collector had no screen in common and nobody could see what the rest of the firm was doing.
`DashboardRouter` now returns `CompanyDashboard` for everyone; what the role decides is where
**Go to my dashboard** goes, and that is `DEPARTMENT_DASHBOARD` in `departments.ts`, derived from
the role and never from the team (the Stefnova glitch, moved onto the button).
`canLeadCollections` (not `canReassign`, which excludes the pre-legal team leader) still decides
who sees the floor's carried accounts rather than only their own.

**THE HERO MOVED HOUSE AND DID NOT CHANGE.** `CollectionsHero` was built for the collections
screen and the firm moved it whole: *"I want the epicness of the collections dashboard, that
picture that we made. That should be the main. When you open the company, you should see
epicness"* — then *"all of the other dashboards can just have the other hero section. There
should only be one very special page."* So the photograph, the four figures over it and the
controls-plus-month-bar **inside** the dark panel belong to `CompanyDashboard`; every department
screen, the collections floor included, wears the ordinary `DashboardHero`. Redrawing the hero
rather than moving it is a change the firm has already sent back once.

**The same figures on two screens, ONE calculation.** The firm asked for the repetition — *"we
can repeat the same figures"* — which is only safe while it is one piece of arithmetic.
`useCollectionsMonth` owns the period, the as-at day, the team filter, the working-day pace and
the sum of everybody's targets; `MonthControls` and `MonthProgress` draw them. Written out on
both pages the failure is not a wrong screen, it is the company dashboard and the floor quietly
disagreeing about what the firm collected this month.

**A department dashboard is read DEPARTMENT → TEAM → ME, and each level says whose it is.** The
firm, of every department: *"their own statistics is important, their team statistics is
important, and their department statistics is important for them to see."* The collections floor
had all three figures on it and named none of them — the "How the work is going" card was the
FLOOR's promise-kept rate drawn in exactly the shape a collector reads as their own, and nobody
can tell those apart by looking harder. `Level` heads each block and `Measures` draws the four
fair figures for whichever it is about. Two rules there: **the team level is the signed-in
person's team, read off the whole floor rather than the filtered view** (a leader inspecting
another team must not find their own section quietly describing somebody else's people), and it
is **absent rather than empty** where somebody has no team — the call centre manager leads every
team and belongs to none, and a panel of dashes reads as a screen that failed. The floor's tables
come **last**: everything above them is already summed, and they are where somebody goes to find
one row.

**The floor has no menu item.** The firm, once the company dashboard landed: *"that tab can be
removed."* It is a department dashboard like the other three, reached from the company screen —
a menu item for one department and none for the rest was the sales dashboard's old privilege in a
new place. **Both routes stay**: `/performance` is what every collector's name on every table
links to, and `/dashboard/collections` is what the button opens.

**No commission and no Annexure B income on the company dashboard, ever.** The condition the firm
attached to one screen for everybody: *"we're not going to be disclosing commission and income
from the Annexure B fees. We'll do that on another place, which is not even for an
administrator."* Every figure on it is the client's money to recover or a count of work.
`check-company-dashboard` asserts the absence, comments stripped first.

**A STEP IS BORN PENDING, AND `held` IS SOMETHING THAT HAPPENED TO IT.** `planRun` used to mark
every `needsRelease` step held on day one, so that a collector could read "day 39 · waits for
you" beside the dates. What the firm saw on their first section 129 was **four notices "waiting
on you" with a Send it now button under each** — the credit bureau listing dated 18 November and
the intended summons dated 2 December, ten weeks out. Pressing one would have told a debtor their
default HAS been listed before it had been. Every other hold is written by the runner on the
morning the step falls due, out of a reason true that morning, and these are no different. The
fact that a step waits for a person lives on the NODE, which is where the library's chart reads
it. **And a release refuses a step before its `due_on`** — the intervals are statutory, "sent
early" on day 39 or day 49 is a misrepresentation, and a guard that lives only in the planner is
one bad row away from telling a debtor something untrue. Overdue still sends: the comparison is
`>`, never `!==`.

**THREE THINGS TAKE AN ACCOUNT OUT OF A WORKFLOW, AND TRACING IS NOT ONE OF THEM.** A promise, a
dispute, payment in full — each is the debtor or the money doing something that makes the next
notice wrong. Tracing was a fourth and the firm removed it: *"the contact details are wrong and
the file went for tracing — no. That can just continue... sometimes we trace and even though we
trace, the email address was right. So it just continues going on to the right email address. The
people just ignore it."* A trace is lodged because a NUMBER or an ADDRESS is wrong; the email the
sequence runs on is usually the one thing still working, and stopping for it rewards not
answering. If tracing does turn up a new address the firm starts again rather than resumes —
*"we can just shoot the new section 129 and press the button again"* — because a paused sequence
resumed weeks later quotes ten business days that ran while nobody could be reached. The list is
written twice, in `EXIT_EVENTS` and in `workflow_exit_account`, and `check-workflow-send` holds
the two against each other in both directions.

**`schema.sql` IS APPEND-ONLY, SO THE LAST DEFINITION IS THE LIVE ONE.** A function a later
migration replaced appears in the file twice, and a check reading it with `indexOf` asserts
against the superseded copy — which is how removing `tracing` failed a check on correct code.
Read the LAST `create or replace function public.<name>(`, never the bare name: the name also
appears in that function's grant, revoke and comment, so a plain `lastIndexOf` lands on a
one-line statement and returns nothing.

**A WORKFLOW STARTS ONE OF TWO WAYS, AND THE SECTION 129 IS THE SECOND.** An `allocated`
workflow starts itself: `workflow_start_on_allocation` fires in the database the first time an
account lands on somebody's desk, once per account and version ever, and that is what the
**Handover** runs on. Everything else was unreachable until `api/_lib/workflow/start` — the
section 129 sequence was eleven steps nothing could create a run for. The firm, asked how it
should work: *"the moment the section 129 is sent out via email, that is when the workflow is
triggered."* So the button that starts it is the press that issues the demand: `start` creates
the run dated today, `planUnplannedRuns` dates the steps in **business** days, and the steps due
on that day are sent **with the caller passed to `runOneStep`**, which is what lifts `needsRelease`
for them. Day 39 (listed) and day 49 (summons) still wait for their own press, because each
asserts a fact that has to be true before it is said. **It refuses a live promise and an open
dispute** — those are exactly the two events that take an account OUT of a workflow, and the exit
triggers cannot see one that already exists, which is this order. Only `by_hand` versions are
offered, only `active` ones, and only where the account has not been through it: **once per
account and version, ever**, because two runs of a statutory sequence is two clocks on one debt.
The browser filters on the same three so a button is never offered and then refused.

**A workflow day is a BUSINESS day, and the unit is on the version.** The firm, of the section
129 sequence: "this is all working days, not normal days." A day number carried no unit and was
read as calendar days everywhere, so day 32 meant a month where the firm meant a month and a half
— and the twenty business days before a credit bureau listing was a third of its real length.
`workflow_versions.day_unit` decides it and `landsOn()` is the only place it is applied. **Business
is 1-based and inclusive** (day 1 is the day the workflow starts, as the firm writes their chart)
and **calendar is 0-based**, unchanged, or every workflow already drawn would silently move. It is
**not** a node's `deadlineUnit`, which is the period a step gives the *debtor*; one clock is the
firm's and the other the debtor's. **The section 129 goes on day 1 and the final notice on day 12,
not day 10** — day 1 + 10 business days is day 11, when the notice period *ends*, and the final
notice opens "the period given in our Section 129 notice has ended".

**`workflow_take_draft` copies a version column by column and has dropped one three times.**
`trigger_kind`, then the three node columns, then `day_unit` — each time giving back a draft that
looked right and meant something else. **Any column added to `workflow_versions` or
`workflow_nodes` must be added to that function in the same migration.**

**THREE numbers live on an account, and only one of them is ours.** `case_number` is **Raptor's**
— unique, never reused, handed out by a sequence, and **the one every notice quotes**.
`account_number` is the creditor's, off the client's handover sheet — except where the sheet
carried none and `suggestReference` generated one in the client's series, which is why it was
labelled "our reference" on the hero while being the client's on most rows. `client_reference` is
the client's own filing. The firm hit that ambiguity twice: *"I see the client ref, but I don't
see the Raptor reference"*, then *"if they use the client reference, it's more difficult to
find"* — and the book agrees, because **the client's reference is not unique: 5,013 of them are
used on more than one account, so 21% of the book cannot be identified by it.** `{{reference}}`
still means what it always meant (the reference the *debtor* knows); `{{case_number}}` is ours.
The SMSs quote ours only, and that swap was free **because the two are the same width** — a
longer case number is a price rise on every SMS, paid by the debtor, under item 1(c).

**SINCE 9 NOV THE CASE NUMBER IS THE CLIENT-CODE REFERENCE (Stephan, S21 · Raptor H19).** *"we will give a client
code, for example ... DRC, and then it should start with the account ... 0001, 0002 ... that should be the only other
reference that is in Raptor"*, and a Swordfish handover *"should take the client initial and the reference that has
been given to it by us before, and then just continue from where it was."* He chose to **replace RAP- everywhere**,
with **four digits** for a client starting fresh. `case_number` keeps its name and every place that prints it;
what it holds is now `DRC0001` / `ACF10085`. The database numbers it (`next_case_number`, trigger
`debtor_accounts_case_number`, locked per code): an account whose `account_number` is already ours keeps it; anything
else takes the next in its client's series; a series keeps its width and grows a digit rather than wrapping. **The
RAP- numbers are gone completely** (Stephan: *"Take the old rep numbers out completely"* -- none reached a real
debtor): no saved copy, no sequence, nothing reads them. **A client with no code cannot have an account opened** --
`next_case_number` refuses and says to give the client a code. Never wider than RAP-100001 was, so no SMS got dearer.

**ONLY THE BIG BOSS DECIDES WHAT GETS BUILT.** Stephan: *"I am the only person that can approve a suggestion for
building Raptor"* -- and, asked what Big Boss meant, *"above admin"*. It is a tick in no role, `raptor.boss`, held by
him; the database refuses approving, declining, reopening a declined request or asking Claude to build without it,
and refuses giving or taking it to anybody who is not already Big Boss. Do not fold it into the Administrator's
template: six Administrators could then approve their own requests, which is what it exists to stop.

**A PAID-UP ACCOUNT GETS ONE LETTER, BY EMAIL, FREE.** *"I don't want to see an SMS go out. It's a waste of money."*
Closing as paid up (or Ready to close's small-balance settle) starts the "Paid-up letter" workflow from
`settle_account`, after every other sequence is stopped. Nothing sent to an account closed paid up or settled is
charged (`planSend.paidUp`): an item 1(a) fee on it would put a balance back on the account the letter says owes
nothing.

**Things that bite:**
- `protect_closed_diary_entries` **silently reverts** edits to `done`/`moved` entries. It does
  not raise.
- `protect_filed_mail_target` reverts link changes on `user_emails` for non-Administrators.
- **One open diary entry per account** — a partial unique index. PostgREST cannot infer a partial
  index for upserts, so a second open entry is refused loudly. That is deliberate.
- **Stored generated columns** (`is_settled`, `diary_entries.priority`, `commission_drift`) are
  computed on write. Changing the function does not recompute existing rows; an UPDATE does.
- `en-ZA` groups thousands with a **non-breaking space** and renders September as **"Sept"**.
  The non-breaking space **costs money in an SMS**: U+00A0 is not in the GSM alphabet, so one
  merged `{{balance}}` drops the whole message to UCS-2 and cuts every segment from 160 characters
  to 70 — a 94-character message going from R3.50 to R7.00, priced per segment under item 1(c).
  `SmsModal` strips it out of the values **the app merged in**, and only those: the box still
  *warns* about a curly apostrophe somebody typed rather than rewriting their words.

---

## Environments

| | Project | Rule |
|---|---|---|
| Staging | `kvkajxpremantdkhmjvb` | Work here. Data is disposable and the firm has said so. |
| Production | `qcvesjzoiznrvunjrqpv` | **Do not write to it casually.** It is behind staging and carries real client money. |

**EVERY ACCOUNT ON STAGING IS A TEST ACCOUNT.** The firm, 20 Oct: everybody testing -- collectors
included -- needs the workflow test clock ("Next step now") on any account, until they say they are
live. So `isTestAccount(account, { staging })` answers yes for every account wherever the database's
own `deployment.kind` is 'staging', and the panel, the advance endpoint and `workflow_test_advance`
all read that same row. Nothing is marked per account: a book reloaded onto staging is testable the
moment it lands. Production's row says 'production' and has no write policy, so none of this reaches
live money. **Do not narrow it back to the `is_test_account` flag without the firm's say-so.**

**This GitHub repo is public.** Real client data must never be committed — no CSV exports, no
screenshots of the book, no database dumps.

**API keys never go in a `VITE_*` variable** — Vite bundles those into client code. Never ask the
user to paste a secret into chat.

**`api/` is at exactly 12 serverless functions -- the Hobby plan's cap.** The team moved to **Pro** (seen 24 Oct), which does not cap at 12, so this is now a habit rather than a wall; check the plan before contorting a route around it. `api/` is also **not typechecked** by
`npm run build` — use a temporary `tsconfig` to check it.

---

## Verifying work

```
npm run qa            # everything: rule checks + a real browser
npm run qa -- --fast  # skip the browser
npm run build         # tsc -b && vite build
npm run lint
```

**THESE RUN IN DEVELOPMENT, NOT IN THE APP.** `npm run qa` is something a person or a build runs
before code ships. Nothing in `src/` or `api/` executes it, nothing watches live data with it, and
it will never notify anybody that a figure in production has gone wrong. What it catches is
somebody BREAKING THE MATHS before it reaches the firm. The protection for money already in the
database is a different thing entirely and lives in the database: the four ledgers have no update
or delete policy, so Postgres refuses — see `check-financial-immutability.mjs`, which exists to
make sure that stays true.

**Two kinds of check, answering different questions:**

- `scripts/qa/check-*.mjs` — pure functions and source read back. Fast, no browser, no network.
  Lib imports need explicit `.ts` extensions. `src/data/mockData` is NOT resolvable from here.
- `scripts/qa/e2e/*.mjs` — the real app in a real Chromium, every request answered from fixtures.
  No database, no credentials, no network; writes a placeholder `.env.local` if none exists.
  This layer exists because a panel once shipped, was provably in the deployed bundle, and was
  invisible — a placement bug no unit check could see.

**The convention that matters: after writing a check, break the thing it guards and confirm it
fails.** A check that passes on broken code is worse than none. Two traps seen here:

- `indexOf` returns `-1`, so an order-only assertion passes vacuously once the guard it orders is
  deleted. Assert presence *before* order.
- Indexing `unplaced[0]` when nothing is unplaced throws a `TypeError` two lines below the check
  that should have reported it. Read defensively.

---

## Working for the sales and marketing team

Some sessions work for the marketer, **Ryno** (Ryno Buitendag; "Reino" in the S13 brief), not for the
firm's administrator. **Ask which at the start if it is not said.**

**EVERYTHING EXCEPT MONEY (Stephan, 27 Oct, widening the 22 Oct sales-only rule):** *"give him access to
anything except the financial or anything that has to do with finances."* A session working for Ryno may
change anything in the app EXCEPT what `.github/CODEOWNERS` owns: trust, business, pay and the People
screens, payments, fees and charges (Annexure B, the charge engine), interest and balances, commission,
payovers and remittance, settlements, the bank -- and the database (`supabase/`), the permissions, this
file and `.github/`. `check-codeowners` holds that list to the files that exist.

**HE BUILDS HIS OWN, DATABASE INCLUDED -- ON STAGING ONLY (Stephan, 28 Oct):** *"he should be able to learn and
build his own stuff. So everything that he needs to do, he needs to do"*, with staging access for his sessions.
So a session working for Ryno MAY apply migrations to **staging** (`kvkajxpremantdkhmjvb`) by the Supabase tool,
under every rule in "Migrations" below (mirror into `schema.sql`, verify the md5, probe destructive SQL in a
rolled-back transaction) -- and it **NEVER writes to production** (`qcvesjzoiznrvunjrqpv`), never creates, alters
or drops a money table, function or policy (the ledgers, trust, payments, fees, commission, payovers, profiles'
permissions), never runs Clear staging, and never touches Vercel or Supabase settings. Staging is shared with the
firm's testers (Camille and others), so nothing it does may remove or rewrite their data. `supabase/` stays owned in
CODEOWNERS: the mirror in his pull request waits for the administrator's review even though staging already has it.
The campaign tables built for him on 28 Oct (`marketing_senders`, `marketing_workflows`, `marketing_workflow_steps`,
`marketing_results_settings`, `marketing_workflow_steps_due`, `marketing_results_due`, the 07:13 timer
`/api/email/marketing-daily` and `marketingDailyTick`) are his to use or change. It works on its own branch from
`claude/sales-raptor-review-p1pzx2` and opens a pull request into it; a pull request that touches an owned
file waits for the administrator's approval, by design. If the work genuinely needs a money change, say so
in the pull request rather than working round it. In the app, Ryno's own login has the money permissions
revoked (finance, business, pay, payments, settlements), on staging since 27 Oct.

**A brief can set one assignment**, and only the administrator writes one: S13 · Campaigns
(`docs/briefs/S13-reino-campaigns.md`, 26 Oct). Where a brief is narrower than the rule above, the rule above
wins (Stephan widened it after the brief was written).

## Working in parallel

Sessions cannot see each other and each starts cold. **One branch per session** — two sessions on
one branch means one force-pushes over the other.

`supabase/schema.sql` is append-only, so two sessions will conflict there on nearly every merge.
Both hunks land at the end; keep both. There is **one shared staging database** (Supabase
branching is a Pro feature), so a migration from one session is live for the other while its
local `schema.sql` does not have the column — and `check-select-columns.mjs` validates against
that file. Pull from the other branch when it complains.

Shared files to touch lightly: `schema.sql`, `types.ts`, `App.tsx`, `AppStore.tsx`, `Sidebar.tsx`,
`package.json`.

---

## Migrations

Apply to staging with the Supabase MCP tool, then **mirror the same SQL into
`supabase/schema.sql`** — it is the checked-in record and the QA scripts read it. Functions are
`security invoker` with `set search_path to 'public'` unless there is a stated reason otherwise.

Probe destructive SQL inside a transaction that rolls back (`raise exception` at the end) before
running it for real.

**Read a function in `supabase/current/functions/`, not in `schema.sql`** (Raptor H22). `schema.sql` is the
log -- `allocate_payment` is in it fifteen times -- and `supabase/current/` is the database itself, one file per
function, written by `scripts/db-snapshot/snapshot.sh` (it only reads staging). **Run it after every migration
and commit it with the mirror**: `check-function-snapshot` holds the file's last definition of each function
against it, which is the check S23's mirror bug needed.

---

## Writing for this codebase

Comments explain **why**, especially where a reasonable person would do it differently — and
where a rule came from the firm, say so. The house style is dense explanatory comments on
non-obvious decisions, not narration of what the next line does. Match it.

User-facing words are the firm's: "Broken promises", not "Failed PTPs"; "No diary date", not
"adrift". A warning that fires when nothing is wrong is worse than no warning, because people
stop reading it.
