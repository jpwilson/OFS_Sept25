// The Daylight shell (owner: F0). PLAN-DAYLIGHT 2.1.
// Desktop (900px and up): a white 64px top bar with the wordmark, Stories / Map / Family,
// people search, the bell, a solid "New story" button and the avatar menu.
// Phone: a 52px top bar (wordmark, search, bell) and a bottom tab bar (Stories, Map, New,
// Family, You) with safe-area padding. Pages hide parts of it with useChrome().
// It mounts the existing WelcomeModal, TrialBanner and FeedbackWidget unchanged, draws a
// small footer and the "Get the OFS app" prompt in the new look (InstallDock),
// and keeps the demo-account banner and the open-ai-create event from Layout and Header.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import TrialBanner from '../../components/TrialBanner.jsx'
import WelcomeModal from '../../components/WelcomeModal.jsx'
import FeedbackWidget from '../../components/FeedbackWidget.jsx'
import { InstallSteps, dismissInstall, installNow, useInstall, useInstallHost } from '../../components/InstallPrompt.jsx'
import { Root } from '../ui/Root.jsx'
import { Button } from '../ui/Button.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Avatar } from '../ui/Avatar.jsx'
import { Menu, MenuList } from '../ui/Menu.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { signOutHere } from '../auth/lib/client.js'
import { useNotificationCounts } from '../lib/data.js'
import { useDesktop } from '../lib/capability.js'
import { useStoryChrome } from '../../landing/pages/chrome.js'
import { Pin } from '../../landing/close/Wordmark.jsx'
import { biz } from '../../landing/content/business.js'
import { ChromeContext, STORIES_RESELECT } from './chrome.js'
import { NewChoices, NewSheet } from './NewMenu.jsx'
import { SearchSheet } from './SearchSheet.jsx'
import { useHideAppearance } from './hideAppearance.js'
import s from './Shell.module.css'
import light from './classicLight.module.css'

const isInstalledPWA = () =>
  typeof window !== 'undefined' && (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true)

export function familyItems() {
  return [
    { label: 'Family tree', to: '/family-tree', icon: 'family' },
    { label: 'Sharing and groups', to: '/groups', icon: 'people' },
    { label: 'Tags', to: '/tags', icon: 'user', note: 'People without an account, and pets' },
  ]
}

function youItems({ user, isSuperuser, navigate, logout }) {
  const free = user?.subscription_tier === 'free'
  return [
    { label: 'Your profile', to: `/profile/${user.username}`, icon: 'user' },
    { label: 'Settings', to: '/settings', icon: 'settings' },
    { label: free ? 'Go Premium' : 'Plan and billing', to: '/billing', icon: 'sparkle' },
    { label: 'Notifications', to: '/notifications', icon: 'bell' },
    { divider: true },
    { label: "What's new", to: '/blog', icon: 'info' },
    { label: 'FAQ', to: '/faq', icon: 'help' },
    { label: 'Send feedback', icon: 'comment', onClick: () => window.dispatchEvent(new Event('open-feedback')) },
    isInstalledPWA()
      ? { label: 'Install the app (FAQ)', to: '/faq', icon: 'download' }
      : { label: 'Install the app', icon: 'download', onClick: () => window.dispatchEvent(new Event('show-install-prompt')) },
    isSuperuser ? { label: 'Admin', to: '/admin', icon: 'lock' } : null,
    { divider: true },
    // "Use the previous look" was removed for the production release; ?look=classic still
    // works (lib/look.js) and a page that fails offers it (seam/shared.jsx).
    {
      label: 'Log out',
      icon: 'logout',
      onClick: async () => {
        // This browser only: the phone and the iPad stay signed in (docs/app/AUTH.md decision 9).
        // Home in place of this page, inside the sign-out, so it never passes through /login.
        await signOutHere(logout, () => navigate('/', { replace: true }))
      },
    },
  ]
}

/** A stored session (the same test the marketing frame and index.html's boot script make). */
function sessionHint() {
  try {
    const ls = window.localStorage
    if (ls.getItem('token')) return true
    for (let i = 0; i < ls.length; i++) if (/^sb-.*-auth-token$/.test(ls.key(i) || '')) return true
  } catch {
    return false
  }
  return false
}

/**
 * A fade with a chevron at the foot of a sheet's list while more of it is below the fold (the
 * You sheet on a short phone: Admin and Log out). Gone once the list reaches its end. Sits in
 * the sheet's scrolling body, so it follows that body's scroll.
 */
