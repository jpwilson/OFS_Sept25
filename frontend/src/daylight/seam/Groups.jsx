// Seam for `./pages/Groups` in src/App.jsx. /groups
// Owner: the Sharing and groups batch (round 2, plan B "B6"). The new look shows
// account/SharingPage.jsx ("Sharing and groups"); ?look=classic still shows the classic page.
import { lazy } from 'react'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/Groups.jsx'))
const SharingPage = lazy(() => import('../account/SharingPage.jsx'))

export default function Groups(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <DaylightPage pkg="account" name="Sharing and groups"><SharingPage {...props} /></DaylightPage>
}
