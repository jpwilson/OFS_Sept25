// Seam for `./pages/Tags` in src/App.jsx. /tags
// Owner: the Tags batch (round 2, plan B "B7"). The new look shows account/TagsPage.jsx;
// ?look=classic still shows the classic page.
import { lazy } from 'react'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/Tags.jsx'))
const TagsPage = lazy(() => import('../account/TagsPage.jsx'))

export default function Tags(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <DaylightPage pkg="account" name="Tags"><TagsPage {...props} /></DaylightPage>
}
