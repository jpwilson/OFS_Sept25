// Seam for `./pages/Notifications` in src/App.jsx. /notifications
// Owner: the Notifications batch (round 1, plan B "B2"): notifications/NotificationsPage.jsx.
// ?look=classic keeps the old page (tabs for follows, tags and relationships).
import { lazy } from 'react'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/Notifications.jsx'))
const NotificationsPage = lazy(() => import('../notifications/NotificationsPage.jsx'))

export default function Notifications(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <DaylightPage pkg="notifications" name="Notifications"><NotificationsPage {...props} /></DaylightPage>
}
