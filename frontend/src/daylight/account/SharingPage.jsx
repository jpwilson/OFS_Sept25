// Sharing and groups in the new look (owner: the Sharing and groups batch, round 2; plan B
// "B6", plan A batch 6; phone review items 44, 49, 51, 52 and 102). /groups
// The page's title is its label in the Family menu. No back link (plan decision 3).
// Top to bottom, the same calls as the classic pages/Groups.jsx:
//   Invite your family   POST /invitations/link: the one reusable link (one line, Copy, and the
//                        phone's own share sheet); "Invite by email" opens InviteSheet; "Find
//                        people" opens the top bar's people search (the classic page's own
//                        search box is gone)
//   Email invitations    GET /invitations (the ones with an email); POST /invitations/{id}/resend
//                        (a 429 says the day's 25 are used up, in the server's words) and
//                        DELETE /invitations/{id}
//   Asking to follow you GET /users/me/follow-requests; POST .../{request_id}/accept|reject
//                        (also in Notifications)
//   People who follow you GET /users/me/followers; PATCH .../{id}/close-family?close_family=
//   Groups               GET /custom-groups/; GroupSheet makes, edits and deletes them
//   Story links          GET /share-links; Manage opens the story's ShareSheet; a link that ran
//                        out can be removed (DELETE /events/{id}/share)
// Each part loads on its own and shows its own error with Try again. At most three loads run at
// once (the database allows few connections). Sample answers: account/sample/sharing.js.
// Scenes: scripts/daylight/scenes/sharing.mjs. ?look=classic still shows the classic page.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { apiFetch } from '../lib/http.js'
import { plural } from '../lib/format.js'
import { SearchSheet } from '../shell/SearchSheet.jsx'
import ShareSheet from '../story/ShareSheet.jsx'
import { Avatar } from '../ui/Avatar.jsx'
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { Switch } from '../ui/Switch.jsx'
import { cx } from '../ui/cx.js'
import { AccountPage, LoadError, Row, Section } from './index.js'
import GroupSheet from './GroupSheet.jsx'
import InviteSheet from './InviteSheet.jsx'
import k from './kit.module.css'
import s from './SharingPage.module.css'

const FOLLOWERS_SHOWN = 12
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const nameOf = (p) => p.display_name || p.full_name || p.username

// ---------------------------------------------------------------- helpers

/** Server times are naive UTC (datetime.utcnow()); read them as UTC. */
function serverDate(v) {
  if (!v) return null
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}
const shortDate = (d) => (d ? `${MON[d.getMonth()]} ${d.getDate()}${d.getFullYear() === new Date().getFullYear() ? '' : `, ${d.getFullYear()}`}` : '')
const untilWords = (d) => d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })

/** What a failed action says: the server's own words where it gives them. */
function failWords(e, fallback) {
  if (e?.status === 0) return 'Could not reach Our Family Socials. Check your connection and try again.'
  const said = typeof e?.data?.detail === 'string' ? e.data.detail : null
  if (said && [400, 403, 404, 429].includes(e?.status)) return said
  return fallback
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // older phones: a hidden field and the copy command
    try {
      const t = document.createElement('textarea')
      t.value = text
      t.setAttribute('readonly', '')
      t.style.position = 'fixed'
      t.style.opacity = '0'
      document.body.appendChild(t)
      t.select()
      const done = document.execCommand('copy')
      t.remove()
      return done
    } catch {
      return false
    }
  }
}
const canNativeShare = () => typeof navigator !== 'undefined' && typeof navigator.share === 'function'

// at most three requests at once: the page asks for six things
let running = 0
const waiting = []
function limited(fn) {
  return new Promise((resolve, reject) => {
    const go = () => {
      running++
      fn()
        .then(resolve, reject)
        .finally(() => {
          running--
          waiting.shift()?.()
        })
    }
    if (running < 3) go()
    else waiting.push(go)
  })
}

