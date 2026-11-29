// Share on your own story (owner: the Share sheet batch, round 1; plan B "B8", plan A "5").
// Replaces the classic ShareEventModal in the new look only; the classic look and the Groups
// page still use that modal, unchanged. The same calls it makes:
//   GET    /events/{id}/share         the live link; a 404 is the normal "no link yet"
//                                     ("Share link has expired" when the last one ran out)
//   POST   /events/{id}/share         {expires_in_days 1..5}: make a link
//   PATCH  /events/{id}/share         {expires_in_days}: it now works that many days from now
//   DELETE /events/{id}/share         turn it off
//   POST   /email/share-event         {event_id, recipient_email, personal_message}
//   GET    /invitations/check-email   and POST /invitations: invite someone to join
// (backend/app/api/share_links.py, email_api.py, invitations.py). Times from the server are
// naive UTC. Sample answers: account/sample/share.js. Scenes: scripts/daylight/scenes/share.mjs.
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../lib/http.js'
import { plural } from '../lib/format.js'
import { LoadError } from '../account/LoadError.jsx'
import { Button } from '../ui/Button.jsx'
import { Field } from '../ui/Field.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Segmented } from '../ui/Segmented.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Skeleton } from '../ui/Skeleton.jsx'
import s from './ShareSheet.module.css'

const TABS = [
  { value: 'link', label: 'Link' },
  { value: 'email', label: 'Email' },
  { value: 'invite', label: 'Invite' },
]
const DAYS = [1, 2, 3, 4, 5].map((d) => ({ value: d, label: String(d) }))
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const CAN_SEE = 'Anyone with the link can see this story, its photos and its map, without signing in. Nothing else of yours.'

