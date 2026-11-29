// Tags in the new look (round 2, plan B "B7", plan A batch 7; phone review items 29, 44, 49
// and 102). /tags, the "Tags" item of the Family menu.
//   - The people without an account the member has added, and their pets, from the family
//     tree's own store (family/useFamily.js: GET /tag-profiles/mine beside /relationships), so
//     an add, edit or delete here shows in the tree at once and the other way round.
//   - A row opens the tag's own page (/tag-profile/:id); its pen opens the edit sheet.
//   - Add and Edit are family/TagForm.jsx and the family actions (createTag, updateTag) in a
//     Sheet whose main button is pinned in its footer. TagForm's own submit button is hidden
//     here (the footer button submits the form through its `form` attribute).
//   - Delete is in the edit sheet. It asks first, and says that the notes and history about
//     the tag go with it (DELETE /tag-profiles/{id}, backend/app/api/tag_profiles.py).
// Opened from the family tree (router state FROM_TREE or ?from=tree) it offers "Back to your
// family tree"; otherwise no back link (PLAN.md decision 3). The classic page (pages/Tags.jsx)
// still shows with ?look=classic.
//
// TagSheet is also used by the tag's own page (pages/TagProfilePage.jsx) for Edit.
import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { apiFetch } from '../lib/http.js'
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { EmptyState } from '../ui/EmptyState.jsx'
import { Icon } from '../ui/Icon.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { cx } from '../ui/cx.js'
import { FROM_TREE } from '../family/fromTree.js'
import { Face } from '../family/Person.jsx'
import TagForm from '../family/TagForm.jsx'
import { useFamily } from '../family/useFamily.js'
import { inSentence } from '../family/words.js'
import { AccountPage, LoadError } from './index.js'
import s from './TagsPage.module.css'

const FORM_ID = 'tags-form'
const firstOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'them'
const byName = (a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' }) || a.id - b.id

/** TagForm's starting values from a TagProfileResponse. */
const initialOf = (t) =>
  t
    ? {
        name: t.name,
        word: t.relationship_to_creator || '',
        photoUrl: t.photo_url || '',
        birth: { ymd: t.birth_date, precision: t.birth_date_precision },
        birthplace: t.birthplace,
        died: { ymd: t.died_on, precision: t.died_on_precision },
      }
    : {}

/** What a failed write says: the server's own words when it gave some. */
const failed = (e, fallback) => (e?.status && e.status < 500 && e.message ? e.message : fallback)

/**
 * <TagSheet open tag={null | TagProfileResponse} onClose onSaved(tag, isNew) onDeleted(tag) />
 * Add (tag null) or edit someone without an account. The main button is pinned in the footer.
 */
export function TagSheet({ open, tag, onClose, onSaved, onDeleted }) {
  const fam = useFamily()
  const editing = !!tag
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [hasName, setHasName] = useState(!!tag?.name)
  const [asking, setAsking] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [round, setRound] = useState(0) // a fresh form each time the sheet opens
  useEffect(() => {
    if (!open) return
    setBusy(false)
    setError('')
    setHasName(!!tag?.name)
    setAsking(false)
    setDeleteError('')
    setRound((r) => r + 1)
    // keyed on the id, not the object: a background refresh of the list must not wipe what is typed
  }, [open, tag?.id])

  const save = async (values) => {
    setBusy(true)
    setError('')
    try {
      const t = editing ? await fam.actions.updateTag(tag.id, values) : await fam.actions.createTag(values)
      onSaved?.(t, !editing)
    } catch (e) {
      setError(failed(e, "That didn't save. Try again in a moment."))
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    setDeleting(true)
    setDeleteError('')
    try {
      await apiFetch(`/tag-profiles/${tag.id}`, { method: 'DELETE' })
      setAsking(false)
      fam.reload() // the family store drops the tag (there is no delete action in useFamily yet)
      onDeleted?.(tag)
    } catch (e) {
      setDeleteError(failed(e, "That didn't delete. Try again in a moment."))
    } finally {
      setDeleting(false)
    }
  }

  const first = firstOf(tag?.name)
  // TagForm keeps the name to itself: read it as it is typed, so the pinned button knows
  const watchName = (e) => {
    if (e.target?.hasAttribute?.('data-autofocus')) setHasName(!!e.target.value.trim())
  }

  return (
    <>
      <Sheet
        open={open}
        onClose={onClose}
        title={editing ? `Edit ${first}` : 'Add someone'}
        wash="lime"
        footer={
          <Button type="submit" form={FORM_ID} full busy={busy} disabled={!hasName} data-ui="tags-save">
            {editing ? 'Save' : 'Add'}
          </Button>
        }
      >
        <div className={s.sheetBody} data-ui={editing ? 'tags-edit' : 'tags-new'} onChange={watchName}>
          {editing ? null : (
            <p className={s.sheetLead}>
              A child, a pet, or family who aren&apos;t on Our Family Socials yet. You can tag them in your stories, and they join your family tree.
            </p>
          )}
          <TagForm key={round} id={FORM_ID} initial={initialOf(tag)} busy={busy} error={error} onSubmit={save} />
          {editing ? (
            <div className={s.danger}>
              <Button variant="quiet" icon="trash" onClick={() => { setDeleteError(''); setAsking(true) }} className={s.deleteButton} data-ui="tags-delete">
                Delete {first}
              </Button>
            </div>
          ) : null}
        </div>
      </Sheet>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete ${first}?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setAsking(false)} disabled={deleting}>
              Keep
            </Button>
            <Button variant="danger" busy={deleting} onClick={remove} data-ui="tags-delete-confirm">
              Delete
            </Button>
          </>
        }
      >
        <div className={s.dialogBody} data-ui="tags-delete-dialog">
          <p className={s.dialogText}>
            {first} comes off your family tree and out of the stories they&apos;re tagged in. The notes and history about {first} are deleted too. This can&apos;t be undone.
          </p>
          {deleteError ? (
            <p className={s.error} role="alert">
              {deleteError}
            </p>
          ) : null}
        </div>
      </Dialog>
    </>
  )
}

