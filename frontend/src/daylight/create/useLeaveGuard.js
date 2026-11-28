// Back from a draft asks first (owner: CREATE). The app uses a plain BrowserRouter, which has
// no blocker, so while a draft is open one extra history entry (the same address, marked in
// its state) sits on top. Back (the button or the iPhone edge swipe) pops only that entry: the
// page stays, the entry goes back on, and onBack() asks "Leave this story?".
//   const leave = useLeaveGuard({ active, onBack })
//   leave(then)   take the extra entry off, then run then() (navigate on, go back further)
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

const KEY = 'ofsDraftGuard'

export function useLeaveGuard({ active, onBack }) {
  const loc = useLocation()
  const navigate = useNavigate()
  const g = useRef({ pushed: false, onGuard: false, released: false, after: null })
  const back = useRef(onBack)
  back.current = onBack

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