/** Server times are naive UTC (datetime.utcnow()); read them as UTC. */
function serverDate(v) {
  if (!v) return null
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(v) ? v : `${v}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}
const untilWords = (d) =>
  d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })

function failWords(e, fallback) {
  if (e?.status === 0) return 'Could not reach Our Family Socials. Check your connection and try again.'
  return fallback
}

function canNativeShare() {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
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

/**
 * <ShareSheet open onClose event />  event: the story (id, title, is_published).
 * Shown only to the story's author (StoryPage mounts it for them).
 */
export default function ShareSheet({ open, onClose, event }) {
  const [tab, setTab] = useState('link')
  const link = useShareLink(open ? event?.id : null)
  // an emailed story gets a link if it had none: show it on the Link tab afterwards
  const email = useEmailForm(event?.id, open, link.load)
  const invite = useInviteForm(open)

  useEffect(() => {
    if (open) setTab('link')
  }, [open])

  let footer = null
  if (tab === 'link') {
    footer =
      link.state.status === 'live' && canNativeShare() ? (
        <Button full icon="share" onClick={() => link.shareNative(event?.title || 'A story')} data-ui="share-native">
          Share link
        </Button>
      ) : (
        link.footer
      )
  }
  else if (tab === 'email') footer = email.footer
  else footer = invite.footer

  return (
    <Sheet open={open} onClose={onClose} title="Share this story" footer={footer} className={s.sheet}>
      <div className={s.wrap} data-ui="share-sheet">
        <Segmented label="How to share" value={tab} onChange={setTab} options={TABS} full />
        {tab === 'link' ? <LinkPanel link={link} event={event} /> : null}
        {tab === 'email' ? <EmailPanel form={email} link={link} event={event} /> : null}
        {tab === 'invite' ? <InvitePanel form={invite} /> : null}
      </div>
    </Sheet>
  )
}

// ------------------------------------------------------------------ the link

function useShareLink(eventId) {
  const [state, setState] = useState({ status: 'idle' }) // idle loading none expired live error
  const [days, setDays] = useState(3)
  const [longer, setLonger] = useState(3)
  const [busy, setBusy] = useState(null) // 'make' | 'extend' | 'off'
  const [problem, setProblem] = useState(null)
  const [note, setNote] = useState(null)
  const [copied, setCopied] = useState(false)
  const copiedTimer = useRef(null)

  const load = useCallback(async () => {
    if (!eventId) return
    setState((st) => ({ ...st, status: 'loading' }))
    setProblem(null)
    setNote(null)
    try {
      const data = await apiFetch(`/events/${eventId}/share`)
      const until = serverDate(data?.expires_at)
      if (until && until < new Date()) setState({ status: 'expired' })
      else setState({ status: 'live', data })
    } catch (e) {
      if (e?.status === 404) setState({ status: /expired/i.test(e.message) ? 'expired' : 'none' })
      else setState({ status: 'error' })
    }
  }, [eventId])

  useEffect(() => {
    load()
  }, [load])
  useEffect(() => () => clearTimeout(copiedTimer.current), [])

  const url = state.data ? `${window.location.origin}${state.data.share_url}` : null

  const make = async () => {
    setBusy('make')
    setProblem(null)
    setNote(null)
    try {
      const data = await apiFetch(`/events/${eventId}/share`, { method: 'POST', body: { expires_in_days: days } })
      setState({ status: 'live', data })
      setLonger(days)
    } catch (e) {
      setProblem(failWords(e, e?.status === 400 && e.message ? e.message : 'The link was not made. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const extend = async () => {
    setBusy('extend')
    setProblem(null)
    setNote(null)
    try {
      const data = await apiFetch(`/events/${eventId}/share`, { method: 'PATCH', body: { expires_in_days: longer } })
      setState((st) => ({ status: 'live', data: { ...st.data, ...data } }))
      setNote(`It now works for ${plural(longer, 'day')} from now.`)
    } catch (e) {
      if (e?.status === 404) setState({ status: 'none' })
      setProblem(failWords(e, e?.status === 404 ? 'That link was turned off. Make a new one.' : 'The link was not changed. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const turnOff = async () => {
    setBusy('off')
    setProblem(null)
    setNote(null)
    try {
      await apiFetch(`/events/${eventId}/share`, { method: 'DELETE' })
      setState({ status: 'none' })
      setNote('Link turned off. It no longer opens this story.')
    } catch (e) {
      setProblem(failWords(e, 'The link is still on. Try again.'))
    } finally {
      setBusy(null)
    }
  }

  const copy = async () => {
    if (!url) return
    const done = await copyText(url)
    if (done) {
      setCopied(true)
      clearTimeout(copiedTimer.current)
      copiedTimer.current = setTimeout(() => setCopied(false), 2000)
    } else {
      setProblem('Copying did not work here. Press and hold the link to copy it.')
    }
  }

  const shareNative = async (title) => {
    if (!url) return
    try {
      await navigator.share({ title, url })
    } catch (e) {
      if (e?.name !== 'AbortError') copy()
    }
  }

  let footer = null
  if (state.status === 'none' || state.status === 'expired' || state.status === 'loading' || state.status === 'idle') {
    footer = (
      <Button full onClick={make} busy={busy === 'make'} disabled={state.status === 'loading' || state.status === 'idle'} data-ui="share-make">
        Make a link
      </Button>
    )
  }
  return { state, url, days, setDays, longer, setLonger, busy, problem, note, copied, load, make, extend, turnOff, copy, shareNative, footer }
}

function LinkPanel({ link, event }) {
  const { state } = link
  const unpublished = event && event.is_published === false

  if (state.status === 'error') {
    return (
      <div className={s.panel}>
        <LoadError as="h3" title="Your link did not load." onRetry={link.load} retrying={false} />
      </div>
    )
  }
  if (state.status === 'loading' || state.status === 'idle') {
    return (
      <div className={s.panel} aria-busy="true" data-ui="share-loading">
        <Skeleton h={52} r={14} />
        <Skeleton h={16} w="70%" />
        <Skeleton h={44} r={22} />
      </div>
    )
  }

  if (state.status === 'live') {
    const until = serverDate(state.data.expires_at)
    const views = state.data.view_count || 0
    return (
      <div className={s.panel} data-ui="share-live">
        <div className={s.linkRow}>
          <Icon name="link" size={20} className={s.linkIcon} />
          <span className={s.url} title={link.url} data-ui="share-url">
            {link.url.replace(/^https?:\/\//, '')}
          </span>
          <Button size="sm" variant={link.copied ? 'ghost' : 'solid'} icon={link.copied ? 'check' : undefined} onClick={link.copy} className={s.copy} data-ui="share-copy">
            {link.copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className={s.meta}>
          {until ? <>Works until {untilWords(until)}</> : 'Works for now'}
          {' · '}
          {views ? plural(views, 'view') : 'No views yet'}
        </p>
        <p className={s.cansee}>{CAN_SEE}</p>

        <div className={s.group}>
          <p className={s.groupTitle} id="share-longer">Keep it working longer</p>
          <div className={s.longer}>
            <Segmented label="Days from now" value={link.longer} onChange={link.setLonger} options={DAYS} full className={s.days} />
            <Button variant="ghost" onClick={link.extend} busy={link.busy === 'extend'} data-ui="share-extend">
              Extend
            </Button>
          </div>
          <p className={s.hint}>Days, counted from now. Up to 5.</p>
        </div>

        <Status link={link} />

        <Button variant="quiet" onClick={link.turnOff} busy={link.busy === 'off'} className={s.off} data-ui="share-off">
          Turn off link
        </Button>
      </div>
    )
  }

  // none or expired
  return (
    <div className={s.panel} data-ui="share-none">
      {state.status === 'expired' ? (
        <p className={s.notice} data-ui="share-expired-note">
          <Icon name="clock" size={18} />
          <span>Your last link has run out. Make a new one to share again.</span>
        </p>
      ) : null}
      <p className={s.lead}>Make a link you can send to anyone, even people without an account.</p>
      <div className={s.group}>
        <p className={s.groupTitle}>How long it works</p>
        <Segmented label="Days the link works" value={link.days} onChange={link.setDays} options={DAYS} full className={s.days} />
        <p className={s.hint}>Days. You can extend it or turn it off later.</p>
      </div>
      <p className={s.cansee}>{CAN_SEE}</p>
      {unpublished ? <p className={s.hint}>This story is a draft. Publish it before you share a link.</p> : null}
      <Status link={link} />
    </div>
  )
}

function Status({ link }) {
  return (
    <div aria-live="polite" className={s.statusSlot}>
      {link.problem ? (
        <p className={s.problem} role="alert">
          {link.problem}
        </p>
      ) : link.note ? (
        <p className={s.ok}>
          <Icon name="check" size={18} />
          <span>{link.note}</span>
        </p>
      ) : null}
    </div>
  )
}

// ------------------------------------------------------------------ email

function useEmailForm(eventId, open, onSent) {
  const [to, setTo] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sentTo, setSentTo] = useState(null)

  const reset = () => {
    setTo('')
    setMessage('')
    setError(null)
    setProblem(null)
    setSentTo(null)
  }
  useEffect(() => {
    if (open) reset()
  }, [open])

  const send = async (e) => {
    e?.preventDefault()
    const addr = to.trim()
    setProblem(null)
    if (!EMAIL_RE.test(addr)) {
      setError(addr ? 'That does not look like an email address.' : 'Add their email address.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      await apiFetch('/email/share-event', { method: 'POST', body: { event_id: eventId, recipient_email: addr, personal_message: message.trim() || null } })
      setSentTo(addr)
      onSent?.()
    } catch (err) {
      // the server says in plain words why it refused: a note that is too long or holds a
      // link (422), the day's emails used up (429), or the email service down (503)
      const said = typeof err?.data?.detail === 'string' ? err.data.detail : null
      if (err?.status === 422 && !said) setError('That does not look like an email address.')
      else setProblem(said && [422, 429, 503].includes(err?.status) ? said : failWords(err, 'That email did not send. Try again in a moment.'))
    } finally {
      setBusy(false)
    }
  }

  const footer = sentTo ? (
    <Button variant="ghost" full onClick={reset} data-ui="share-email-again">
      Send to someone else
    </Button>
  ) : (
    <Button full type="submit" form="ofsa-share-email" busy={busy} data-ui="share-email-send">
      Send email
    </Button>
  )
  return { to, setTo, message, setMessage, error, setError, problem, busy, sentTo, send, footer }
}

function EmailPanel({ form, link, event }) {
  if (form.sentTo) {
    return (
      <div className={s.panel} data-ui="share-email-sent">
        <p className={s.done}>
          <span className={s.doneMark}>
            <Icon name="check" size={22} />
          </span>
          <span>
            Sent to <strong>{form.sentTo}</strong>.
          </span>
        </p>
        <p className={s.hint}>They get an email with the link to this story.</p>
      </div>
    )
  }
  // if the send fails and a link is live, they can still send it from their own email
  const mailto =
    form.problem && link.url
      ? `mailto:${encodeURIComponent(form.to.trim())}?subject=${encodeURIComponent(event?.title || 'A story')}&body=${encodeURIComponent(`${form.message.trim() ? `${form.message.trim()}\n\n` : ''}${link.url}`)}`
      : null
  return (
    <form id="ofsa-share-email" className={s.panel} onSubmit={form.send} noValidate data-ui="share-email">
      <p className={s.lead}>We email them the link to this story. If the story has no link yet, they get one that works for 5 days.</p>
      <Field label="Their email" error={form.error}>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="name@example.com"
          value={form.to}
          onChange={(e) => {
            form.setTo(e.target.value)
            if (form.error) form.setError(null)
          }}
        />
      </Field>
      <Field label="A note from you" optional hint={form.message.length > 400 ? `${form.message.length} of 500` : null}>
        <textarea rows={3} maxLength={500} value={form.message} onChange={(e) => form.setMessage(e.target.value)} className={s.note} />
      </Field>
      {form.problem ? (
        <div className={s.problemBox} role="alert">
          <p className={s.problem}>{form.problem}</p>
          {mailto ? (
            <Button variant="ghost" href={mailto} size="sm">
              Send it from your own email
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  )
}

// ------------------------------------------------------------------ invite

function useInviteForm(open) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null)
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(null)
  const checked = useRef('')

  const reset = () => {
    setEmail('')
    setName('')
    setMessage('')
    setError(null)
    setProblem(null)
    setSent(null)
    checked.current = ''
  }
  useEffect(() => {
    if (open) reset()
  }, [open])

  // as in the classic form: once they leave the field, say if they were invited already
  const check = async () => {
    const addr = email.trim()
    if (!EMAIL_RE.test(addr) || checked.current === addr) return
    checked.current = addr
    try {
      const st = await apiFetch('/invitations/check-email', { query: { email: addr } })
      if (st?.already_invited_by_me && email.trim() === addr) setError('You have already invited this person.')
    } catch {
      // the send says so if it matters
    }
  }

  const send = async (e) => {
    e?.preventDefault()
    const addr = email.trim()
    setProblem(null)
    if (!EMAIL_RE.test(addr)) {
      setError(addr ? 'That does not look like an email address.' : 'Add their email address.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      await apiFetch('/invitations', { method: 'POST', body: { email: addr, name: name.trim() || null, personal_message: message.trim() || null } })
      setSent(name.trim() || addr)
    } catch (err) {
      const code = err?.data?.detail?.code
      if (code === 'USER_EXISTS') setError('This person already has an account. Search for them and follow them instead.')
      else if (code === 'ALREADY_INVITED') setError('You have already invited this person.')
      else if (err?.status === 422) setError('That does not look like an email address.')
      else setProblem(failWords(err, err?.status === 400 || err?.status === 429 ? err.message : 'The invitation did not send. Try again in a moment.'))
    } finally {
      setBusy(false)
    }
  }

  const footer = sent ? (
    <Button variant="ghost" full onClick={reset} data-ui="share-invite-again">
      Invite someone else
    </Button>
  ) : (
    <Button full type="submit" form="ofsa-share-invite" busy={busy} data-ui="share-invite-send">
      Send invitation
    </Button>
  )
  return { email, setEmail, name, setName, message, setMessage, error, setError, problem, busy, sent, check, send, footer, checked }
}

function InvitePanel({ form }) {
  if (form.sent) {
    return (
      <div className={s.panel} data-ui="share-invite-sent">
        <p className={s.done}>
          <span className={s.doneMark}>
            <Icon name="check" size={22} />
          </span>
          <span>
            Invitation sent to <strong>{form.sent}</strong>.
          </span>
        </p>
        <p className={s.hint}>When they join, they follow you and see the stories you share with them.</p>
      </div>
    )
  }
  return (
    <form id="ofsa-share-invite" className={s.panel} onSubmit={form.send} noValidate data-ui="share-invite">
      <p className={s.lead}>Invite someone who is not on Our Family Socials yet. They get an email to join, and follow you once they do.</p>
      <Field label="Their email" error={form.error}>
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="name@example.com"
          value={form.email}
          onChange={(e) => {
            form.setEmail(e.target.value)
            form.checked.current = ''
            if (form.error) form.setError(null)
          }}
          onBlur={form.check}
        />
      </Field>
      <Field label="Their name" optional>
        <input type="text" autoComplete="off" maxLength={100} value={form.name} onChange={(e) => form.setName(e.target.value)} />
      </Field>
      <Field label="A note from you" optional hint={form.message.length > 400 ? `${form.message.length} of 500` : null}>
        <textarea rows={3} maxLength={500} value={form.message} onChange={(e) => form.setMessage(e.target.value)} className={s.note} />
      </Field>
      {form.problem ? (
        <p className={s.problem} role="alert">
          {form.problem}
        </p>
      ) : null}
    </form>
  )
}
