// Shared overlay mechanics (owner: F0): portal root inside .ofsa, focus trap, Esc,
// scroll lock, focus return. Used by Sheet, Dialog and Menu. useBackCloses: the phone's Back
// closes the photo viewer and the journey map.
import { useEffect, useRef } from 'react'

let lockCount = 0
let savedOverflow = ''
export function lockScroll() {
  if (lockCount++ === 0) {
    savedOverflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
  }
  return () => {
    if (--lockCount === 0) document.documentElement.style.overflow = savedOverflow
  }
}

/** A <div class="ofsa"> on <body> for overlays, so they keep Daylight tokens outside the tree. */
export function overlayRoot() {
  let el = document.getElementById('ofsa-overlays')
  if (!el) {
    el = document.createElement('div')
    el.id = 'ofsa-overlays'
    el.className = 'ofsa'
    el.style.background = 'transparent'
    document.body.appendChild(el)
  }
  return el
}

/**
 * The phone's Back (the Android button, the iPhone edge swipe) closes a full-screen layer
 * (the photo viewer, the journey map) and leaves the reader where they were. Opening adds one
 * history entry at the same address, carrying the router's own state plus `entry: true`, so
 * it is the same page to the router; Back pops it and closes. Closing any other way (X, swipe
 * down, Esc) takes that entry off again, so the next Back leaves the page as it always did.
 * A link followed from inside the layer should replace the entry (navigate(to, {replace: true})),
 * so Back from there lands on the page itself, with nothing to step over.
 */
export function useBackCloses(open, onClose, entry) {
  const close = useRef(onClose)
  close.current = onClose
  const pending = useRef(0)
  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    clearTimeout(pending.current) // re-run straight after a cleanup (StrictMode): keep the entry
    const h = window.history
    if (!h.state?.[entry]) h.pushState({ ...(h.state || {}), [entry]: true }, '')
    const onPop = () => {
      if (!window.history.state?.[entry]) close.current?.()
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      // closed by X or a swipe: our entry is still on top; step back over it
      pending.current = setTimeout(() => {
        if (window.history.state?.[entry]) window.history.back()
      }, 0)
    }
  }, [open, entry])
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Traps Tab inside ref while open; Esc calls onClose; focus returns to the opener on close. */
export function useModal(open, ref, onClose, { initialFocus } = {}) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const opener = document.activeElement
    const unlock = lockScroll()
    const node = ref.current
    const t = setTimeout(() => {
      const target = (initialFocus && initialFocus.current) || node?.querySelector('[data-autofocus]') || node?.querySelector(FOCUSABLE) || node
      target?.focus?.({ preventScroll: true })
    }, 20)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeRef.current?.()
        return
      }
      if (e.key !== 'Tab' || !node) return
      const items = [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement)
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      clearTimeout(t)
      document.removeEventListener('keydown', onKey, true)
      unlock()
      if (opener && opener.focus && document.contains(opener)) opener.focus({ preventScroll: true })
    }
  }, [open])
}
