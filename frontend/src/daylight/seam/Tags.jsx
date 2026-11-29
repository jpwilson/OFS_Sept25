// Seam for `./pages/Tags` in src/App.jsx. /tags
// Owner: the Tags batch (round 2, plan B "B7"): account/TagsPage.jsx.
//
// Rails (round/account-1): a pass-through to the classic page, so nothing changes until the
// owner points the new look somewhere else. The classic page is imported statically, exactly
// as App.jsx imported it, so the bundle and the first paint stay as they were. When the new
// look gets its own page, make the classic one lazy, as seam/AdminDashboard.jsx does:
//   const Classic = lazy(() => import('../../pages/Tags.jsx'))
//   const look = useLook()
//   if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
//   return <DaylightPage pkg="account" name="..."><NewPage {...props} /></DaylightPage>
import Classic from '../../pages/Tags.jsx'

export default function Tags(props) {
  return <Classic {...props} />
}
