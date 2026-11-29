// A custom group: make one, rename it, choose who is in it, delete it (owner: the Sharing and
// groups batch, round 2; plan B "B6"). Replaces the classic create/edit group modal in the new
// look. The same calls (backend/app/api/custom_groups.py):
//   GET    /custom-groups/{id}                  the group with its members (user_id per member)
//   POST   /custom-groups/ {name, description, member_ids}
//   PATCH  /custom-groups/{id} {name, description}
//   POST   /custom-groups/{id}/members/{user_id}  and DELETE the same: one member at a time
//   DELETE /custom-groups/{id}
// The member add/remove logic is the classic page's (pages/Groups.jsx handleSubmit), step for
// step, with one fix: it compares user ids. The classic page read a member's `id`, which is the
// membership row's id, not the person's, so its edit box never showed who was in the group.
// Who can be added: the server adds only people you follow (it answers 400 "Can only add
// followers to groups" otherwise, and skips them silently on create), so the list is the
// people you follow, plus anyone already in the group so they can be taken out.
// Save and Delete sit in the sheet's pinned footer, in view on any phone.
import { useEffect, useMemo, useRef, useState } from 'react'
import { apiFetch } from '../lib/http.js'
import { Avatar } from '../ui/Avatar.jsx'
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { Field, fieldControl } from '../ui/Field.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Skeleton } from '../ui/Skeleton.jsx'
import { cx } from '../ui/cx.js'
import { LoadError } from './LoadError.jsx'
import s from './GroupSheet.module.css'

const FORM_ID = 'ofsa-group-form'
const nameOf = (p) => p.display_name || p.full_name || p.username
const FILTER_FROM = 8

function failWords(e, fallback) {
  if (e?.status === 0) return 'Could not reach Our Family Socials. Check your connection and try again.'
  const said = typeof e?.data?.detail === 'string' ? e.data.detail : null
  if (said && [400, 403, 404].includes(e?.status)) return said
  return fallback
}

/**
 * <GroupSheet open onClose group={null | {id, name}} people={[following rows]} peopleError onRetryPeople
 *   onSaved={() => …} onDeleted={() => …} />
 * group null: a new group. peopleLoading: the people you follow are on their way. people: GET /users/me/following rows ({user_id, username, full_name, avatar_url}).
 */