/** {status: 'loading'|'ready'|'error', data, reload}. pick shapes the answer. */
function useLoad(path, pick, { method = 'GET', skip = false } = {}) {
  const [st, setSt] = useState({ status: skip ? 'idle' : 'loading', data: null })
  const pickRef = useRef(pick)
  const seq = useRef(0)
  const reload = useCallback(() => {
    const n = ++seq.current
    setSt((x) => ({ ...x, status: x.data == null ? 'loading' : x.status }))
    return limited(() => apiFetch(path, { method }))
      .then((d) => n === seq.current && setSt({ status: 'ready', data: pickRef.current ? pickRef.current(d) : d }))
      .catch(() => n === seq.current && setSt({ status: 'error', data: null }))
  }, [path, method])
  useEffect(() => {
    if (!skip) reload()
  }, [reload, skip])
  return { ...st, reload }
}

const asList = (d) => (Array.isArray(d) ? d : [])

function RowsLoading({ label, rows = 2 }) {
  return (
    <div className={k.box}>
      <Loading label={label}>
        {Array.from({ length: rows }, (_, i) => (
          <div key={i} className={s.skelRow}>
            <Skeleton w={36} h={36} r={18} />
            <Skeleton w={i % 2 ? '46%' : '58%'} h={16} />
          </div>
        ))}
      </Loading>
    </div>
  )
}

/** A whole-row button in an account box, like a Row with `to`. */
function ActionRow({ icon, label, note, onClick, ui }) {
  return (
    <button type="button" className={cx(k.row, k.rowLink, s.action)} onClick={onClick} data-ui={ui}>
      {icon ? (
        <span className={s.actionIcon} aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
      ) : null}
      <span className={k.rowText}>
        <span className={k.rowLabel}>{label}</span>
        {note ? <span className={k.rowNote}>{note}</span> : null}
      </span>
      <Icon name="chevron-right" size={20} className={k.chevron} />
    </button>
  )
}

/** A person's face and name, linking to their profile. */
function Person({ p, sub }) {
  return (
    <span className={s.person}>
      <Avatar name={nameOf(p)} src={p.avatar_url} size={40} />
      <span className={s.personText}>
        <Link to={`/profile/${p.username}`} className={s.personName}>
          {nameOf(p)}
        </Link>
        {sub ? <span className={s.personSub}>{sub}</span> : null}
      </span>
    </span>
  )
}

// ---------------------------------------------------------------- invite your family

function useInviteLink() {
  const [st, setSt] = useState({ status: 'loading', url: null })
  const asked = useRef(false)
  const load = useCallback(() => {
    setSt({ status: 'loading', url: null })
    limited(() => apiFetch('/invitations/link', { method: 'POST' }))
      .then((d) => setSt(d?.invite_url ? { status: 'ready', url: d.invite_url } : { status: 'error', url: null }))
      .catch(() => setSt({ status: 'error', url: null }))
  }, [])
  useEffect(() => {
    // once per visit: the server hands back the same link each time, but two first asks at
    // once could each make one
    if (asked.current) return
    asked.current = true
    load()
  }, [load])
  return { ...st, reload: load }
}

