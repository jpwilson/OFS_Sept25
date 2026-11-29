// Seam for `./pages/Groups` in src/App.jsx. /groups
// Owner: the Sharing and groups batch (round 2, plan B "B6"): account/SharingPage.jsx.
//
// Rails (round/account-1): a pass-through to the classic page, so nothing changes until the
// owner points the new look somewhere else. The classic page is imported statically, exactly
// as App.jsx imported it, so the bundle and the first paint stay as they were. When the new
// look gets its own page, make the classic one lazy, as seam/AdminDashboard.jsx does:
//   const Classic = lazy(() => import('../../pages/Groups.jsx'))
//   const look = useLook()
//   if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
//   return <DaylightPage pkg="account" name="..."><NewPage {...props} /></DaylightPage>
import Classic from '../../pages/Groups.jsx'

export default function Groups(props) {
  return <Classic {...props} />
}
