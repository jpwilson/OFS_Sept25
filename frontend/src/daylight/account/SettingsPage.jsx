// Settings in the new look (owner: the Settings batch, round 1; plan B "B3"). /settings
// The page's title is its label in the You menu. No back link (plan decision 3).
//   Appearance   account/Appearance.jsx (the dark-core batch fills it; nothing until then)
//   Email        GET/PUT /users/me/notification-preferences: the master switch and the emails
//                the server sends today (comments.py, events.py and users.py's follow
//                requests check these keys); "Choose people" opens a sheet of the people you
//                follow, GET /users/me/following and PATCH .../{id}/notify-events
//   Account      links to Edit profile and Plan and billing
// Every switch changes at once and saves; if the save fails it goes back and its row says so.
// The classic page (pages/Preferences.jsx) still shows with ?look=classic.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { apiFetch } from '../lib/http.js'
import { Avatar, Button, Loading, Sheet, Skeleton, Switch } from '../ui/index.js'
import { AccountPage, LoadError, Row, Section } from './index.js'
import { Appearance } from './Appearance.jsx'
import s from './SettingsPage.module.css'

const PREFS = '/users/me/notification-preferences'
const MASTER = 'email_notifications_enabled'
const STORIES = 'notify_new_event_from_followed'
// The emails the server sends, each with the key that stops it. The other keys the server
// stores (share-link views, invitee emails, tags, trial reminders) send nothing today, so they
// get no switch here.
const EMAILS = [
  { key: 'notify_new_comment', label: 'Comments on your stories', note: 'When someone comments on a story of yours.' },
  { key: STORIES, label: 'New stories', note: 'When someone you follow shares a story.' },
  { key: 'notify_new_follower', label: 'Follow requests', note: 'When someone asks to follow you, and when someone says yes to you.' },
]

/** What a failed save says on its row. */
function saveError(e) {
  if (e?.status === 403 || e?.status === 0) return e.message
  return "That didn't save. Try again."
}

/**
 * Optimistic switches: flip(key, next) shows the change at once and saves it; if the save
 * throws, the switch goes back and errors[key] says why. One save per key at a time.
 */
function useSwitches(save) {
  const [values, setValues] = useState({})
  const [errors, setErrors] = useState({})
  const busy = useRef(new Set())
  const flip = useCallback(
    (key, next) => {
      if (busy.current.has(key)) return
      busy.current.add(key)
      setValues((v) => ({ ...v, [key]: next }))
      setErrors((er) => ({ ...er, [key]: null }))
      Promise.resolve()
        .then(() => save(key, next))
        .catch((e) => {
          setValues((v) => ({ ...v, [key]: !next }))
          setErrors((er) => ({ ...er, [key]: saveError(e) }))
        })
        .finally(() => busy.current.delete(key))
    },
    [save],
  )
  return { values, setValues, errors, flip }
}

/** A load: {status: 'loading'|'ready'|'error', data, reload}. */
function useLoad(path) {
  const [st, setSt] = useState({ status: 'loading', data: null })
  const reload = useCallback(() => {
    setSt((x) => ({ ...x, status: 'loading' }))
    apiFetch(path)
      .then((data) => setSt({ status: 'ready', data }))
      .catch(() => setSt({ status: 'error', data: null }))
  }, [path])
  useEffect(reload, [reload])
  return { ...st, reload }
}

const savePref = (key, value) => apiFetch(PREFS, { method: 'PUT', body: { [key]: value } })
const savePerson = (id, notify) => apiFetch(`/users/me/following/${id}/notify-events`, { method: 'PATCH', query: { notify } })
const nameOf = (p) => p.display_name || p.full_name || p.username

function RowsLoading() {
  return (
    <Loading label="Loading your email settings">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={s.skelRow}>
          <Skeleton w={i % 2 ? '52%' : '64%'} h={18} />
          <Skeleton w={48} h={28} r={14} />
        </div>
      ))}
    </Loading>
  )
}

function PeopleSheet({ open, onClose, people, values, errors, flip }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="New stories from"
      footer={
        <Button full onClick={onClose}>
          Done
        </Button>
      }
    >
      <div className={s.sheetBody} data-ui="settings-people">
        <p className={s.sheetLead}>Choose whose new stories we email you about.</p>
        <Section>
          {people.map((p) => (
            <Row
              key={p.user_id}
              label={
                <span className={s.person}>
                  <Avatar name={nameOf(p)} src={p.avatar_url} size={36} />
                  <span className={s.personName}>{nameOf(p)}</span>
                </span>
              }
              control={<Switch checked={values[p.user_id] !== false} onChange={(next) => flip(p.user_id, next)} />}
              error={errors[p.user_id]}
            />
          ))}
        </Section>
      </div>
    </Sheet>
  )
}

