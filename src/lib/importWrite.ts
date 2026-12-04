/**
 * WRITING AN IMPORT'S ROWS SO THAT ONE SLOW OR DROPPED REQUEST DOES NOT COST THE WHOLE RUN (S24 · Raptor H22).
 *
 * THE FIRM, 4 Dec, two clients and 7 178 accounts: "debtor accounts, row 5500: canceling statement due to statement
 * timeout. Taking the partial import back out ALSO failed". A request from the app may run for 8 seconds in the
 * database. The causes of THAT slowness were missing indexes (schema.sql, THE IMPORT AT THE SIZE OF THE REAL BOOK),
 * but the shape of the failure was the screen's: 500 rows a request, and any one refusal threw the run away. Over
 * 2 000 clients are still to come, a run of hours, so:
 *
 *   - A TIMED-OUT PART IS TRIED AGAIN IN HALVES. A statement that timed out wrote nothing (one insert is one
 *     statement, all or nothing), so sending half of it is safe, down to MIN_PART rows.
 *   - A REQUEST THAT NEVER ANSWERED IS SENT AGAIN, a few times, a little later each time. It may in fact have
 *     landed, and then the second send is refused as a duplicate of its own rows -- every row carries an id made
 *     here, so "duplicate key ... _pkey" on a RETRY means the first send arrived, whole. Only then is a duplicate
 *     read as success; on a first send it is the real error it always was.
 *   - Anything else is thrown as it is: a refused row is a fault in the data, and trying again would not mend it.
 *
 * No database here: the caller passes the insert, so check-import-write can hold every branch.
 */
export interface WriteError { message: string }
export type InsertFn<T> = (rows: T[]) => PromiseLike<{ error: WriteError | null }>

export const MIN_PART = 25
const RETRIES = 4

const timedOut = (m: string) => /statement timeout|canceling statement|\b57014\b|upstream request timeout|\b50[234]\b/i.test(m)
const neverAnswered = (m: string) => /failed to fetch|networkerror|network request failed|load failed|fetch failed|ECONNRESET|socket hang up/i.test(m)
const ownDuplicate = (m: string) => /duplicate key value violates unique constraint "[^"]*_pkey"/i.test(m)

export interface WriteOptions {
  size: number
  /** Called after each part lands, with the rows written so far in this call. */
  onProgress?: (written: number) => void
  /** Checked before every request; return true to stop (the caller throws its own message). */
  stopped?: () => boolean
  /** Milliseconds to wait before retry n (1-based). Replaced in checks so they do not sleep. */
  wait?: (attempt: number) => Promise<void>
}

export class WriteStopped extends Error {}

/** Thrown with the index of the first row of the part that failed, so the caller can say which row. */
export class WriteFailed extends Error {
  readonly at: number
  constructor(at: number, message: string) { super(message); this.at = at }
}

const pause = (attempt: number) => new Promise<void>((r) => setTimeout(r, 1500 * attempt))

export async function writeInParts<T>(insert: InsertFn<T>, rows: T[], options: WriteOptions): Promise<number> {
  const wait = options.wait ?? pause
  let written = 0
  let size = Math.max(1, options.size)
  let i = 0
  while (i < rows.length) {
    if (options.stopped?.()) throw new WriteStopped()
    const part = rows.slice(i, i + size)
    let error: WriteError | null = null
    let landed = false
    for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
      if (attempt > 0) await wait(attempt)
      try {
        error = (await insert(part)).error
      } catch (e) {
        /* supabase-js returns its errors; a thrown one is the network underneath it. */
        error = { message: e instanceof Error ? e.message : String(e) }
      }
      if (!error) { landed = true; break }
      if (attempt > 0 && ownDuplicate(error.message)) { landed = true; break }
      if (!neverAnswered(error.message)) break
    }
    if (landed) {
      written += part.length
      i += part.length
      options.onProgress?.(written)
      continue
    }
    const message = error?.message ?? 'no answer'
    if (timedOut(message) && part.length > MIN_PART) {
      /* Nothing of this part was written. Smaller from here on: what was slow once will be slow again. */
      size = Math.max(MIN_PART, Math.floor(part.length / 2))
      continue
    }
    throw new WriteFailed(i, message)
  }
  return written
}

/**
 * TAKING A RUN BACK OUT, IN PARTS, until the database says none of it remains (discard_import_batch_part). A part
 * that times out is asked for again smaller; the count of what has gone is kept across parts.
 */
export async function discardInParts(
  call: (limit: number) => PromiseLike<{ data: unknown; error: WriteError | null }>,
  onProgress?: (gone: number, remaining: number) => void,
): Promise<{ accounts: number; clients: number }> {
  let limit = 200
  let accounts = 0
  for (let guard = 0; guard < 100_000; guard += 1) {
    const { data, error } = await call(limit)
    if (error) {
      if ((timedOut(error.message) || neverAnswered(error.message)) && limit > 10) { limit = Math.max(10, Math.floor(limit / 2)); continue }
      throw new Error(error.message)
    }
    const d = (data ?? {}) as { accounts?: number; remaining?: number; clients?: number }
    accounts += d.accounts ?? 0
    onProgress?.(accounts, d.remaining ?? 0)
    if ((d.remaining ?? 0) === 0) return { accounts, clients: d.clients ?? 0 }
    /* Nothing went and something remains: the function is refusing quietly, and asking again would loop for ever. */
    if ((d.accounts ?? 0) === 0) throw new Error(`${d.remaining} accounts of this import could not be taken out.`)
  }
  throw new Error('Taking the import back out did not finish.')
}
