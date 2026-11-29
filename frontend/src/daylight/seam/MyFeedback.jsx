// Seam for `./pages/MyFeedback` in src/App.jsx. /my-feedback
// Owner: the Billing and My Feedback batch (round 1, plan B "B10"; fixed in place, so this may stay a pass-through).
//
// Rails (round/account-1): a pass-through to the classic page, so nothing changes until the
// owner points the new look somewhere else. The classic page is imported statically, exactly
// as App.jsx imported it, so the bundle and the first paint stay as they were. When the new
// look gets its own page, make the classic one lazy, as seam/AdminDashboard.jsx does:
//   const Classic = lazy(() => import('../../pages/MyFeedback.jsx'))
//   const look = useLook()
//   if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
//   return <DaylightPage pkg="account" name="..."><NewPage {...props} /></DaylightPage>
import Classic from '../../pages/MyFeedback.jsx'

export default function MyFeedback(props) {
  return <Classic {...props} />
}