export default function GroupSheet({ open, onClose, group, people, peopleLoading, peopleError, onRetryPeople, onSaved, onDeleted }) {
  const editingId = group?.id ?? null
  const [load, setLoad] = useState({ status: 'idle' }) // idle loading ready error
  const [editing, setEditing] = useState(null) // the full group as the server has it
  const [form, setForm] = useState({ name: '', description: '' })
  const [selected, setSelected] = useState([]) // user ids
  const [nameError, setNameError] = useState(null)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(null) // 'save' | 'delete'
  const [asking, setAsking] = useState(false)
  const [filter, setFilter] = useState('')
  const loadSeq = useRef(0)

  const fetchGroup = async (id) => {
    const seq = ++loadSeq.current
    setLoad({ status: 'loading' })
    try {
      const full = await apiFetch(`/custom-groups/${id}`)
      if (seq !== loadSeq.current) return null
      setEditing(full)
      setLoad({ status: 'ready' })
      return full
    } catch {
      if (seq === loadSeq.current) setLoad({ status: 'error' })
      return null
    }
  }

  const loadAndFill = async (id) => {
    const full = await fetchGroup(id)
    if (!full) return
    setForm({ name: full.name, description: full.description || '' })
    setSelected((full.members || []).map((m) => m.user_id))
  }

  // open: a new group starts empty; an existing one loads its members first
  useEffect(() => {
    if (!open) return
    setProblem(null)
    setNameError(null)
    setFilter('')
    setAsking(false)
    if (editingId == null) {
      loadSeq.current++
      setEditing(null)
      setForm({ name: '', description: '' })
      setSelected([])
      setLoad({ status: 'ready' })
      return
    }
    setForm({ name: group?.name || '', description: '' })
    setSelected([])
    loadAndFill(editingId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingId])

  // everyone who can be in it: the people you follow, and whoever is in it already
  const choices = useMemo(() => {
    const byId = new Map()
    for (const p of people || []) byId.set(p.user_id ?? p.id, { id: p.user_id ?? p.id, name: nameOf(p), username: p.username, avatar: p.avatar_url })
    for (const m of editing?.members || []) if (!byId.has(m.user_id)) byId.set(m.user_id, { id: m.user_id, name: nameOf(m), username: m.username, avatar: m.avatar_url })
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [people, editing])
  const q = filter.trim().toLowerCase()
  const shown = q ? choices.filter((c) => c.name.toLowerCase().includes(q) || (c.username || '').toLowerCase().includes(q)) : choices

  function toggleMember(userId) {
    if (selected.includes(userId)) {
      setSelected(selected.filter((id) => id !== userId))
    } else {
      setSelected([...selected, userId])
    }
  }

  async function handleSubmit(e) {
    e?.preventDefault()
    const name = form.name.trim()
    setProblem(null)
    if (!name) {
      setNameError('Give the group a name.')
      return
    }
    setNameError(null)
    setBusy('save')
    try {
      if (editing) {
        // Update existing group
        await apiFetch(`/custom-groups/${editing.id}`, { method: 'PATCH', body: { name, description: form.description } })

        // Update members
        const currentMemberIds = editing.members.map((m) => m.user_id)
        const toAdd = selected.filter((id) => !currentMemberIds.includes(id))
        const toRemove = currentMemberIds.filter((id) => !selected.includes(id))

        for (const userId of toAdd) {
          await apiFetch(`/custom-groups/${editing.id}/members/${userId}`, { method: 'POST' })
        }
        for (const userId of toRemove) {
          await apiFetch(`/custom-groups/${editing.id}/members/${userId}`, { method: 'DELETE' })
        }
      } else {
        // Create new group
        try {
          await apiFetch('/custom-groups/', { method: 'POST', body: { name, description: form.description, member_ids: selected } })
        } catch (err) {
          // The server makes the group and its members, then can fail to describe them back
          // (a 500 after the save). If the group is there now, it was made.
          if (!(err?.status >= 500)) throw err
          const mine = await apiFetch('/custom-groups/').catch(() => [])
          if (!(Array.isArray(mine) && mine.some((g) => g.name === name))) throw err
        }
      }
      onSaved?.()
      onClose?.()
    } catch (err) {
      setProblem(failWords(err, editing ? 'Not every change saved. Try again.' : 'The group was not made. Try again.'))
      // a save that stopped halfway: read the group again, so trying again does only what is left
      if (editing) await fetchGroup(editing.id)
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete() {
    setBusy('delete')
    setProblem(null)
    try {
      await apiFetch(`/custom-groups/${editingId}`, { method: 'DELETE' })
      setAsking(false)
      onDeleted?.()
      onClose?.()
    } catch (err) {
      setAsking(false)
      setProblem(failWords(err, 'The group was not deleted. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const ready = load.status === 'ready'
  const footer = (
    <>
      {editingId != null ? (
        <Button variant="ghost" onClick={() => setAsking(true)} disabled={!ready || !!busy} className={s.delete} data-ui="group-delete">
          Delete
        </Button>
      ) : null}
      <Button type="submit" form={FORM_ID} busy={busy === 'save'} disabled={!ready || busy === 'delete'} data-ui="group-save">
        {editingId != null ? 'Save' : 'Make group'}
      </Button>
    </>
  )
  const count = selected.length

  let body
  if (load.status === 'error') {
    body = <LoadError as="h3" title="This group did not load." onRetry={() => loadAndFill(editingId)} retrying={false} />
  } else if (!ready) {
    body = (
      <div className={s.panel} aria-busy="true" data-ui="group-loading">
        <Skeleton h={48} r={12} />
        <Skeleton h={48} r={12} />
        <Skeleton h={180} r={20} />
      </div>
    )
  } else {
    body = (
      <form id={FORM_ID} className={s.panel} onSubmit={handleSubmit} noValidate data-ui="group-sheet">
        <Field label="Name" error={nameError}>
          <input
            type="text"
            autoComplete="off"
            maxLength={50}
            placeholder="Cousins, Book club…"
            value={form.name}
            onChange={(e) => {
              setForm({ ...form, name: e.target.value })
              if (nameError) setNameError(null)
            }}
          />
        </Field>
        <Field label="What it's for" optional>
          <textarea rows={2} maxLength={200} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={s.about} />
        </Field>

        <fieldset className={s.members} data-ui="group-members">
          <legend className={s.legend}>
            <span className={s.legendTitle}>Who's in it</span>
            <span className={s.count} aria-live="polite">
              {count === 0 ? 'Nobody yet' : count === 1 ? '1 person' : `${count} people`}
            </span>
          </legend>
          <p className={s.hint}>Only people you follow can be in a group. Stories you share with it are seen by them and you.</p>
          {peopleError ? (
            <div className={s.peopleError}>
              <p className={s.problem}>The people you follow did not load.</p>
              <Button variant="ghost" size="sm" onClick={onRetryPeople}>
                Try again
              </Button>
            </div>
          ) : null}
          {choices.length > FILTER_FROM ? (
            <div className={s.filter}>
              <label className="a-sr" htmlFor="ofsa-group-filter">
                Find someone
              </label>
              <Icon name="search" size={20} className={s.glass} />
              <input
                id="ofsa-group-filter"
                className={cx(fieldControl, s.filterInput)}
                type="search"
                autoComplete="off"
                enterKeyHint="search"
                placeholder="Find someone"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            </div>
          ) : null}
          {peopleLoading ? (
            <div className={s.peopleLoading} aria-busy="true">
              <Skeleton h={60} r={14} />
              <Skeleton h={60} r={14} />
            </div>
          ) : null}
          {!peopleError && !peopleLoading && !choices.length ? <p className={s.empty}>You don't follow anyone yet. Once you follow family, you can put them in groups.</p> : null}
          {shown.length ? (
            <ul className={s.list}>
              {shown.map((c) => {
                const on = selected.includes(c.id)
                return (
                  <li key={c.id}>
                    <button type="button" role="checkbox" aria-checked={on} className={cx(s.person, on && s.on)} onClick={() => toggleMember(c.id)} data-ui="group-person">
                      <Avatar name={c.name} src={c.avatar} size={36} />
                      <span className={s.who}>
                        <span className={s.name}>{c.name}</span>
                        {c.username ? <span className={cx(s.user, 'a-mono')}>@{c.username}</span> : null}
                      </span>
                      <span className={s.box} aria-hidden="true">
                        {on ? <Icon name="check" size={18} strokeWidth={2.5} /> : null}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : q ? (
            <p className={s.empty}>Nobody by that name among the people you follow.</p>
          ) : null}
        </fieldset>

        {problem ? (
          <p className={s.problem} role="alert" data-ui="group-problem">
            {problem}
          </p>
        ) : null}
      </form>
    )
  }

  return (
    <>
      <Sheet open={open && !asking} onClose={onClose} title={editingId != null ? 'Edit group' : 'New group'} footer={footer}>
        {body}
      </Sheet>
      <Dialog
        open={open && asking}
        onClose={() => setAsking(false)}
        title={`Delete ${form.name.trim() || group?.name || 'this group'}?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={handleDelete} busy={busy === 'delete'} data-ui="group-delete-yes">
              Delete
            </Button>
          </>
        }
      >
        <p className={s.confirm}>Stories you shared only with this group will be seen by nobody but you, until you choose who can see them again.</p>
      </Dialog>
    </>
  )
}
