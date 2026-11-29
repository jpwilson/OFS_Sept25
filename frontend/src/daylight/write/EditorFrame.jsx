// The frame around the classic editor (owner: the Editor frame batch, round 2, plan B "B9").
// "Write it yourself" (/create) and Edit (/event/:id/edit) are still the classic pages; the
// frame makes them part of the app without touching what they do or save:
//   - on a phone the tab bar, the top bar and the footer step aside (useChrome) and a slim
//     bar of its own keeps Cancel in view all the way down the form;
//   - on a desktop only the footer steps aside (the top bar is the way around);
//   - editor.module.css skins the classic form in the new look (type, fields, choices, buttons).
// Only the new look uses it: ?look=classic shows the classic page as it was.
//   <EditorFrame title="New story" fallback="/feed">{classic page}</EditorFrame>
// Cancel goes back where the member came from, or to `fallback` when the editor was opened
// directly. It does not save anything, exactly like the form's own Cancel.
import { useNavigate } from 'react-router-dom'
import { useChrome } from '../shell/chrome.js'
import { useDesktop } from '../lib/capability.js'
import { Button } from '../ui/Button.jsx'
import s from './editor.module.css'

export default function EditorFrame({ title, fallback = '/feed', children }) {
  const desktop = useDesktop()
  const navigate = useNavigate()
  useChrome(desktop ? { footer: false } : { footer: false, tabBar: false, topBar: false })

  const cancel = () => {
    const idx = window.history.state?.idx
    if (idx > 0) navigate(-1)
    else navigate(fallback, { replace: true })
  }

  return (
    <div className={s.frame} data-ui="editor-frame">
      {desktop ? null : (
        <header className={s.bar} data-ui="editor-bar">
          <Button variant="quiet" onClick={cancel} className={s.cancel}>
            Cancel
          </Button>
          <p className={s.title}>{title}</p>
          <span aria-hidden="true" />
        </header>
      )}
      <div className={s.body}>{children}</div>
    </div>
  )
}
