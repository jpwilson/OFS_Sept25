// Seam for `./pages/TagProfilePage` in src/App.jsx. /tag-profile/:profileId
// Owner: the Tags batch (round 2, plan B "B7"; fixed in place, so this may stay a pass-through).
//
// Rails (round/account-1): a pass-through to the classic page, so nothing changes until the
// owner points the new look somewhere else. The classic page is imported statically, exactly
// as App.jsx imported it, so the bundle and the first paint stay as they were. When the new
// look gets its own page, make the classic one lazy, as seam/AdminDashboard.jsx does:
//   const Classic = lazy(() => import('../../pages/TagProfilePage.jsx'))
//   const look = useLook()
//   if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
//   return <DaylightPage pkg="account" name="..."><NewPage {...props} /></DaylightPage>
import Classic from '../../pages/TagProfilePage.jsx'

export default function TagProfilePage(props) {
  return <Classic {...props} />
}