function RowsLoading() {
  return (
    <Loading label="Loading your tags" className={s.list}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={s.row}>
          <span className={s.open}>
            <Skeleton w={52} h={52} r={26} />
            <span className={s.words}>
              <Skeleton w={i % 2 ? '40%' : '55%'} h={18} />
              <Skeleton w="30%" h={14} />
            </span>
          </span>
        </span>
      ))}
    </Loading>
  )
}

/** "Your pet", "Your grandmother", or nothing. */
const wordLine = (t) => (inSentence(t.relationship_to_creator) ? `Your ${inSentence(t.relationship_to_creator)}` : '')

function TagRow({ t, isNew, onEdit }) {
  const word = wordLine(t)
  return (
    <li className={cx(s.row, isNew && s.fresh)} data-ui="tag-row" data-tag={t.id}>
      <Link to={`/tag-profile/${t.id}`} className={s.open}>
        <Face name={t.name} src={t.photo_url} size={52} tag />
        <span className={s.words}>
          <span className={s.name}>{t.name}</span>
          {word ? <span className={s.word}>{word}</span> : null}
        </span>
        <Icon name="chevron-right" size={20} className={s.chevron} />
      </Link>
      <IconButton icon="edit" label={`Edit ${t.name}`} onClick={() => onEdit(t)} className={s.edit} data-ui="tag-edit" />
    </li>
  )
}

