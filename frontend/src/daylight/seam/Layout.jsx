// Seam for `./components/Layout` in src/App.jsx (owner: F0). The layout route: the new
// Shell in Daylight, today's Layout in classic (plus a small "new look" offer).
import { lazy, Suspense, useEffect, useLayoutEffect } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { applyLookQuery, useLook } from '../lib/look.js'
import { ONLY_ENABLED, useOnly } from '../dev/only.js'
import LookOffer from './LookOffer.jsx'
import { rememberPath, signInReason } from '../auth/lib/intent.js'
import { hasStoredSession } from '../auth/lib/client.js'

const ClassicLayout = lazy(() => import('../../components/Layout.jsx'))
const Shell = lazy(() => import('../shell/Shell.jsx'))
const UiSheet = ONLY_ENABLED ? lazy(() => import('../dev/UiSheet.jsx')) : null
const MapSpike = ONLY_ENABLED ? lazy(() => import('../map/Spike.jsx')) : null
const KitSheet = ONLY_ENABLED ? lazy(() => import('../account/dev/KitSheet.jsx')) : null

export default function Layout() {
  const look = useLook()
  const loc = useLocation()
  const only = useOnly()
  // The last in-app path, so the sign-in page can send a signed-in person back to it when a
  // page bounced them there on a direct load (docs/app/AUTH.md decision 7). A layout effect
  // runs before the page's own effects, so a bounce cannot get in first.
  useLayoutEffect(() => {
    rememberPath(loc.pathname + loc.search + loc.hash)
  }, [loc.pathname, loc.search, loc.hash])
  // ?look= on any in-app navigation, not only the first page load
  useEffect(() => {
    applyLookQuery(loc.search)
  }, [loc.search])
  // A visitor on a page that needs an account goes to the sign-in page with the reason, and
  // comes back here after (docs/app/AUTH.md decision 7). The page itself never mounts, so it
  // cannot ask the server for anything first. With no stored session the answer is known at
  // once; with one, wait for the account to load. (The sample's ?only=ui, ?only=spike and
  // ?only=kit sheets replace every page, so they stay open signed out, as before.)
  const { user, loading: authLoading } = useAuth() || {}
  const devSheet = (only === 'ui' && UiSheet) || (only === 'spike' && MapSpike) || (only === 'kit' && KitSheet)
  const reason = !user && !devSheet ? signInReason(loc.pathname, loc.search) : null
  if (reason && (!authLoading || !hasStoredSession())) {
    return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search + loc.hash, message: reason }} />
  }
  if (look === 'classic') {
    return (
      <>
        <Suspense fallback={null}>
          <ClassicLayout />
        </Suspense>
        <LookOffer />
      </>
    )
  }
  const DevSheet = devSheet || null
  const override = DevSheet ? <DevSheet /> : null
  return (
    <Suspense fallback={null}>
      <Shell override={override} />
    </Suspense>
  )
}
