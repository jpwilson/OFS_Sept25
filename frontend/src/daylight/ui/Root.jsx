import { createContext, useContext, useEffect } from 'react'
import '../styles/tokens.css'
import '../styles/base.css'
import '../styles/compat.css'
import { THEME_COLOR, applyScheme, applySchemeQuery, clearScheme, resolve, subscribe } from '../lib/scheme.js'

// ?scheme=dark|light|system|reset, for testing (the boot script in index.html reads it too)
if (typeof window !== 'undefined') applySchemeQuery()

const Nested = createContext(false)

let holders = 0
let savedThemeColor = null
let releaseScheme = null

/**
 * Keeps the page in the new look's scheme while it is on screen (lib/scheme.js): light for every
 * member until dark mode is switched on, else the device's choice. It sets html[data-ofsa-scheme]
 * (styles/tokens.css), the CSS colour scheme and the browser's theme colour, follows a change of
 * choice or of the phone's own setting, and keeps the classic <html data-theme> equal to it.
 * AuthContext.jsx and the classic Settings page set data-theme from the account's saved
 * theme_preference, whose database default is 'dark' (nobody chose it): that would turn the
 * classic pages shown inside the new look dark under a light app bar, so their writes lose,
 * through the MutationObserver. The latest theme the app asked for is put back when the last
 * Root unmounts (a switch to the classic look).
 */
function holdScheme() {
  const html = document.documentElement
  let wanted = html.getAttribute('data-theme')
  let mo = null
  // our own writes, with the records they make dropped, so the observer only sees the app's
  const set = (scheme) => {
    if (html.getAttribute('data-theme') !== scheme) html.setAttribute('data-theme', scheme)
    mo?.takeRecords()
  }
  const apply = () => {
    const scheme = resolve()
    applyScheme(scheme)
    set(scheme)
  }
  if (typeof MutationObserver !== 'undefined') {
    mo = new MutationObserver(() => {
      wanted = html.getAttribute('data-theme')
      set(resolve())
    })
    mo.observe(html, { attributes: true, attributeFilter: ['data-theme'] })
  }
  apply()
  const unsubscribe = subscribe(apply)
  return () => {
    unsubscribe()
    mo?.disconnect()
    clearScheme()
    if (wanted == null) html.removeAttribute('data-theme')
    else html.setAttribute('data-theme', wanted)
  }
}

/** html.ofsa-on and the scheme (data-ofsa-scheme, data-theme, theme colour) while at least one Root is mounted. */
function holdPageLook() {
  const html = document.documentElement
  const meta = document.querySelector('meta[name="theme-color"]')
  if (holders++ === 0) {
    html.classList.add('ofsa-on')
    savedThemeColor = meta?.getAttribute('content') ?? null
    // the boot script may already have painted it dark: the page's own colour is the light one
    if (savedThemeColor === THEME_COLOR.dark) savedThemeColor = THEME_COLOR.light
    releaseScheme = holdScheme()
  }
  return () => {
    if (--holders > 0) return
    html.classList.remove('ofsa-on')
    releaseScheme?.()
    releaseScheme = null
    if (meta && savedThemeColor != null) meta.setAttribute('content', savedThemeColor)
  }
}

/**
 * <Root> wraps every Daylight screen: the .ofsa scope (tokens, base styles, the classic
 * bridge) and html.ofsa-on (page background, colour scheme) while mounted.
 * Nested Roots render their children only, so a seam and the Shell can both use it.
 */
export function Root({ children, className }) {
  const nested = useContext(Nested)
  useEffect(() => {
    if (nested) return
    return holdPageLook()
  }, [nested])
  if (nested) return children
  return (
    <Nested.Provider value={true}>
      <div className={`ofsa${className ? ` ${className}` : ''}`} data-ofsa-root="">
        {children}
      </div>
    </Nested.Provider>
  )
}