export default function TagsPage() {
  const { user, loading: authLoading } = useAuth() || {}
  const navigate = useNavigate()
  const loc = useLocation()
  const [params, setParams] = useSearchParams()
  const fromTree = loc.state?.from === FROM_TREE.from || params.get('from') === 'tree'
  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { replace: true, state: { from: '/tags' } })
  }, [authLoading, user, navigate])

  const fam = useFamily()
  const [gone, setGone] = useState(() => new Set()) // deleted here, until the store has reloaded
  const [justAdded, setJustAdded] = useState(null)
  const [note, setNote] = useState('')
  const tags = useMemo(() => fam.tags.filter((t) => !gone.has(t.id)).sort(byName), [fam.tags, gone])

  // ?add=1 opens the add sheet, ?edit=<id> the edit sheet: Back closes either, and the tag's
  // own page can link straight to one
  const adding = params.get('add') === '1'
  const editId = Number(params.get('edit')) || null
  const editTag = editId ? tags.find((t) => t.id === editId) || null : null
  const [lastEdit, setLastEdit] = useState(null) // keeps the sheet's words while it closes
  useEffect(() => {
    if (editTag) setLastEdit(editTag)
  }, [editTag])
  const openSheet = (key, value) => {
    setNote('')
    const next = new URLSearchParams(params)
    next.set(key, value)
    setParams(next, { state: loc.state })
  }
  const closeSheet = () => {
    if (window.history.state?.idx > 0 && (adding || editId) && loc.key !== 'default') navigate(-1)
    else {
      const next = new URLSearchParams(params)
      next.delete('add')
      next.delete('edit')
      setParams(next, { replace: true, state: loc.state })
    }
  }

  if (!user) return null

  const back = fromTree ? (
    <Button
      variant="quiet"
      size="sm"
      icon="arrow-left"
      className={s.back}
      onClick={() => (loc.state?.from === FROM_TREE.from && window.history.length > 1 ? navigate(-1) : navigate('/family-tree'))}
      data-ui="back-to-tree"
    >
      Back to your family tree
    </Button>
  ) : null

  let body
  if (fam.status === 'error' && !fam.tags.length) {
    body = <LoadError title="Your tags did not load." onRetry={fam.reload} retrying={false} />
  } else if (fam.status === 'loading' && !fam.tags.length) {
    body = <RowsLoading />
  } else if (!tags.length) {
    body = (
      <EmptyState
        wash="lime"
        icon="user"
        before="No tags"
        mark="yet"
        after="."
        body="Add a child, a pet, or family who aren't on Our Family Socials yet. You can tag them in your stories, and they join your family tree."
        action={
          <Button icon="plus" onClick={() => openSheet('add', '1')} data-ui="tags-add">
            Add someone
          </Button>
        }
      />
    )
  } else {
    body = (
      <>
        <div className={s.bar}>
          <p className={s.count}>{tags.length === 1 ? '1 tag' : `${tags.length} tags`}</p>
          <Button icon="plus" size="sm" onClick={() => openSheet('add', '1')} data-ui="tags-add">
            Add someone
          </Button>
        </div>
        {note ? (
          <p className={s.note} role="status" data-ui="tags-note">
            {note}
          </p>
        ) : null}
        <ul className={s.list} data-ui="tag-list">
          {tags.map((t) => (
            <TagRow key={t.id} t={t} isNew={justAdded === t.id} onEdit={(x) => openSheet('edit', String(x.id))} />
          ))}
        </ul>
        <p className={s.foot}>If someone you added joins later, they can ask to take over their tag. When you say yes, the stories they are tagged in move to their account.</p>
      </>
    )
  }

  return (
    <div className={s.root} data-ui="tags-page">
      {back ? <div className={cx('a-wrap', s.backWrap)}>{back}</div> : null}
      <AccountPage title="Tags" lead="People without an account, and pets. Tag them in your stories." className={cx(fromTree && s.afterBack)}>
        {body}
      </AccountPage>
      <TagSheet
        open={adding || !!editTag}
        tag={adding ? null : editTag || lastEdit}
        onClose={closeSheet}
        onSaved={(t, isNew) => {
          setJustAdded(isNew ? t.id : null)
          setNote(isNew ? `${t.name} is added. You can tag ${firstOf(t.name)} in your stories now.` : `${t.name} is saved.`)
          closeSheet()
        }}
        onDeleted={(t) => {
          setGone((g) => new Set([...g, t.id]))
          setNote(`${t.name} is deleted.`)
          closeSheet()
        }}
      />
    </div>
  )
}
