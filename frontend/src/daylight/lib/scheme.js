// Light and dark for the new look (owner: dark core; the round's PLAN.md decision 4 and plan A
// section 3). The choice lives on this device only, as localStorage['ofs.theme']: 'system'
// (follow the phone), 'light' or 'dark'. The page carries the result as <html data-ofsa-scheme>,
// which styles/tokens.css reads. The account's old theme_preference is ignored on purpose: its
// database default is 'dark', so it cannot tell who chose dark.
//
// SWITCHED OFF FOR MEMBERS: while SCHEME_ON is false a member who never chose sees light, as
// before, and Settings shows no switch. Testers turn it on per device with ?scheme=dark,
// ?scheme=light or ?scheme=system (stored like a choice; clear it with ?scheme=reset), and the
// capture, overlap and walk scripts with --scheme. The round-2 sweep sets SCHEME_ON = true.
// The boot script vite-seam.mjs writes into index.html reads SCHEME_ON from this file, so
// the first paint and React always agree.
import { useSyncExternalStore } from 'react'
import { COLOR, COLOR_DARK } from '../styles/tokens.js'

export const SCHEME_ON = false
export const THEME_KEY = 'ofs.theme'
export const PREFS = ['system', 'light', 'dark']
/** The browser's theme colour (the bar around the page) for each scheme: the page colour. */
export const THEME_COLOR = { light: COLOR.paper, dark: COLOR_DARK.paper }

const DARK_QUERY = '(prefers-color-scheme: dark)'
const listeners = new Set()
const emit = () => listeners.forEach((fn) => fn())

function stored() {
  try {
    const v = window.localStorage.getItem(THEME_KEY)
    return PREFS.includes(v) ? v : null
  } catch {
    return null
  }
}

/** What this device asked for: 'system' | 'light' | 'dark' (default 'system'). */
export function getPref() {
  return stored() || 'system'
}

function systemDark() {
  try {
    return window.matchMedia(DARK_QUERY).matches
  } catch {
    return false
  }
}

/** The scheme to draw: 'light' | 'dark'. Light for every member until SCHEME_ON, unless this device chose. */
export function resolve(pref = getPref()) {
  if (!SCHEME_ON && !stored()) return 'light'
  if (pref === 'system') return systemDark() ? 'dark' : 'light'
  return pref === 'dark' ? 'dark' : 'light'
}

/** Store a choice ('system' | 'light' | 'dark'), or forget it with null. Every useScheme() follows. */
export function setPref(pref) {
  try {
    if (pref == null) window.localStorage.removeItem(THEME_KEY)
    else if (PREFS.includes(pref)) window.localStorage.setItem(THEME_KEY, pref)
  } catch {}
  emit()
}

/** ?scheme=dark|light|system stores that choice; ?scheme=reset forgets it. Returns true if it changed anything. */
export function applySchemeQuery(search = typeof location === 'undefined' ? '' : location.search) {
  const v = new URLSearchParams(search).get('scheme')
  if (v === 'reset') {
    setPref(null)
    return true
  }
  if (!PREFS.includes(v)) return false
  if (stored() !== v) setPref(v)
  return true
}

/** Puts a scheme on the page: html[data-ofsa-scheme], the CSS colour scheme and the browser's theme colour. */
export function applyScheme(scheme) {
  const html = document.documentElement
  if (html.getAttribute('data-ofsa-scheme') !== scheme) html.setAttribute('data-ofsa-scheme', scheme)
  html.style.colorScheme = scheme
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && meta.getAttribute('content') !== THEME_COLOR[scheme]) meta.setAttribute('content', THEME_COLOR[scheme])
}

/** Takes the scheme off the page again (a switch to the classic look). */
export function clearScheme() {
  const html = document.documentElement
  html.removeAttribute('data-ofsa-scheme')
  html.style.removeProperty('color-scheme')
}

/** Calls fn whenever the resolved scheme may have changed: a choice here, in another tab, or the phone's own setting. */
export function subscribe(fn) {
  listeners.add(fn)
  let mq = null
  try {
    mq = window.matchMedia(DARK_QUERY)
    mq.addEventListener?.('change', fn)
  } catch {}
  const onStorage = (e) => {
    if (e.key === THEME_KEY || e.key === null) fn()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(fn)
    mq?.removeEventListener?.('change', fn)
    window.removeEventListener('storage', onStorage)
  }
}

// one snapshot object per (pref, scheme), so useSyncExternalStore sees a stable value
let snap = null
function snapshot() {
  const pref = getPref()
  const scheme = resolve(pref)
  const on = SCHEME_ON || stored() != null
  if (!snap || snap.pref !== pref || snap.scheme !== scheme || snap.on !== on) snap = { pref, scheme, on }
  return snap
}
const SERVER = { pref: 'system', scheme: 'light', on: SCHEME_ON }

/** {pref, scheme, setPref, on}: on is false while dark mode is switched off for this device. */
export function useScheme() {
  const { pref, scheme, on } = useSyncExternalStore(subscribe, snapshot, () => SERVER)
  return { pref, scheme, on, setPref }
}
