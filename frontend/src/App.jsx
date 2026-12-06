import { Routes, Route, Navigate, useSearchParams, useLocation } from 'react-router-dom'
import { Analytics } from '@vercel/analytics/react'
import { AuthProvider, useAuth } from './context/AuthContext'
import { PostHogProvider, usePostHog } from './context/PostHogContext'
import { ToastProvider } from './components/Toast'
import { ConfirmProvider } from './components/ConfirmModal'
import { useEffect, lazy, Suspense, useRef } from 'react'
import Landing from './pages/Landing'
import Feed from './pages/Feed'
import EventDetail from './pages/EventDetail'
import Profile from './pages/Profile'
import EditProfile from './pages/EditProfile'
import CreateEvent from './pages/CreateEvent'
import SmartImport from './pages/SmartImport'
import EditEvent from './pages/EditEvent'
import Login from './pages/Login'
import DemoLogin from './pages/DemoLogin'
import ResetPassword from './pages/ResetPassword'
import PricingPage from './pages/PricingPage'
import Privacy from './pages/Privacy'
import Terms from './pages/Terms'
import Contact from './pages/Contact'
import AuthCallback from './pages/AuthCallback'
import Groups from './pages/Groups'
// SharedEvent removed - now using EventDetail with isShareMode
import InviteLanding from './pages/InviteLanding'
import Billing from './pages/Billing'
import NotificationSettings from './pages/NotificationSettings'
import Notifications from './pages/Notifications'
import Preferences from './pages/Preferences'
import Relationships from './pages/Relationships'
import Tags from './pages/Tags'
import MyFeedback from './pages/MyFeedback'
import FAQ from './pages/FAQ'
import Blog from './pages/Blog'
import About from './pages/About'
import ComparePrivateGroups from './pages/ComparePrivateGroups'
import CompareTinybeans from './pages/CompareTinybeans'
import HowToSharePhotos from './pages/HowToSharePhotos'
import CompareFamilyAlbum from './pages/CompareFamilyAlbum'
import ComparePrivateInstagram from './pages/ComparePrivateInstagram'
import Features from './pages/Features'
import Alternatives from './pages/Alternatives'
import NotFound from './pages/NotFound'
import InvitedSignup from './pages/InvitedSignup'
import TagProfilePage from './pages/TagProfilePage'
import FamilyTree from './pages/FamilyTree'
import Layout from './components/Layout'
import InstallPrompt from './components/InstallPrompt'
// Admin pages
import CloudflareTest from './pages/CloudflareTest'
// the admin page is the new look's in both looks; the classic admin pages are gone
import AdminDashboard from './daylight/seam/AdminDashboard'
import AdminDesignPreview from './pages/AdminDesignPreview'
// Landing page variations (superuser only)
import LandingV1 from './pages/LandingV1'
import LandingV2 from './pages/LandingV2'
import LandingV3 from './pages/LandingV3'
import LandingV4 from './pages/LandingV4'
import LandingV5 from './pages/LandingV5'
import LandingV6 from './pages/LandingV6'
import LandingV7 from './pages/LandingV7'
import LandingV8 from './pages/LandingV8'
import LandingV9 from './pages/LandingV9'

// Redirect from old /signup?invite=TOKEN format to new /join/TOKEN format
function SignupInviteRedirect() {
  const [searchParams] = useSearchParams()
  const inviteToken = searchParams.get('invite')

  if (inviteToken) {
    return <Navigate to={`/join/${inviteToken}`} replace />
  }
  // No invite token, redirect to login with signup tab
  return <Navigate to="/login?signup=true" replace />
}

// The story landing (src/landing), only in builds whose landing variant is 'story'.
// In a classic build this is null and the import is dropped from the bundle.
const StoryLanding = __LANDING_VARIANT__ === 'story' ? lazy(() => import('./landing/Page.jsx')) : null

// Component to handle root route redirect
function RootRedirect() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  if (user) return <Navigate to="/feed" replace />
  if (StoryLanding && searchParams.get('landing') !== 'legacy') {
    return (
      <Suspense fallback={null}>
        <StoryLanding />
      </Suspense>
    )
  }
  return <Landing />
}

// Component to track page views on route changes
function PostHogPageTracker() {
  const location = useLocation()
  // Hooks must be read here, at the top of the component. Calling usePostHog()
  // inside an effect throws React error #321 and unmounts the whole app.
  const { trackPageView, identifyUser } = usePostHog()
  const { user } = useAuth()

  // One page view per address: the location object also changes for same-address history
  // steps (closing the photo viewer), and trackPageView is a new function on every render.
  const trackRef = useRef(trackPageView)
  trackRef.current = trackPageView
  useEffect(() => {
    trackRef.current(location.pathname + location.search)
  }, [location.pathname, location.search])

  // Identify user when they log in (only use numeric ID)
  useEffect(() => {
    if (user?.id) {
      identifyUser(user.id)
    }
  }, [user?.id])

  return null
}

// Guard for superuser-only routes
function SuperuserRoute({ children }) {
  const { user, isSuperuser, loading } = useAuth()
  if (loading) return null
  if (!user || !isSuperuser) return <Navigate to="/feed" replace />
  return children
}

