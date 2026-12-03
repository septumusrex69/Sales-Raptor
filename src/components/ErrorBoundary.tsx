import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { reportError } from '../lib/errorReporter'
import { isStaleChunkError, reloadOnceForStaleChunk, reloadUnderWay } from '../lib/staleChunk'

/*
 * Without this, one bad record on one page blanks the whole app: React unmounts everything and
 * the collector is left looking at a white screen with no idea whether their last note saved.
 * With it, the sidebar stays, the page says what happened, and we get told.
 */

interface Props { children: ReactNode; resetKey?: string }
interface State { error: Error | null }

class Boundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    /*
     * A TAB THAT OUTLIVED A DEPLOY IS NOT A BUG, AND IT RELOADS ITSELF (Raptor H22, 2 Dec).
     *
     * A screen's file is gone because a newer version went out while this tab was open. RouteError has always
     * handled that: reload once, and if it is still missing say "Raptor has been updated". When this boundary was
     * put round the page (the bug alerts, merged from Main on 1 Dec) it caught the error FIRST -- React hands a
     * render error to the nearest boundary, and the router's own never saw it. So an open tab clicked after a
     * deploy got the red "Something went wrong" box instead of reloading, and the firm was emailed a bug alert for
     * it: one per open tab, per deploy. e2e/stale-chunk failed from that merge on.
     */
    if (isStaleChunkError(error)) {
      reloadOnceForStaleChunk()
      return
    }
    void reportError(error, 'render', { componentStack: info.componentStack ?? undefined })
  }

  componentDidUpdate(prev: Props) {
    // Navigating away is the natural "try again": the next page may be perfectly fine.
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    /* Reloading onto the new version (staleChunk.reloadUnderWay): no red box for the moment in between. */
    if (!isStaleChunkError(this.state.error) && reloadUnderWay()) return null
    /* Still here after the one reload: say what happened, in RouteError's words, and offer the button. */
    if (isStaleChunkError(this.state.error)) {
      return (
        <div role="alert" data-testid="stale-chunk" className="max-w-md mx-auto mt-16 rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
          <h2 className="text-lg font-semibold text-slate-800">Raptor has been updated</h2>
          <p className="mt-2 text-sm text-slate-500">
            This tab was opened on the previous version. Reload to carry on — you stay signed in.
          </p>
          <button type="button" onClick={() => window.location.reload()}
            className="mt-5 text-sm font-semibold px-4 py-2.5 rounded-xl bg-[#142433] text-white hover:bg-[#1c3149]">
            Reload
          </button>
        </div>
      )
    }
    return (
      <div role="alert" data-testid="error-boundary" className="max-w-xl mx-auto mt-16 p-6 rounded-xl border border-red-200 bg-red-50 text-slate-800">
        <h2 className="text-lg font-semibold text-red-800">Something went wrong on this page</h2>
        <p className="mt-2 text-sm">
          The error has been reported automatically. Anything you saved before this happened is safe.
          You can go to another page from the menu, or reload this one.
        </p>
        <pre className="mt-3 text-xs text-red-900/80 whitespace-pre-wrap break-words">{this.state.error.message}</pre>
        <button
          onClick={() => window.location.reload()}
          className="mt-4 px-4 py-2 rounded-lg bg-red-700 text-white text-sm font-medium hover:bg-red-800"
        >
          Reload page
        </button>
      </div>
    )
  }
}

/** Resets itself when the route changes, so one broken page does not stick to the next. */
export function ErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  return <Boundary resetKey={pathname}>{children}</Boundary>
}

/** Outermost catch, for a crash in the layout or a provider -- nothing router-aware above it. */
export function RootErrorBoundary({ children }: { children: ReactNode }) {
  return <Boundary>{children}</Boundary>
}
