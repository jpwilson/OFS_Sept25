// Back from a draft asks first (owner: CREATE). The app uses a plain BrowserRouter, which has
// no blocker, so while a draft is open one extra history entry (the same address, marked in
// its state) sits on top. Back (the button or the iPhone edge swipe) pops only that entry: the
// page stays, the entry goes back on, and onBack() asks "Leave this story?". A link (the
// desktop top bar, a name in the preview) asks too: onLink(to) instead of going.
//   const leave = useLeaveGuard({ active, onBack, onLink })
//   leave(then)   take the extra entry off, then run then() (navigate on, go back further)
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

const KEY = 'ofsDraftGuard'

export function useLeaveGuard({ active, onBack, onLink }) {
  const loc = useLocation()
  const navigate = useNavigate()
  const g = useRef({ pushed: false, onGuard: false, released: false, after: null })
  const back = useRef(onBack)
  back.current = onBack
  const link = useRef(onLink)
  link.current = onLink

  // A link to another page would drop the draft without a word (and leave the extra entry
  // behind it in the history): it asks first, as Back does. Same-page and new-tab links go.
  useEffect(() => {
    if (!active) return
    const onClick = (e) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !link.current) return
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname + url.search === window.location.pathname + window.location.search) return
      e.preventDefault()
      e.stopPropagation()
      link.current(url.pathname + url.search + url.hash)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [active])

  useEffect(() => {
    const st = g.current
    const guarded = !!loc.state?.[KEY]
    if (st.released) {
      if (!guarded && st.after) {
        const then = st.after
        st.after = null
        then()
      }
      return
    }
    if (!active) return
    if (guarded) {
      st.onGuard = true
      return
    }
    // back on the plain entry after standing on the guard: the person pressed Back
    if (st.onGuard) {
      st.onGuard = false
      st.pushed = false
      back.current?.()
    }
    if (st.pushed) return // StrictMode runs this twice before the push lands
    st.pushed = true
    navigate(loc.pathname + loc.search + loc.hash, { state: { ...(loc.state || {}), [KEY]: true } })
  }, [active, loc.key]) // eslint-disable-line react-hooks/exhaustive-deps

  return (then) => {
    const st = g.current
    st.released = true
    if (loc.state?.[KEY]) {
      st.after = then || null
      navigate(-1)
    } else then?.()
  }
}

/** Back to the page before the draft, or the feed when the draft was the first page opened. */
export function goBackOut(navigate) {
  const idx = typeof window !== 'undefined' ? window.history.state?.idx : null
  if (idx > 0) navigate(-1)
  else navigate('/feed', { replace: true })
}