// Block write routes for demo accounts
function DemoBlockRoute({ children }) {
  const { user, isDemoAccount, loading } = useAuth()
  if (loading) return null
  if (user && isDemoAccount) return <Navigate to="/feed" replace />
  return children
}

function App() {
  return (
    <PostHogProvider>
      <AuthProvider>
        <ToastProvider>
          <ConfirmProvider>
            <PostHogPageTracker />
            <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<Login />} />
              <Route path="/signup" element={<SignupInviteRedirect />} />
              <Route path="/signup/invited" element={<InvitedSignup />} />
              <Route path="/auth/callback" element={<AuthCallback />} />
              <Route path="/demo-login" element={<DemoLogin />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/checkout" element={<Navigate to="/pricing" replace />} />
              <Route path="/privacy" element={<Privacy />} />
              <Route path="/terms" element={<Terms />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/share/:token" element={<EventDetail isShareMode={true} />} />
              <Route path="/join/:token" element={<InviteLanding />} />
              <Route element={<Layout />}>
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/billing" element={<Billing />} />
                <Route path="/feed" element={<Feed />} />
                <Route path="/event/:id" element={<EventDetail />} />
                <Route path="/event/:id/edit" element={<DemoBlockRoute><EditEvent /></DemoBlockRoute>} />
                <Route path="/profile/:username" element={<Profile />} />
                <Route path="/profile/:username/edit" element={<DemoBlockRoute><EditProfile /></DemoBlockRoute>} />
                <Route path="/notifications" element={<Notifications />} />
                <Route path="/settings" element={<Preferences />} />
                <Route path="/relationships" element={<Relationships />} />
                <Route path="/tags" element={<Tags />} />
                <Route path="/my-feedback" element={<MyFeedback />} />
                {/* Backwards compatibility redirects */}
                <Route path="/settings/notifications" element={<Navigate to="/notifications" replace />} />
                <Route path="/preferences" element={<Navigate to="/settings" replace />} />
                <Route path="/tag-profile/:profileId" element={<TagProfilePage />} />
                <Route path="/family-tree" element={<FamilyTree />} />
                <Route path="/create" element={<DemoBlockRoute><CreateEvent /></DemoBlockRoute>} />
                <Route path="/import" element={<DemoBlockRoute><SmartImport /></DemoBlockRoute>} />
                {/* Legacy routes - redirect to unified explorer with view param */}
                <Route path="/map" element={<Navigate to="/feed?view=map" replace />} />
                <Route path="/timeline" element={<Navigate to="/feed?view=timeline" replace />} />
                <Route path="/groups" element={<Groups />} />
                <Route path="/blog" element={<Blog />} />
                <Route path="/faq" element={<FAQ />} />
                <Route path="/about" element={<About />} />
                <Route path="/compare/facebook-groups" element={<ComparePrivateGroups />} />
                <Route path="/compare/tinybeans" element={<CompareTinybeans />} />
                <Route path="/compare/how-to-share-photos-privately" element={<HowToSharePhotos />} />
                <Route path="/compare/familyalbum" element={<CompareFamilyAlbum />} />
                <Route path="/compare/private-instagram" element={<ComparePrivateInstagram />} />
                <Route path="/features" element={<Features />} />
                <Route path="/alternatives" element={<Alternatives />} />
                {/* Admin routes - superuser only */}
                <Route path="/admin" element={<SuperuserRoute><AdminDashboard /></SuperuserRoute>} />
                {/* the classic admin addresses open their section of the Tools tab */}
                <Route path="/admin/users" element={<Navigate to="/admin?tab=tools&section=admins" replace />} />
                <Route path="/admin/events" element={<Navigate to="/admin?tab=tools&section=stories" replace />} />
                <Route path="/admin/feedback" element={<Navigate to="/admin?tab=tools&section=feedback" replace />} />
                <Route path="/admin/design" element={<SuperuserRoute><AdminDesignPreview /></SuperuserRoute>} />
                <Route path="/admin/cloudflare-test" element={<SuperuserRoute><CloudflareTest /></SuperuserRoute>} />
                {/* Landing page variations - superuser only */}
                <Route path="/admin/landing-1" element={<SuperuserRoute><LandingV1 /></SuperuserRoute>} />
                <Route path="/admin/landing-2" element={<SuperuserRoute><LandingV2 /></SuperuserRoute>} />
                <Route path="/admin/landing-3" element={<SuperuserRoute><LandingV3 /></SuperuserRoute>} />
                <Route path="/admin/landing-4" element={<SuperuserRoute><LandingV4 /></SuperuserRoute>} />
                <Route path="/admin/landing-5" element={<SuperuserRoute><LandingV5 /></SuperuserRoute>} />
                <Route path="/admin/landing-6" element={<SuperuserRoute><LandingV6 /></SuperuserRoute>} />
                <Route path="/admin/landing-7" element={<SuperuserRoute><LandingV7 /></SuperuserRoute>} />
                <Route path="/admin/landing-8" element={<SuperuserRoute><LandingV8 /></SuperuserRoute>} />
                <Route path="/admin/landing-9" element={<SuperuserRoute><LandingV9 /></SuperuserRoute>} />
                <Route path="*" element={<NotFound />} />
              </Route>
            </Routes>
            <InstallPrompt />
            <Analytics />
          </ConfirmProvider>
        </ToastProvider>
      </AuthProvider>
    </PostHogProvider>
  )
}

export default App
