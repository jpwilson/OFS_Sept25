// Seam for `./pages/CreateEvent` in src/App.jsx (owner: F0; the classic branch: the Editor
// frame batch, round 2, plan B "B9").
// /create?from=photos is the new photo flow; plain /create ("Write it yourself") is the
// classic editor inside the new shell, in write/EditorFrame.jsx (no tab bar or footer, Cancel
// always in view). ?look=classic shows the classic page on its own.
import { lazy } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useLook } from '../lib/look.js'
import { ClassicPage, DaylightPage } from './shared.jsx'
import EditorFrame from '../write/EditorFrame.jsx'

const Classic = lazy(() => import('../../pages/CreateEvent.jsx'))
const NewStoryPage = lazy(() => import('../create/NewStoryPage.jsx'))

export default function CreateEvent(props) {
  const look = useLook()
  const [sp] = useSearchParams()
  if (look === 'classic') return <ClassicPage><Classic {...props} /></ClassicPage>
  if (sp.get('from') !== 'photos') {
    return (
      <EditorFrame title="New story" fallback="/feed">
        <ClassicPage><Classic {...props} /></ClassicPage>
      </EditorFrame>
    )
  }
  return <DaylightPage pkg="create" name="New story from photos"><NewStoryPage {...props} /></DaylightPage>
}