function MoreBelow() {
  const ref = useRef(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const scroller = ref.current?.parentElement
    if (!scroller) return
    const check = () => setMore(scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight > 8)
    check()
    scroller.addEventListener('scroll', check, { passive: true })
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(check)
    ro?.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', check)
      ro?.disconnect()
    }
  }, [])
  return (
    <div ref={ref} className={s.moreBelow} data-on={more || undefined} aria-hidden="true">
      <Icon name="chevron-down" size={20} />
    </div>
  )
}

// The footer's links: a member's (no Pricing for someone who already pays) and a visitor's.
// Every one is a page that exists; nothing points at an account we do not run.
const MEMBER_LINKS = [
  { to: '/blog', label: "What's new" },
  { to: '/faq', label: 'FAQ' },
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms of Service' },
  { to: '/contact', label: 'Contact' },
]
const VISITOR_LINKS = [
  { to: '/', label: 'Home' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/faq', label: 'FAQ' },
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms of Service' },
  { to: '/contact', label: 'Contact' },
]

/** The app's footer in the new look: one row of links and the copyright, under every app page. */
function AppFooter({ member }) {
  return (
    <footer className={s.appFooter} data-ui="app-footer">
      <div className={s.appFooterInner}>
        <nav aria-label="Footer">
          <ul className={s.footLinks}>
            {(member ? MEMBER_LINKS : VISITOR_LINKS).map((l) => (
              <li key={l.to}>
                <Link to={l.to} className={s.footLink}>
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <p className={s.footSmall}>
          <Pin className={s.footPin} />
          {biz('copyright')}
        </p>
      </div>
    </footer>
  )
}

/**
 * "Get the OFS app", docked: on a phone it sits on the tab bar, solid, and the page keeps room
 * for it at its foot (the tab spacer and --a-bottom-clear grow by its height), so it never
 * covers what someone is reading; on a desktop it is a strip under the top bar. Only on the
 * signed-in app's own pages: the shell decides where it may show.
 */
function InstallDock({ place }) {
  const st = useInstall()
  const ref = useRef(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || place !== 'tabs') return
    const html = document.documentElement
    const put = () => html.style.setProperty('--ofsa-dock-h', `${Math.ceil(el.getBoundingClientRect().height)}px`)
    put()
    html.setAttribute('data-ofsa-dock', '')
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(put)
    ro?.observe(el)
    return () => {
      ro?.disconnect()
      html.removeAttribute('data-ofsa-dock')
      html.style.removeProperty('--ofsa-dock-h')
    }
  }, [place, st.open])
  // asked for from the menu while far down a page: bring the desktop strip into view
  useEffect(() => {
    if (st.open && st.via === 'menu' && place === 'top') window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [st.open, st.via, place])
  if (!st.open) return null
  return (
    <div ref={ref} className={place === 'tabs' ? `${s.dock} ${s.dockTabs}` : `${s.dock} ${s.dockTop}`} role="region" aria-label="Get the OFS app" data-ui="install-dock">
      <div className={s.dockInner}>
        <img src="/icons/icon-192x192.png" alt="" width="40" height="40" className={s.dockIcon} />
        <div className={s.dockText}>
          <p className={s.dockTitle}>Get the OFS app</p>
          <p className={s.dockSteps}>
            <InstallSteps platform={st.platform} canInstall={st.canInstall} className={s.dockShare} />
          </p>
        </div>
        <div className={s.dockActs}>
          {st.canInstall ? (
            <Button onClick={installNow} busy={st.installing}>
              Install
            </Button>
          ) : null}
          <Button variant="ghost" onClick={dismissInstall}>
            {st.canInstall ? 'Not now' : 'Got it'}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Wordmark({ to, onClick }) {
  return (
    <Link to={to} onClick={onClick} className={s.wordmark} aria-label="Our Family Socials, home">
      {/* the brand's journey pin, the same mark as the landing page and the sign-in pages */}
      <Pin className={s.mark} />
      <span className={s.wordText}>Our Family Socials</span>
    </Link>
  )
}

export default function Shell({ override }) {
  const auth = useAuth() || {}
  const { user, isDemoAccount, isSuperuser, logout, loading: authLoading } = auth
  const navigate = useNavigate()
  const loc = useLocation()
  const navType = useNavigationType()
  // Arriving at a page by a link starts it at the top; Back and Forward (POP) keep their place.
  // The router keeps the window's scroll across routes, so without this a story opened from far
  // down the feed would open mid-story.
  useLayoutEffect(() => {
    if (navType !== 'POP') window.scrollTo(0, 0)
  }, [loc.pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  const desktop = useDesktop()
  const counts = useNotificationCounts()
  useInstallHost()
  const [sheet, setSheet] = useState(null) // 'new' | 'search' | 'you' | 'family' | null

  // pages push overrides (useChrome); the latest wins
  const [stack, setStack] = useState([])
  const chrome = useMemo(() => Object.assign({ tabBar: true, topBar: true, footer: true }, ...stack.map((x) => x.opts)), [stack])
  const ctx = useMemo(
    () => ({
      push(opts) {
        const entry = { opts }
        setStack((st) => [...st, entry])
        return () => setStack((st) => st.filter((x) => x !== entry))
      },
    }),
    [],
  )

  // The Header's open-ai-create event (FeedbackWidget sends it) now opens the photo flow.
  useEffect(() => {
    const go = () => navigate('/create?from=photos')
    window.addEventListener('open-ai-create', go)
    return () => window.removeEventListener('open-ai-create', go)
  }, [navigate])
  useEffect(() => setSheet(null), [loc.pathname, loc.search])

  const onFeed = loc.pathname === '/feed'
  const onMap = onFeed && new URLSearchParams(loc.search).get('view') === 'map'
  const onStories = onFeed && !onMap
  const onProfile = user && loc.pathname === `/profile/${user.username}`
  const onFamily = ['/family-tree', '/groups', '/tags', '/relationships'].includes(loc.pathname)
  useHideAppearance(loc.pathname === '/settings')
  const canCreate = user && !isDemoAccount
  const homeTo = user ? '/feed' : '/'

  const storiesClick = useCallback(
    (e) => {
      if (!onStories) return
      e.preventDefault()
      window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
      window.dispatchEvent(new Event(STORIES_RESELECT))
    },
    [onStories],
  )

  const you = user ? youItems({ user, isSuperuser, navigate, logout }) : []
  const showTabs = !!user && chrome.tabBar && !desktop
  // The marketing pages (pricing, FAQ, features, about, the comparisons) come in the landing's
  // own frame, which draws its footer for everyone and its nav for visitors. A visitor sees
  // that frame alone: no app bar, no app footer. A member keeps the app's bar and tabs to get
  // around, and the frame's footer is the one footer.
  const marketing = useStoryChrome()
  const visitor = marketing && !user && !(authLoading && sessionHint())
  // the frame's footer offers Log in and Start free: a member does not need them
  const member = marketing && !!user
  // "Get the OFS app": inside the signed-in app only, never on a marketing page. On a phone it
  // docks on the tab bar (a page with its own bars, such as a phone story, shows it once the
  // member is back on a tabbed page); on a desktop it is a strip under the top bar.
  const dock = !user || marketing ? null : showTabs ? 'tabs' : desktop && chrome.topBar ? 'top' : null
  useLayoutEffect(() => {
    if (!member) return
    document.documentElement.classList.add('ofsa-member-page')
    return () => document.documentElement.classList.remove('ofsa-member-page')
  }, [member])

  return (
    <Root className={s.shell}>
      <ChromeContext.Provider value={ctx}>
        <a href="#ofsa-main" className={s.skip}>
          Skip to content
        </a>
        <WelcomeModal />
        {isDemoAccount && (
          <div className={s.demo} role="note">
            You're viewing a demo.{' '}
            <button
              type="button"
              onClick={async () => {
                await signOutHere(logout, () => navigate('/login?signup=true', { replace: true }))
              }}
            >
              Create your own account
            </button>
          </div>
        )}
        <div className={s.trial}>
          <TrialBanner />
        </div>

        {chrome.topBar && !visitor && (
          <header className={s.bar} data-ui="topbar">
            <div className={s.barInner}>
              <Wordmark to={homeTo} onClick={storiesClick} />
              {user && desktop ? (
                <nav className={s.nav} aria-label="Main">
                  <Link to="/feed" className={s.navLink} aria-current={onStories ? 'page' : undefined} onClick={storiesClick}>
                    Stories
                  </Link>
                  <Link to="/feed?view=map" className={s.navLink} aria-current={onMap ? 'page' : undefined}>
                    Map
                  </Link>
                  <Menu
                    label="Family"
                    items={familyItems()}
                    trigger={(p, open) => (
                      <button type="button" {...p} className={s.navLink} data-open={open || undefined} aria-current={onFamily ? 'page' : undefined}>
                        Family <Icon name="chevron-down" size={16} />
                      </button>
                    )}
                  />
                </nav>
              ) : null}
              <div className={s.actions}>
                {user ? (
                  <>
                    <IconButton icon="search" label="Find people" onClick={() => setSheet('search')} />
                    <IconButton icon="bell" label="Notifications" to="/notifications" badge={counts.total || 0} />
                    {desktop && canCreate ? (
                      <Button onClick={() => setSheet('new')} icon="plus" className={s.newBtn} aria-haspopup="dialog">
                        New story
                      </Button>
                    ) : null}
                    {desktop ? (
                      <Menu
                        label="You"
                        align="end"
                        items={you}
                        width={290}
                        trigger={(p) => (
                          <button type="button" {...p} className={s.me} aria-label={`${user.full_name || user.username}: your menu`}>
                            <Avatar name={user.full_name || user.username} src={user.avatar_url} size={36} />
                            <Icon name="chevron-down" size={16} />
                          </button>
                        )}
                      />
                    ) : null}
                  </>
                ) : authLoading ? null : (
                  <>
                    <Button variant="quiet" to="/login" size="sm" className={s.barBtn}>
                      Log in
                    </Button>
                    <Button to="/login?signup=true" size="sm" className={s.barBtn}>
                      Start free
                    </Button>
                  </>
                )}
              </div>
            </div>
          </header>
        )}

        {dock === 'top' ? <InstallDock place="top" /> : null}

        <main id="ofsa-main" tabIndex={-1} className={loc.pathname === '/billing' ? `${s.main} ${light.billing}` : s.main}>
          {override || <Outlet />}
        </main>

        {chrome.footer && !marketing && (
          <div className={s.footer}>
            <AppFooter member={!!user || (authLoading && sessionHint())} />
          </div>
        )}
        {visitor ? null : (
          <div className={s.feedbackSlot}>
            <FeedbackWidget />
          </div>
        )}
        {showTabs ? <div className={s.tabSpacer} aria-hidden="true" /> : null}
        {dock === 'tabs' ? <InstallDock place="tabs" /> : null}

        {showTabs && (
          <nav className={s.tabs} aria-label="Main" data-ui="tabbar">
            <Link to="/feed" className={s.tab} aria-current={onStories ? 'page' : undefined} onClick={storiesClick} data-wash="tide">
              <span className={s.tabIcon}><Icon name="stories" size={24} /></span>
              <span className={s.tabLabel}>Stories</span>
            </Link>
            <Link to="/feed?view=map" className={s.tab} aria-current={onMap ? 'page' : undefined} data-wash="azure">
              <span className={s.tabIcon}><Icon name="map" size={24} /></span>
              <span className={s.tabLabel}>Map</span>
            </Link>
            {canCreate ? (
              <button type="button" className={`${s.tab} ${s.tabNew}`} onClick={() => setSheet('new')} aria-haspopup="dialog">
                <span className={s.newDisc}><Icon name="plus" size={26} strokeWidth={2.4} /></span>
                <span className={s.tabLabel}>New</span>
              </button>
            ) : null}
            <button type="button" className={s.tab} onClick={() => setSheet('family')} aria-haspopup="dialog" aria-current={onFamily ? 'page' : undefined} data-wash="lime">
              <span className={s.tabIcon}><Icon name="family" size={24} /></span>
              <span className={s.tabLabel}>Family</span>
            </button>
            <button type="button" className={s.tab} onClick={() => setSheet('you')} aria-haspopup="dialog" aria-current={onProfile ? 'page' : undefined} data-wash="zest">
              <span className={s.tabIcon}>
                <Avatar name={user.full_name || user.username} src={user.avatar_url} size={26} />
              </span>
              <span className={s.tabLabel}>You</span>
            </button>
          </nav>
        )}

        {user ? (
          <>
            <NewSheet open={sheet === 'new'} onClose={() => setSheet(null)} />
            <SearchSheet open={sheet === 'search'} onClose={() => setSheet(null)} />
            <Sheet open={sheet === 'family'} onClose={() => setSheet(null)} title="Family" wash="lime">
              <MenuList items={familyItems()} onDone={() => setSheet(null)} />
            </Sheet>
            <Sheet open={sheet === 'you'} onClose={() => setSheet(null)} title={user.full_name || user.username} wash="zest">
              <MenuList items={you} onDone={() => setSheet(null)} />
              <MoreBelow />
            </Sheet>
          </>
        ) : null}
      </ChromeContext.Provider>
    </Root>
  )
}

export { NewChoices }