function InviteBlock({ link, user, onEmail, onFind }) {
  const [copied, setCopied] = useState(null) // 'link' | 'message'
  const [problem, setProblem] = useState(null)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const from = user?.display_name || user?.full_name || user?.username
  const words = `I'd love for you to join me on Our Family Socials. It's a private place where I share our family's stories and photos with the people I care about.${from ? `\n\n- ${from}` : ''}`
  const message = `${words}\n\nJoin here: ${link.url}`

  const copy = async (what) => {
    setProblem(null)
    const done = await copyText(what === 'link' ? link.url : message)
    if (!done) {
      setProblem('Copying did not work here. Press and hold the link to copy it.')
      return
    }
    setCopied(what)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(null), 2000)
  }
  const share = async () => {
    setProblem(null)
    try {
      await navigator.share({ title: 'Join me on Our Family Socials', text: words, url: link.url })
    } catch (e) {
      if (e?.name !== 'AbortError') copy('message')
    }
  }

  let top
  if (link.status === 'error') {
    // compact, inside the box (a full LoadError card would sit in a box in a box)
    top = (
      <div className={s.linkBlock} data-ui="load-error">
        <p className={s.linkLabel}>Your invite link</p>
        <p className={s.problem} role="alert">
          Your invite link did not load. Check your connection and try again.
        </p>
        <Button variant="ghost" onClick={link.reload} className={s.retry}>
          Try again
        </Button>
      </div>
    )
  } else if (link.status === 'loading') {
    top = (
      <div className={s.linkBlock} aria-busy="true" data-ui="invite-loading">
        <Skeleton h={52} r={14} />
        <Skeleton h={48} r={14} />
      </div>
    )
  } else {
    top = (
      <div className={s.linkBlock} data-ui="invite-link">
        <p className={s.linkLabel}>Your invite link</p>
        <div className={s.linkRow}>
          <Icon name="link" size={18} className={s.linkIcon} />
          <span className={s.url} title={link.url} data-ui="invite-url">
            {link.url.replace(/^https?:\/\/(www\.)?/, '')}
          </span>
        </div>
        <div className={s.linkButtons}>
          <Button icon={copied === 'link' ? 'check' : undefined} onClick={() => copy('link')} data-ui="invite-copy">
            {copied === 'link' ? 'Copied' : 'Copy link'}
          </Button>
          {canNativeShare() ? (
            <Button variant="ghost" icon="share" onClick={share} data-ui="invite-share">
              Share
            </Button>
          ) : (
            <Button variant="ghost" icon={copied === 'message' ? 'check' : undefined} onClick={() => copy('message')} data-ui="invite-copy-message">
              {copied === 'message' ? 'Copied' : 'Copy message'}
            </Button>
          )}
        </div>
        <p className={s.linkHint}>Send it by text, WhatsApp or email. It works for everyone you send it to.</p>
        {problem ? (
          <p className={s.problem} role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    )
  }

  return (
    <Section title="Invite your family" note="When someone joins with your link, you follow each other." id="invite">
      {top}
      <ActionRow icon="plus" label="Invite by email" note="We send them an email with a link to join." onClick={onEmail} ui="invite-email" />
      <ActionRow icon="search" label="Find people" note="Already here? Find them by name and follow them." onClick={onFind} ui="find-people" />
    </Section>
  )
}

// ---------------------------------------------------------------- email invitations

function InvitationRow({ inv, onChanged }) {
  const [busy, setBusy] = useState(null) // 'resend' | 'cancel'
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  const [asking, setAsking] = useState(false)
  const who = inv.invited_name || inv.invited_email
  const sent = serverDate(inv.last_sent_at || inv.created_at)
  const joined = inv.status === 'signed_up'
  const left = inv.resends_remaining

  const resend = async () => {
    setBusy('resend')
    setError(null)
    setNote(null)
    try {
      await apiFetch(`/invitations/${inv.id}/resend`, { method: 'POST' })
      setNote('Sent again just now.')
      onChanged?.()
    } catch (e) {
      setError(failWords(e, 'It did not send. Try again in a moment.'))
    } finally {
      setBusy(null)
    }
  }
  const cancel = async () => {
    setBusy('cancel')
    setError(null)
    try {
      await apiFetch(`/invitations/${inv.id}`, { method: 'DELETE' })
      setAsking(false)
      onChanged?.()
    } catch (e) {
      setAsking(false)
      setError(failWords(e, 'The invitation is still there. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const bits = []
  if (inv.invited_name) bits.push(inv.invited_email)
  if (joined) bits.push(inv.signed_up_at ? `Joined ${shortDate(serverDate(inv.signed_up_at))}` : 'Joined')
  else {
    bits.push(sent ? `Sent ${shortDate(sent)}` : 'Sent')
    if (left === 0) bits.push('No resends left')
  }
  if (note) bits.push(note)

  let control = null
  if (joined) {
    control = inv.resulting_user?.username ? (
      <Button variant="ghost" size="sm" to={`/profile/${inv.resulting_user.username}`}>
        See profile
      </Button>
    ) : null
  } else {
    control = (
      <>
        {left === undefined || left > 0 ? (
          <Button variant="ghost" size="sm" onClick={resend} busy={busy === 'resend'} disabled={!!busy} data-ui="invite-resend">
            Resend
          </Button>
        ) : null}
        <Button variant="quiet" size="sm" onClick={() => setAsking(true)} disabled={!!busy} className={s.cancel} data-ui="invite-cancel">
          Cancel
        </Button>
      </>
    )
  }

  return (
    <>
      <Row
        label={
          <span className={s.inviteWho}>
            {joined ? <Icon name="check" size={18} className={s.joined} /> : null}
            <span>{who}</span>
          </span>
        }
        note={bits.join(' · ')}
        control={control}
        error={error}
        className={s.inviteRow}
      />
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Cancel the invitation to ${who}?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setAsking(false)}>
              Keep it
            </Button>
            <Button variant="danger" onClick={cancel} busy={busy === 'cancel'} data-ui="invite-cancel-yes">
              Cancel it
            </Button>
          </>
        }
      >
        <p className={s.dialogText}>The link in their email stops working. You can invite them again later.</p>
      </Dialog>
    </>
  )
}

function InvitationsSection({ invites }) {
  if (invites.status === 'ready' && !invites.data.length) return null
  let body
  if (invites.status === 'error') body = <LoadError title="Your email invitations did not load." onRetry={invites.reload} retrying={false} />
  else if (invites.status !== 'ready') body = <RowsLoading label="Loading your invitations" />
  else {
    const list = [...invites.data].sort((a, b) => (a.status === 'signed_up') - (b.status === 'signed_up'))
    body = (
      <div className={k.box} data-ui="invitations">
        {list.map((inv) => (
          <InvitationRow key={inv.id} inv={inv} onChanged={invites.reload} />
        ))}
      </div>
    )
  }
  return (
    <Section title="Email invitations" note="If one gets lost, you can send it again twice." bare id="invitations">
      {body}
    </Section>
  )
}

// ---------------------------------------------------------------- asking to follow you

function RequestRow({ r, onAnswered }) {
  const [busy, setBusy] = useState(null)
  const [done, setDone] = useState(null)
  const [error, setError] = useState(null)
  const answer = async (yes) => {
    setBusy(yes ? 'yes' : 'no')
    setError(null)
    try {
      await apiFetch(`/users/me/follow-requests/${r.request_id}/${yes ? 'accept' : 'reject'}`, { method: 'POST' })
      setDone(yes ? `You accepted. ${String(nameOf(r)).split(' ')[0]} now follows you.` : 'You said not now.')
      onAnswered?.(yes)
    } catch (e) {
      setError(failWords(e, 'That did not go through. Try again in a moment.'))
    } finally {
      setBusy(null)
    }
  }
  return (
    <Row
      label={<Person p={r} sub="Wants to follow you" />}
      control={
        done ? null : (
          <>
            <Button size="sm" onClick={() => answer(true)} busy={busy === 'yes'} disabled={!!busy}>
              Accept
            </Button>
            <Button size="sm" variant="ghost" onClick={() => answer(false)} busy={busy === 'no'} disabled={!!busy}>
              Not now
            </Button>
          </>
        )
      }
      note={done}
      error={error}
      className={s.personRow}
    />
  )
}

function RequestsSection({ requests, onAccepted }) {
  if (requests.status !== 'ready' || !requests.data.length) return null
  return (
    <Section title="Asking to follow you" id="requests">
      {requests.data.map((r) => (
        <RequestRow key={r.request_id} r={r} onAnswered={(yes) => yes && onAccepted()} />
      ))}
    </Section>
  )
}

// ---------------------------------------------------------------- people who follow you

function FollowersSection({ followers }) {
  const [close, setClose] = useState({})
  const [errors, setErrors] = useState({})
  const [all, setAll] = useState(false)
  const busy = useRef(new Set())

  const list = followers.status === 'ready' ? followers.data.filter((f) => f.status === 'accepted' || f.status == null) : []
  const isClose = (f) => (close[f.id] !== undefined ? close[f.id] : !!f.is_close_family)

  const flip = (f, next) => {
    if (busy.current.has(f.id)) return
    busy.current.add(f.id)
    setClose((c) => ({ ...c, [f.id]: next }))
    setErrors((e) => ({ ...e, [f.id]: null }))
    apiFetch(`/users/me/followers/${f.id}/close-family`, { method: 'PATCH', query: { close_family: next } })
      .catch((e) => {
        setClose((c) => ({ ...c, [f.id]: !next }))
        setErrors((er) => ({ ...er, [f.id]: e?.status === 403 || e?.status === 0 ? e.message : "That didn't save. Try again." }))
      })
      .finally(() => busy.current.delete(f.id))
  }

  let body
  if (followers.status === 'error') body = <LoadError title="The people who follow you did not load." onRetry={followers.reload} retrying={false} />
  else if (followers.status !== 'ready') body = <RowsLoading label="Loading the people who follow you" rows={3} />
  else if (!list.length) {
    body = (
      <div className={cx(k.box, s.emptyBox)} data-ui="followers-empty">
        <p className={s.emptyText}>Nobody follows you yet. Send your invite link to your family, and they appear here when they join.</p>
      </div>
    )
  } else {
    const sorted = [...list].sort((a, b) => nameOf(a).localeCompare(nameOf(b)))
    const shown = all ? sorted : sorted.slice(0, FOLLOWERS_SHOWN)
    const closeCount = list.filter(isClose).length
    body = (
      <div className={k.box} data-ui="followers">
        <div className={s.colHead} aria-hidden="true">
          <span>{plural(list.length, 'person', 'people')}</span>
          <span>Close family</span>
        </div>
        {shown.map((f) => (
          <Row
            key={f.id}
            label={<Person p={f} sub={`@${f.username}`} />}
            // wrapped, so the row's words stay a link to their profile and do not toggle the switch
            control={
              <span className={s.switchWrap}>
                <Switch checked={isClose(f)} onChange={(next) => flip(f, next)} label={`${nameOf(f)}: close family`} data-ui="close-family" />
              </span>
            }
            error={errors[f.id]}
            className={s.personRow}
          />
        ))}
        {sorted.length > FOLLOWERS_SHOWN ? (
          <div className={s.more}>
            <Button variant="quiet" size="sm" onClick={() => setAll(!all)} iconAfter={all ? 'chevron-up' : 'chevron-down'}>
              {all ? 'Show fewer' : `Show all ${sorted.length}`}
            </Button>
          </div>
        ) : null}
        <p className="a-sr" aria-live="polite">
          {closeCount === 1 ? '1 person is close family.' : `${closeCount} people are close family.`}
        </p>
      </div>
    )
  }
  return (
    <Section title="People who follow you" note="Close family also see the stories you share with close family only." bare id="followers">
      {body}
    </Section>
  )
}

// ---------------------------------------------------------------- groups

function GroupsSection({ groups, onOpen }) {
  let body
  if (groups.status === 'error') body = <LoadError title="Your groups did not load." onRetry={groups.reload} retrying={false} />
  else if (groups.status !== 'ready') body = <RowsLoading label="Loading your groups" />
  else {
    const list = [...groups.data].sort((a, b) => String(a.name).localeCompare(String(b.name)))
    body = (
      <div className={k.box} data-ui="groups">
        {list.map((g) => (
          <ActionRow key={g.id} icon="people" label={g.name} note={plural(g.member_count || 0, 'person', 'people')} onClick={() => onOpen(g)} ui="group-row" />
        ))}
        <ActionRow icon="plus" label="New group" note={list.length ? null : 'For a story only a few should see, like your cousins.'} onClick={() => onOpen(null)} ui="group-new" />
      </div>
    )
  }
  return (
    <Section title="Groups" note="Share a story with just the people in a group. Choose the group when you choose who can see the story." bare id="groups">
      {body}
    </Section>
  )
}

// ---------------------------------------------------------------- story links

function LinkRow({ l, onManage, onRemoved }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const until = serverDate(l.expires_at)
  const expired = l.is_expired ?? (until ? until < new Date() : false)
  const views = l.view_count ? plural(l.view_count, 'view') : 'No views yet'
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await apiFetch(`/events/${l.event_id}/share`, { method: 'DELETE' })
      onRemoved?.()
    } catch (e) {
      setError(failWords(e, 'It was not removed. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Row
      label={
        <Link to={`/event/${l.event_id}`} className={s.storyLink}>
          {l.event_title}
        </Link>
      }
      note={`${expired ? `Ran out ${until ? shortDate(until) : ''}` : until ? `Works until ${untilWords(until)}` : 'Works for now'} · ${views}`}
      control={
        expired ? (
          <Button variant="quiet" size="sm" onClick={remove} busy={busy} className={s.cancel} data-ui="link-remove">
            Remove
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => onManage(l)} data-ui="link-manage">
            Manage
          </Button>
        )
      }
      error={error}
    />
  )
}

function LinksSection({ shared, onManage }) {
  if (shared.status === 'ready' && !shared.data.length) return null
  let body
  if (shared.status === 'error') body = <LoadError title="Your story links did not load." onRetry={shared.reload} retrying={false} />
  else if (shared.status !== 'ready') body = <RowsLoading label="Loading your story links" />
  else {
    const now = new Date()
    const live = (l) => !(l.is_expired ?? (serverDate(l.expires_at) && serverDate(l.expires_at) < now))
    const list = [...shared.data].sort((a, b) => live(b) - live(a) || String(b.shared_on || '').localeCompare(String(a.shared_on || '')))
    body = (
      <div className={k.box} data-ui="story-links">
        {list.map((l) => (
          <LinkRow key={l.event_id} l={l} onManage={onManage} onRemoved={shared.reload} />
        ))}
      </div>
    )
  }
  return (
    <Section title="Story links you've shared" note="Anyone with one of these links can open that story, without an account." bare id="links">
      {body}
    </Section>
  )
}

// ---------------------------------------------------------------- the page

export default function SharingPage() {
  const { user, loading: authLoading } = useAuth() || {}
  const navigate = useNavigate()
  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { replace: true, state: { from: '/groups' } })
  }, [authLoading, user, navigate])
  if (!user) return null
  return <Sharing user={user} />
}

