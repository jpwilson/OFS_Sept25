// Seam for `./pages/Relationships` in src/App.jsx. /relationships
// Owner: the Edit profile batch (round 2, plan B "B11"). The family tree took over this page's
// job, so the new look sends the old address to the tree's requests sheet
// (/family-tree?requests=1). ?look=classic still shows the classic page.
import { lazy } from 'react'
import { Navigate } from 'react-router-dom'
import { useLook } from '../lib/look.js'
import { ClassicPage } from './shared.jsx'

const Classic = lazy(() => import('../../pages/Relationships.jsx'))

export default function Relationships(props) {
  const look = useLook()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return <Navigate to="/family-tree?requests=1" replace />
}
