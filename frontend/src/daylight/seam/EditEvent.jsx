// Seam for `./pages/EditEvent` in src/App.jsx. /event/:id/edit
// Owner: the Editor frame batch (round 2, plan B "B9"): the classic editor inside
// write/EditorFrame.jsx (no tab bar or footer on a phone, Cancel always in view; Cancel goes
// back to the story). ?look=classic shows the classic page on its own.
import { lazy } from 'react'
import { useParams } from 'react-router-dom'
import { useLook } from '../lib/look.js'
import { ClassicPage } from './shared.jsx'
import EditorFrame from '../write/EditorFrame.jsx'

const Classic = lazy(() => import('../../pages/EditEvent.jsx'))

export default function EditEvent(props) {
  const look = useLook()
  const { id } = useParams()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  return (
    <EditorFrame title="Edit story" fallback={`/event/${id}`}>
      <ClassicPage><Classic {...props} /></ClassicPage>
    </EditorFrame>
  )
}
