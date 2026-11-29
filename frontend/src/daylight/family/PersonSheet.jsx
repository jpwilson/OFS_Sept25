// One person, opened from the tree or the list (owner: FAMILY). docs/app/FAMILY.md section 5
// and docs/app/FAMILY-NOTES.md "Page".
// In sections: To you (who they are to you), Details (born, died, links), Stories (the stories
// they are in), Notes and history, then what you can do. A relative: their profile, and Remove
// from your tree. Someone you asked: Withdraw. A tag profile: its page, Edit, and links to your
// other relatives. You: your profile, and your birthday.
// Modes replace the body below the face: view, edit (a tag), link (a tag), write (a note or a
// history entry), birthday (your own). The mode is in the URL (FamilyPage), so Back returns to
// the card. Anything that removes something asks first, in a Dialog.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { Field } from '../ui/Field.jsx'
import { Icon } from '../ui/Icon.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Skeleton } from '../ui/Skeleton.jsx'
import { apiFetch } from '../lib/http.js'
import { imageSrc } from '../lib/data.js'
import { dateRange, monthLabel, parseBackendDate } from '../lib/format.js'
import BirthdayForm from './BirthdayForm.jsx'
import { bornLine, diedLine } from './dates.js'
import { COMMON, TYPE_GROUPS, capitalise } from './kin.js'
import NoteComposer from './NoteComposer.jsx'
import Notes from './Notes.jsx'
import { Face, FaceSticker } from './Person.jsx'
import { WithdrawDialog } from './Requests.jsx'
import { FROM_TREE } from './fromTree.js'
import TagForm from './TagForm.jsx'
import { inSentence, possessive } from './words.js'
import s from './Sheets.module.css'

const since = (iso) => {
  const d = parseBackendDate(iso)
  return d ? monthLabel(d) : null
}
/** Born and died, as far as the server lets you see them: your own, a relative's who shares it, your tag's. */
function lifeLines(p, you) {
  const r = p.source || {}
  if (p.kind === 'tag') return [bornLine(r.birth_date, r.birth_date_precision, r.birthplace), diedLine(r.died_on, r.died_on_precision)].filter(Boolean)
  if (you) return [bornLine(r.birth_date, 'day', r.birthplace)].filter(Boolean)
  return [bornLine(r.other_user_birth_date, 'day', r.other_user_birthplace)].filter(Boolean)
}

