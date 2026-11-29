// Seam for `./pages/EditProfile` in src/App.jsx. /profile/:username/edit
// Owner: the Edit profile batch (round 2, plan B "B11"). The new look shows
// account/EditProfilePage.jsx; ?look=classic still shows the classic page.
import { lazy } from 'react'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/EditProfile.jsx'))
const EditProfilePage = lazy(() => import('../account/EditProfilePage.jsx'))

export default function EditProfile(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <DaylightPage pkg="account" name="Edit profile"><EditProfilePage {...props} /></DaylightPage>
}
