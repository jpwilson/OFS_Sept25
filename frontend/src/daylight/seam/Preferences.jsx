// Seam for `./pages/Preferences` in src/App.jsx. /settings
// Owner: the Settings batch (round 1, plan B "B3"). The new look shows account/SettingsPage.jsx;
// ?look=classic still shows the classic page.
import { lazy } from 'react'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/Preferences.jsx'))
const SettingsPage = lazy(() => import('../account/SettingsPage.jsx'))

export default function Preferences(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <DaylightPage pkg="account" name="Settings"><SettingsPage {...props} /></DaylightPage>
}
