// A draft, on its own page (owner: STORY): the grey Draft bar only the author sees, and the
// sheet that picks who can open the story and publishes it.
import { useEffect, useState } from 'react'
import { apiFetch } from '../lib/http.js'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Spinner } from '../ui/Spinner.jsx'
import { cx } from '../ui/cx.js'
import { AUDIENCES } from './audiences.js'
import s from './DraftBar.module.css'

/** made: {note, ai} from the story maker, on the first visit after it was made. */
export function DraftBar({ made, onPublish, aboveBar }) {
  return (
    <aside className={cx(s.bar, aboveBar && s.above)} aria-label="This story is a draft" data-ui="draft-bar">
      <span className={cx(s.badge, 'a-mono')}>Draft</span>
      <p className={s.text}>
        {made?.ai ? 'AI wrote this from your photos. ' : ''}Only you can see it.
        {made?.note ? <span className={s.note}> {made.note}</span> : null}
      </p>
      <Button onClick={onPublish} data-ui="draft-publish">Publish</Button>
    </aside>
  )
}

function useGroups(enabled) {
  const [groups, setGroups] = useState(null)
  const [failed, setFailed] = useState(false)
  const load = () => {
    setFailed(false)
    apiFetch('/custom-groups/').then((r) => setGroups(r || [])).catch(() => setFailed(true))
  }
  useEffect(() => { if (enabled && groups == null) load() }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  return { groups, failed, reload: load }
}

/** isNew: nobody has liked or commented yet, so the email is offered ticked. onDone() after it is published. */
export function PublishSheet({ open, onClose, event, isNew, onDone }) {
  const [audience, setAudience] = useState(event.privacy_level || 'followers')
  const [groupId, setGroupId] = useState(event.custom_group_id ?? null)
  const [email, setEmail] = useState(isNew)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const { groups, failed, reload } = useGroups(open && audience === 'custom_group')
  useEffect(() => { if (open) { setEmail(isNew); setError(null) } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const needsGroup = audience === 'custom_group' && !groupId
  const publish = async () => {
    setBusy(true)
    setError(null)
    try {
      const group = audience === 'custom_group' ? groupId : null
      if (audience !== event.privacy_level || group !== (event.custom_group_id ?? null)) {
        await apiFetch(`/events/${event.id}`, { method: 'PUT', body: { privacy_level: audience, custom_group_id: group } })
      }
      await apiFetch(`/events/${event.id}/publish`, { method: 'POST', query: { notify: email && audience !== 'private' } })
      onDone()
    } catch (e) {
      setError(typeof e?.data?.detail === 'string' ? e.data.detail : 'That did not work. Check your connection and try again.')
    }
    setBusy(false)
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Who can open it?"
      placement="center"
      footer={<Button full size="lg" busy={busy} disabled={needsGroup} onClick={publish} data-ui="publish">{needsGroup ? 'Pick a group to publish' : 'Publish'}</Button>}
    >
      <div className={s.audiences} role="radiogroup" aria-label="Who can open this story">
        {AUDIENCES.map((a) => {
          const on = audience === a.value
          return (
            <div key={a.value}>
              <button type="button" role="radio" aria-checked={on} className={cx(s.option, on && s.on)} onClick={() => setAudience(a.value)} data-ui={`audience-${a.value}`}>
                <span className={s.radio} aria-hidden="true">{on ? <Icon name="check" size={14} /> : null}</span>
                <span className={s.optText}><strong>{a.label}</strong><span>{a.note}</span></span>
              </button>
              {a.value === 'custom_group' && on ? (
                <div className={s.groups}>
                  {failed ? <Button size="sm" variant="ghost" onClick={reload}>Your groups did not load. Try again</Button> : groups == null ? <Spinner size={18} /> : null}
                  {groups?.length === 0 ? <p className="a-mute a-small">You have no groups yet. Make one in Sharing and groups, then come back. This draft will be here.</p> : null}
                  {groups?.map((g) => (
                    <Chip key={g.id} selected={groupId === g.id} onClick={() => setGroupId(g.id)}>{g.name} <span className="a-mute">· {g.member_count}</span></Chip>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
      {audience !== 'private' ? (
        <label className={s.email}>
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} data-ui="publish-email" />
          {audience === 'public' ? 'Email my followers about it' : 'Email them about it'}
        </label>
      ) : null}
      {error ? <p className={s.err} role="alert">{error}</p> : null}
    </Sheet>
  )
}
