import { useEffect, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import styles from './InstallPrompt.module.css'

/**
 * "Get the OFS app": how to put Our Family Socials on the home screen (or install it on a
 * computer). OFS is the name the app has under its icon (manifest short_name).
 *
 * When it opens: once on its own (iPhone and iPad 3 seconds in; Android and desktop Chrome or
 * Edge when the browser offers an install), and whenever someone picks "Install the app" in a
 * menu. "Got it" / "Not now" stops it opening on its own (localStorage).
 *
 * Where it shows: only inside the signed-in app, never on the landing, marketing, legal,
 * sign-in, share or public story pages, and never over what someone is reading.
 *  - The new look's shell draws it docked above the tab bar, keeping room for it at the foot
 *    of the page (daylight/shell/Shell.jsx, InstallDock), and tells this component to stand
 *    down while it is mounted (useInstallHost).
 *  - The classic look gets the card below, on its app pages, for a signed-in member who asks
 *    for it from a menu (it floats over the page there, so it does not open on its own).
 *
 * The steps fit the browser. Chrome, Firefox and Edge on an iPhone add to the home screen from
 * their own Share menu (iOS 16.4 and later), so no one is sent to another browser.
 */

const DISMISS_KEY = 'pwa-install-dismissed'

// one store for the whole app: the controller below fills it, the shell's dock reads it
let deferred = null // the browser's beforeinstallprompt event (Chrome, Edge, Samsung Internet)
let hosts = 0
let state = { open: false, via: null, platform: 'desktop', canInstall: false, installing: false, hosted: false }
const subs = new Set()
function set(patch) {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}
const read = () => state

/** {open, via: 'auto'|'menu', platform, canInstall, installing, hosted} */
export function useInstall() {
  return useSyncExternalStore(subscribe, read, read)
}

/** While mounted, the new look's shell draws the prompt and this file's card stands down. */
export function useInstallHost() {
  useEffect(() => {
    hosts += 1
    set({ hosted: true })
    return () => {
      hosts -= 1
      set({ hosted: hosts > 0 })
    }
  }, [])
}

/** 'ios-safari' | 'ios-chrome' | 'ios-other' | 'android' | 'mac-safari' | 'desktop' */
export function detectPlatform(ua = '', touchPoints = 0) {
  const ios = /iPad|iPhone|iPod/.test(ua) || (touchPoints > 1 && /Macintosh/.test(ua))
  if (ios) {
    if (/CriOS/.test(ua)) return 'ios-chrome'
    if (/FxiOS|EdgiOS|OPiOS|GSA\//.test(ua)) return 'ios-other'
    return 'ios-safari'
  }
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh/.test(ua) && /Version\/[\d.]+.*Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'mac-safari'
  return 'desktop'
}

export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true
}

function wasDismissed() {
  try {
    return !!localStorage.getItem(DISMISS_KEY)
  } catch {
    return false
  }
}

/** "Got it" / "Not now": close it, and do not open it on its own again. */
export function dismissInstall() {
  set({ open: false })
  try {
    localStorage.setItem(DISMISS_KEY, 'true')
  } catch {
    /* private mode: this visit only */
  }
}

/** The browser's own install prompt, where it offered one. */
export async function installNow() {
  const ev = deferred
  if (!ev) return
  set({ installing: true })
  ev.prompt()
  const { outcome } = await ev.userChoice
  deferred = null
  set({ installing: false, canInstall: false, ...(outcome === 'accepted' ? { open: false } : {}) })
}

/** The steps for this browser: {text} or, with Share, {share: true, before, after}; install: a one-tap Install exists. */
export function installSteps(platform, canInstall) {
  if (canInstall) return { install: true, text: platform === 'android' ? 'Add it to your home screen in one tap.' : 'Install it on this computer in one click.' }
  if (platform === 'ios-safari') return { share: true, before: 'Tap', after: 'Share, then Add to Home Screen.' }
  if (platform === 'ios-chrome') return { share: true, before: 'Tap', after: 'Share in the address bar, then Add to Home Screen.' }
  if (platform === 'ios-other') return { share: true, before: 'Open', after: "your browser's Share menu, then tap Add to Home Screen." }
  if (platform === 'android') return { text: "Open your browser's menu, then tap Add to Home screen or Install app." }
  if (platform === 'mac-safari') return { text: 'In Safari, choose File, then Add to Dock.' }
  return { text: "In Chrome or Edge, choose Install in the address bar or the browser's menu." }
}

/** The steps as a line of text, with the Share glyph where the step names it. */
export function InstallSteps({ platform, canInstall, className }) {
  const s = installSteps(platform, canInstall)
  if (!s.share) return s.text
  return (
    <>
      {s.before}{' '}
      <svg className={className || styles.shareIcon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 15V4M7.5 8.5L12 4l4.5 4.5" />
        <path d="M5 13v6.5h14V13" />
      </svg>{' '}
      {s.after}
    </>
  )
}

// the classic look's own pages: not the landing, sign-in, invitation, share, legal or marketing pages
const NOT_APP = /^\/($|login|signup|auth\/|demo-login|reset-password|join\/|share\/|privacy|terms|contact|pricing|faq|blog|about|features|alternatives|compare\/|checkout)/
const classicAppPage = (pathname) => !NOT_APP.test(pathname)

/** Mounted once (App.jsx): listens for the moments to open, and draws the classic look's card. */
function InstallPrompt() {
  const st = useInstall()
  const { user } = useAuth() || {}
  const { pathname } = useLocation()

  useEffect(() => {
    const platform = detectPlatform(navigator.userAgent || '', navigator.maxTouchPoints || 0)
    set({ platform })
    if (isStandalone()) return
    const timers = []
    const openSoon = (ms) => timers.push(setTimeout(() => !wasDismissed() && set({ open: true, via: 'auto' }), ms))
    // an iPhone or iPad has no install event: open once, a few seconds in
    if (platform.startsWith('ios')) openSoon(3000)
    // Chrome, Edge and Samsung Internet offer an install: keep it for the Install button
    const onOffer = (e) => {
      e.preventDefault()
      deferred = e
      set({ canInstall: true })
      openSoon(2000)
    }
    const onInstalled = () => {
      deferred = null
      set({ open: false, canInstall: false })
    }
    // "Install the app" in a menu
    const onAsk = () => set({ open: true, via: 'menu' })
    window.addEventListener('beforeinstallprompt', onOffer)
    window.addEventListener('appinstalled', onInstalled)
    window.addEventListener('show-install-prompt', onAsk)
    return () => {
      timers.forEach(clearTimeout)
      window.removeEventListener('beforeinstallprompt', onOffer)
      window.removeEventListener('appinstalled', onInstalled)
      window.removeEventListener('show-install-prompt', onAsk)
    }
  }, [])

  if (st.hosted || !st.open || st.via !== 'menu' || !user || !classicAppPage(pathname)) return null

  return (
    <div className={styles.banner} role="region" aria-label="Get the OFS app">
      <div className={styles.content}>
        <div className={styles.iconSection}>
          <img src="/icons/icon-192x192.png" alt="" className={styles.appIcon} />
        </div>
        <div className={styles.textSection}>
          <h3 className={styles.title}>Get the OFS app</h3>
          <p className={styles.instructions}>
            <InstallSteps platform={st.platform} canInstall={st.canInstall} />
          </p>
        </div>
        <div className={styles.actions}>
          {st.canInstall && (
            <button className={styles.installButton} onClick={installNow} disabled={st.installing}>
              {st.installing ? 'Installing...' : 'Install'}
            </button>
          )}
          <button className={styles.dismissButton} onClick={dismissInstall}>
            {st.canInstall ? 'Not now' : 'Got it'}
          </button>
        </div>
      </div>
    </div>
  )
}

export default InstallPrompt