export default function SettingsPage() {
  const { user, loading: authLoading } = useAuth() || {}
  const navigate = useNavigate()
  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { replace: true, state: { from: '/settings' } })
  }, [authLoading, user, navigate])

  const prefsLoad = useLoad(PREFS)
  const prefs = useSwitches(savePref)
  const { setValues: setPrefs } = prefs
  useEffect(() => {
    if (prefsLoad.status === 'ready') setPrefs(prefsLoad.data || {})
  }, [prefsLoad.status, prefsLoad.data, setPrefs])

  const followingLoad = useLoad('/users/me/following')
  const people = useSwitches(savePerson)
  const { setValues: setPeople } = people
  const following = followingLoad.status === 'ready' && Array.isArray(followingLoad.data) ? followingLoad.data : []
  useEffect(() => {
    if (followingLoad.status === 'ready' && Array.isArray(followingLoad.data)) {
      setPeople(Object.fromEntries(followingLoad.data.map((f) => [f.user_id, f.notify_new_events !== false])))
    }
  }, [followingLoad.status, followingLoad.data, setPeople])
  const [choosing, setChoosing] = useState(false)

  if (!user) return null

  const v = prefs.values
  const master = v[MASTER] !== false
  const storiesOn = master && v[STORIES] !== false
  const chosen = following.filter((f) => people.values[f.user_id] !== false).length
  const fromNote =
    chosen === following.length
      ? following.length === 1
        ? 'The one person you follow'
        : `All ${following.length} people you follow`
      : chosen === 0
        ? 'Nobody yet'
        : `${chosen} of ${following.length} people you follow`
  const peopleFailed = Object.values(people.errors).some(Boolean)

  let email
  if (prefsLoad.status === 'error') {
    email = <LoadError title="Your email settings did not load." onRetry={prefsLoad.reload} retrying={false} />
  } else if (prefsLoad.status === 'loading' && !Object.keys(v).length) {
    email = <RowsLoading />
  } else {
    email = (
      <>
        <Row
          label="Emails from Our Family Socials"
          note={master ? 'Turn off to stop every email below.' : 'Turn on to get the emails below.'}
          control={<Switch checked={master} onChange={(next) => prefs.flip(MASTER, next)} />}
          error={prefs.errors[MASTER]}
        />
        {EMAILS.map((e) => (
          <Fragment key={e.key}>
            <Row
              label={e.label}
              note={e.note}
              control={<Switch checked={master && v[e.key] !== false} disabled={!master} onChange={(next) => prefs.flip(e.key, next)} />}
              error={prefs.errors[e.key]}
            />
            {e.key === STORIES && storiesOn && followingLoad.status === 'error' ? (
              <Row
                className={s.sub}
                label="From"
                note="The people you follow did not load."
                control={
                  <Button variant="ghost" size="sm" onClick={followingLoad.reload}>
                    Try again
                  </Button>
                }
              />
            ) : null}
            {e.key === STORIES && storiesOn && following.length ? (
              <Row
                className={s.sub}
                label="From"
                note={fromNote}
                control={
                  <Button variant="ghost" size="sm" onClick={() => setChoosing(true)} aria-label="Choose people" data-ui="settings-choose">
                    Choose
                  </Button>
                }
                error={peopleFailed && !choosing ? "A change didn't save. Choose people to try again." : null}
              />
            ) : null}
          </Fragment>
        ))}
      </>
    )
  }

  return (
    <AccountPage title="Settings">
      <Appearance />
      <Section
        title="Email"
        note={user.email ? <span className={s.wrap}>We send these to {user.email}.</span> : null}
        bare={prefsLoad.status === 'error'}
      >
        {email}
      </Section>
      <Section title="Account">
        <Row label="Edit profile" note="Your name, photo and bio" to={`/profile/${user.username}/edit`} />
        <Row label="Plan and billing" note="Your plan, payments and receipts" to="/billing" />
      </Section>
      <PeopleSheet open={choosing} onClose={() => setChoosing(false)} people={following} values={people.values} errors={people.errors} flip={people.flip} />
    </AccountPage>
  )
}