function Sharing({ user }) {
  const link = useInviteLink()
  const invites = useLoad('/invitations', (d) => asList(d?.invitations || d).filter((i) => i.invited_email))
  const requests = useLoad('/users/me/follow-requests', asList)
  const followers = useLoad('/users/me/followers', asList)
  const groups = useLoad('/custom-groups/', asList)
  const shared = useLoad('/share-links', (d) => asList(d?.share_links))

  const [sheet, setSheet] = useState(null) // 'invite' | 'find' | 'group'
  const [group, setGroup] = useState(null)
  const [managing, setManaging] = useState(null)
  // the people you follow: only the group sheet needs them, so they load when it first opens
  const [wantFollowing, setWantFollowing] = useState(false)
  const following = useLoad('/users/me/following', asList, { skip: !wantFollowing })

  const openGroup = (g) => {
    setGroup(g)
    setSheet('group')
    if (!wantFollowing) setWantFollowing(true)
    else if (following.status === 'error') following.reload()
  }

  return (
    <AccountPage title="Sharing and groups" lead="Bring your family in, and choose who sees your stories." data-page="sharing">
      <InviteBlock link={link} user={user} onEmail={() => setSheet('invite')} onFind={() => setSheet('find')} />
      <InvitationsSection invites={invites} />
      <RequestsSection
        requests={requests}
        onAccepted={() => {
          followers.reload()
        }}
      />
      <FollowersSection followers={followers} />
      <GroupsSection groups={groups} onOpen={openGroup} />
      <LinksSection shared={shared} onManage={(l) => setManaging({ id: l.event_id, title: l.event_title, is_published: true })} />

      <InviteSheet
        open={sheet === 'invite'}
        onClose={() => setSheet(null)}
        onSent={invites.reload}
        onFindPeople={() => setSheet('find')}
        userId={user.id}
      />
      <SearchSheet open={sheet === 'find'} onClose={() => setSheet(null)} />
      <GroupSheet
        open={sheet === 'group'}
        onClose={() => setSheet(null)}
        group={group}
        people={following.status === 'ready' ? following.data : null}
        peopleLoading={following.status === 'loading' || following.status === 'idle'}
        peopleError={following.status === 'error'}
        onRetryPeople={following.reload}
        onSaved={groups.reload}
        onDeleted={groups.reload}
      />
      <ShareSheet
        open={!!managing}
        onClose={() => {
          setManaging(null)
          shared.reload()
        }}
        event={managing}
      />
    </AccountPage>
  )
}