/** <PersonSheet open id structure fam onClose canWrite mode onMode(mode) /> */
export default function PersonSheet({ open, id, structure, fam, onClose, canWrite, mode = 'view', onMode }) {
  const p = id ? structure?.people.get(id) : null
  // mode: view | edit | link | write | birthday
  const [confirm, setConfirm] = useState(false) // false | 'remove' | 'withdraw'
  const [unlinking, setUnlinking] = useState(null) // the tag link you are removing
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [writing, setWriting] = useState({ note: null, kind: 'note' })
  const [notesTab, setNotesTab] = useState(null)
  const [settled, setSettled] = useState(null) // the person whose Stories have arrived: notes may ask now
  const [reveal, setReveal] = useState(0) // back from writing: show the notes again, not the top
  const hero = useRef(null)
  const lastUnlink = useRef(null) // the unlink Dialog keeps its words while it closes
  if (unlinking) lastUnlink.current = unlinking
  useEffect(() => {
    setError('')
    setNote('')
    setNotesTab(null)
    setUnlinking(null)
    setConfirm(false)
    setReveal(0) // the next person's sheet opens at its top
  }, [id])
  const setMode = (m) => {
    if (m !== 'view') setNote('') // a new form: the last one's message is done with
    onMode?.(m)
  }
  // a mode replaces the body below the face: start it from the top. The note composer brings
  // its own words into view; back from writing, the notes show again rather than the top.
  const lastMode = useRef(mode)
  useEffect(() => {
    const was = lastMode.current
    lastMode.current = mode
    if (was === mode || mode === 'write') return undefined
    if (mode === 'view' && was === 'write') {
      if (open) setReveal((r) => r + 1) // not when the sheet closed from the composer
      return undefined
    }
    const f = requestAnimationFrame(() => hero.current?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(f)
  }, [mode]) // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => {
    setError('')
    setNote('')
    onClose()
  }
  if (!p) return <Sheet open={open} onClose={close} title="Family" hideTitle>{null}</Sheet>

  const you = id === structure.me
  const first = p.first
  const word = inSentence(p.word)
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(e?.message || 'That did not go through. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  const status = you
    ? null
    : p.status === 'asked'
      ? { kind: 'asked', text: 'Waiting to confirm' }
      : p.kind === 'tag'
        ? { kind: 'tag', text: 'No account needed' }
        : { kind: 'ok', text: 'Confirmed' }

  const unlink = () => run(async () => {
    const { l, who } = unlinking
    await fam.actions.unlinkTag(p.tagId, l.id)
    setUnlinking(null)
    setNote(`${possessive(first)} link to ${who} is removed.`)
  })

  return (
    <Sheet open={open} onClose={close} title={p.name} hideTitle wash="lime">
      <div className={s.hero} data-ui="person-sheet" data-person={id} data-mode={mode} ref={hero}>
        <span className={s.heroFace}>
          <Face name={p.name} src={p.avatar} size={104} you={you} tag={p.kind === 'tag'} asked={p.status === 'asked'} />
          {you ? <FaceSticker kind="you" /> : p.kind === 'tag' ? <FaceSticker kind="tag" /> : null}
        </span>
        <span className={s.heroName} aria-hidden="true">
          {p.name}
        </span>
        {you ? <span className={s.heroWord}>You</span> : word ? <span className={s.heroWord}>Your {word}</span> : null}
        {status ? (
          <span className={s.status} data-kind={status.kind}>
            {status.kind === 'ok' ? (
              <span className={s.statusDot}>
                <Icon name="check" size={12} />
              </span>
            ) : null}
            {status.text}
          </span>
        ) : null}
      </div>

      {mode === 'edit' && p.kind === 'tag' && canWrite ? (
        <TagForm
          id="tag-edit"
          initial={{
            name: p.name,
            word: p.word,
            photoUrl: p.avatar,
            birth: { ymd: p.source?.birth_date, precision: p.source?.birth_date_precision },
            birthplace: p.source?.birthplace,
            died: { ymd: p.source?.died_on, precision: p.source?.died_on_precision },
          }}
          submitLabel="Save"
          busy={busy}
          error={error}
          onCancel={() => { setError(''); setMode('view') }}
          onSubmit={(v) => run(async () => {
            await fam.actions.updateTag(p.tagId, v)
            setNote('Saved.')
            setMode('view')
          })}
        />
      ) : mode === 'write' && p.status !== 'asked' && canWrite ? (
        <NoteComposer
          key={writing.note?.id || 'new'}
          p={p}
          you={you}
          editing={writing.note}
          kind={writing.kind}
          onCancel={() => setMode('view')}
          onSaved={(n) => {
            setNotesTab(n.kind)
            setNote(writing.note ? 'Saved.' : n.kind === 'history' ? `Added to ${you ? 'your' : possessive(first)} history.` : 'Your note is saved.')
            setMode('view')
          }}
        />
      ) : mode === 'birthday' && you && canWrite ? (
        <BirthdayForm fam={fam} onCancel={() => setMode('view')} onDone={(msg) => { setNote(msg); setMode('view') }} />
      ) : mode === 'link' && p.kind === 'tag' && canWrite ? (
        <LinkForm p={p} structure={structure} busy={busy} error={error} onCancel={() => { setError(''); setMode('view') }} onLink={(userId, w, who) => run(async () => {
          const r = await fam.actions.linkTag(p.tagId, userId, w)
          setNote(r.pending ? `${who} confirms, then the link shows in your tree.` : `${first} is now ${possessive(who)} ${w}.`)
          setMode('view')
        })} />
      ) : (
        <>
          <ToYou p={p} you={you} structure={structure} />
          <Details p={p} you={you} structure={structure} canWrite={canWrite} busy={busy} onUnlink={(l, who) => { setError(''); setUnlinking({ l, who }) }} />
          <Stories p={p} you={you} open={open} onSettled={() => setSettled(id)} />
          <Notes
            p={p}
            you={you}
            open={open}
            ready={settled === id}
            canWrite={canWrite}
            tab={notesTab}
            onTab={setNotesTab}
            reveal={reveal}
            meId={structure.people.get(structure.me)?.userId}
            onWrite={(n, kind) => { setNote(''); setWriting({ note: n, kind: kind || 'note' }); setMode('write') }}
            onDeleted={(kind) => setNote(kind === 'history' ? 'The entry is deleted.' : 'The note is deleted.')}
          />
          {note ? <p className={s.done} role="status" style={{ marginBottom: 14 }}>{note}</p> : null}
          <div className={s.actions} data-ui="person-actions">
            {you ? (
              <>
                <Button to={`/profile/${p.username}`} iconAfter="chevron-right" full>
                  Open your profile
                </Button>
                {canWrite && p.source && 'birth_date_visibility' in p.source ? (
                  // the server keeps birthdays (an older one sends no birth keys): add or change yours
                  <Button variant="ghost" icon="calendar" full onClick={() => { setNote(''); setMode('birthday') }} data-ui="your-birthday">
                    {p.source.birth_date ? 'Change your birthday' : 'Add your birthday'}
                  </Button>
                ) : null}
              </>
            ) : p.kind === 'tag' ? (
              <>
                <Button to={`/tag-profile/${p.tagId}`} state={FROM_TREE} iconAfter="chevron-right" full>
                  Open {possessive(first)} page
                </Button>
                {canWrite ? (
                  <>
                    <Button variant="ghost" icon="edit" full onClick={() => setMode('edit')}>
                      Edit {first}
                    </Button>
                    <Button variant="ghost" icon="link" full onClick={() => setMode('link')}>
                      Link {first} to another relative
                    </Button>
                  </>
                ) : null}
              </>
            ) : p.status === 'asked' ? (
              <>
                <Button to={`/profile/${p.username}`} variant="ghost" iconAfter="chevron-right" full>
                  Open {possessive(first)} profile
                </Button>
                {canWrite ? (
                  <Button variant="quiet" full onClick={() => { setError(''); setConfirm('withdraw') }} data-ui="person-withdraw">
                    Withdraw request
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <Button to={`/profile/${p.username}`} iconAfter="chevron-right" full>
                  Open {possessive(first)} profile
                </Button>
                {canWrite ? (
                  <Button variant="quiet" full onClick={() => { setError(''); setConfirm('remove') }} data-ui="remove-relative">
                    Remove from your tree
                  </Button>
                ) : null}
              </>
            )}
          </div>
          {error && !confirm ? <p className={s.error} role="alert">{error}</p> : null}
          {!you && p.kind === 'user' && p.status === 'confirmed' && canWrite ? (
            <p className={s.note}>
              Want a different word? Remove {first} here, then add {first} again with the word you prefer.
            </p>
          ) : null}
        </>
      )}

      <WithdrawDialog
        open={confirm === 'withdraw'}
        first={first}
        busy={busy}
        error={confirm === 'withdraw' ? error : ''}
        onKeep={() => setConfirm(false)}
        onWithdraw={() => run(async () => {
          await fam.actions.withdraw(p.relId)
          setConfirm(false)
          close()
        })}
      />
      <Dialog
        open={!!unlinking}
        onClose={() => setUnlinking(null)}
        title={lastUnlink.current ? `Remove ${possessive(first)} link to ${lastUnlink.current.who}?` : ''}
        actions={
          <>
            <Button variant="ghost" onClick={() => setUnlinking(null)}>
              Keep
            </Button>
            <Button variant="danger" busy={busy} onClick={unlink} data-ui="unlink-confirm">
              Remove
            </Button>
          </>
        }
      >
        <p className={s.done}>
          {first} stays in your tree. You can link {first} to {lastUnlink.current?.who} again whenever you like.
        </p>
        {error ? <p className={s.error} role="alert">{error}</p> : null}
      </Dialog>
      <Dialog
        open={confirm === 'remove'}
        onClose={() => { setError(''); setConfirm(false) }}
        title={`Remove ${first} from your tree?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => { setError(''); setConfirm(false) }}>
              Keep
            </Button>
            <Button
              variant="danger"
              busy={busy}
              onClick={() => run(async () => {
                await fam.actions.remove(p.relId)
                setConfirm(false)
                close()
              })}
            >
              Remove
            </Button>
          </>
        }
      >
        <p className={s.done}>{first} leaves your tree, and you leave {possessive(first)}. You still follow each other.</p>
        {confirm === 'remove' && error ? <p className={s.error} role="alert">{error}</p> : null}
      </Dialog>
    </Sheet>
  )
}

function Block({ title, children, ui }) {
  return (
    <section className={s.block} data-ui={ui}>
      <h3 className={s.blockHead}>{title}</h3>
      <div className={s.blockBody}>{children}</div>
    </section>
  )
}

/** Who they are to you, in both people's words. */
function ToYou({ p, you, structure }) {
  if (you) {
    const n = structure.count - 1
    return (
      <Block title="Your family" ui="person-to-you">
        {/* the same count as the band's "10 people": you, and everyone with you */}
        <p>{n ? `You and ${n} ${n === 1 ? 'other' : 'others'} make up your family tree.` : 'Add the people you love and they join you here.'}</p>
      </Block>
    )
  }
  const lines = []
  if (p.status === 'asked') {
    lines.push(<p key="a">You asked {p.first} to be your {inSentence(p.word)}. {p.first} joins your tree after saying yes.</p>)
  } else {
    if (inSentence(p.word)) lines.push(<p key="w">{p.first} is your {inSentence(p.word)}.</p>)
    if (p.theirWord) lines.push(<p key="t">You&apos;re {possessive(p.first)} {inSentence(p.theirWord)}.</p>)
    const when = p.kind === 'user' ? since(p.source?.accepted_at) : since(p.source?.created_at)
    if (when) lines.push(<p key="s" className="a-mute">In your tree since {when}.</p>)
  }
  return lines.length ? <Block title="To you" ui="person-to-you">{lines}</Block> : null
}

/** Their details: an account or a tag, a birth date when known, links to your other relatives. */
function Details({ p, you, structure, canWrite, busy, onUnlink }) {
  const lines = []
  if (p.kind === 'tag') {
    lines.push(
      <p key="tag">
        {p.info?.pet
          ? `${p.first} is in your tree without an account. Tag ${p.first} in your stories.`
          : `${p.first} is in your tree without an account. Tag ${p.first} in your stories, and ${p.first} can claim this profile after joining.`}
      </p>,
    )
  } else if (p.username) {
    lines.push(<p key="acct">{you ? 'You are' : `${p.first} is`} on Our Family Socials as @{p.username}.</p>)
  }
  for (const [i, line] of lifeLines(p, you).entries()) lines.push(<p key={`life${i}`}>{line}</p>)
  if (you && p.source?.birth_date && p.source.birth_date_visibility === 'only_me') lines.push(<p key="only" className="a-mute">Only you see your birthday.</p>)
  const others = p.kind === 'tag' ? (p.source?.relationships || []).filter((l) => `u:${l.user_id}` !== structure.me) : []
  if (others.length) {
    lines.push(
      <div key="links" className={s.links}>
        {others.map((l) => {
          const who = l.display_name?.split(/\s+/)[0] || l.username
          return (
            <div key={l.id} className={s.link}>
              <span>
                {p.first} is {possessive(who)} {inSentence(l.relationship_type)}
              </span>
              {canWrite ? <IconButton icon="close" label={`Remove the link to ${l.display_name || l.username}`} onClick={() => onUnlink(l, who)} disabled={busy} data-ui="tag-unlink" /> : null}
            </div>
          )
        })}
      </div>,
    )
  }
  return lines.length ? <Block title="Details" ui="person-details">{lines}</Block> : null
}

/** The stories they are in that you may open: a person's own stories, or the stories a tag is tagged in. */
function Stories({ p, you, open, onSettled }) {
  const [state, setState] = useState({ key: null, list: null, failed: false })
  const key = p.kind === 'tag' ? `t:${p.tagId}` : p.username ? `u:${p.username}` : null
  useEffect(() => {
    if (!open || !key || state.key === key) return undefined
    let live = true
    setState({ key, list: null, failed: false })
    const path = p.kind === 'tag' ? `/tag-profiles/${p.tagId}/events` : `/users/${encodeURIComponent(p.username)}/events`
    apiFetch(path, { query: { limit: 3 } })
      .then((list) => live && setState({ key, list: (list || []).slice(0, 3), failed: false }))
      .catch(() => live && setState({ key, list: [], failed: true }))
    return () => {
      live = false
    }
  }, [open, key]) // eslint-disable-line react-hooks/exhaustive-deps
  const settledNow = !key || (state.key === key && state.list != null)
  useEffect(() => {
    if (settledNow) onSettled?.()
  }, [settledNow, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!key) return null
  const title = p.kind === 'tag' ? `Stories with ${p.first}` : you ? 'Your stories' : `${possessive(p.first)} stories`
  const all = p.kind === 'tag' ? `/tag-profile/${p.tagId}` : `/profile/${p.username}`
  const list = state.key === key ? state.list : null
  const allLink = (
    <Link to={all} state={p.kind === 'tag' ? FROM_TREE : undefined} className={s.allLink}>
      {p.kind === 'tag' ? `Every story with ${p.first}` : you ? 'All your stories' : `All ${possessive(p.first)} stories`} <Icon name="chevron-right" size={16} />
    </Link>
  )
  return (
    <Block title={title} ui="person-stories">
      {list == null ? (
        <>
          <Skeleton h={52} r={12} />
          <Skeleton h={52} r={12} w="80%" />
        </>
      ) : state.failed ? (
        // the list did not arrive: never claim there are none; the page has them all
        allLink
      ) : list.length ? (
        <>
          {list.map((e) => (
            <Link key={e.id} to={`/event/${e.slug || e.id}`} className={s.story} data-ui="person-story">
              {e.cover_image_url ? <img className={s.storyCover} src={imageSrc(e.cover_image_url, 'small')} alt="" loading="lazy" /> : <span className={s.storyCover} aria-hidden="true" />}
              <span className={s.storyText}>
                <span className={s.storyTitle}>{e.title}</span>
                {e.start_date ? <span className={s.storyDate}>{dateRange(e.start_date, e.end_date, { short: true })}</span> : null}
              </span>
            </Link>
          ))}
          {/* a tag's page is "Open {first}'s page" below: one way there, not two */}
          {p.kind === 'tag' ? null : allLink}
        </>
      ) : (
        // the server lists only the stories you may open: never claim they have none
        <p className="a-mute">{p.kind === 'tag' ? `Tag ${p.first} in a story and it shows here.` : you ? 'Your stories show here.' : `Stories ${p.first} shares with you show here.`}</p>
      )}
    </Block>
  )
}

/** Link a tag to one of your relatives with an account: "{tag} is {relative}'s {word}". */
function LinkForm({ p, structure, busy, error, onCancel, onLink }) {
  const linked = new Set((p.source?.relationships || []).map((l) => `u:${l.user_id}`))
  const options = useMemo(
    () => [...structure.people.values()].filter((x) => x.kind === 'user' && x.status === 'confirmed' && !linked.has(x.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [structure, p], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const [who, setWho] = useState(options[0]?.id || '')
  const [word, setWord] = useState('')
  const [more, setMore] = useState(false)
  const person = structure.people.get(who)
  // the words a tag is most likely to be: a pet's first
  const common = [...COMMON, 'pet', 'child']
  const words = more ? TYPE_GROUPS.flatMap((g) => g.words) : p.info?.pet ? ['pet', ...common.filter((w) => w !== 'pet')] : common
  return (
    <form className={s.linkForm} onSubmit={(e) => { e.preventDefault(); if (who && word) onLink(person.userId, word, person.first) }} data-ui="tag-link-form">
      {options.length ? (
        <>
          <Field label={`Link ${p.first} to`}>
            <select value={who} onChange={(e) => setWho(e.target.value)} className={s.select} data-ui="tag-link-who">
              {options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
          <span className={s.sectionHead} id="tag-link-word">
            {p.first} is {person ? possessive(person.first) : 'their'}…
          </span>
          <div className={s.chips} role="group" aria-labelledby="tag-link-word">
            {words.map((w) => (
              <Chip key={w} selected={word === w} onClick={() => setWord(word === w ? '' : w)}>
                {capitalise(w)}
              </Chip>
            ))}
          </div>
          {more ? null : (
            <button type="button" className={s.moreWords} onClick={() => setMore(true)}>
              More words <Icon name="chevron-down" size={16} />
            </button>
          )}
          {person && word ? <p className={s.sentence}>{p.first} is {possessive(person.first)} {word}</p> : null}
          {error ? <p className={s.error} role="alert">{error}</p> : null}
          <div className={s.photoButtons}>
            <Button type="submit" busy={busy} disabled={!who || !word}>
              Link
            </Button>
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className={s.done}>Everyone in your tree with an account is already linked to {p.first}.</p>
          <Button variant="ghost" onClick={onCancel}>
            Back
          </Button>
        </>
      )}
    </form>
  )
}
