// Invite by email (owner: the Sharing and groups batch, round 2; plan B "B6"). Replaces the
// classic InviteFamilyModal's "Send Email" tab in the new look; its "Copy Invite" tab is the
// invite link on the Sharing page itself. The same calls the classic modal makes:
//   GET  /invitations/check-email?email=   once they leave the field: invited already?
//   POST /invitations {email, name, personal_message}  (backend/app/api/invitations.py)
//        400 {code: USER_EXISTS | ALREADY_INVITED}, 400 "...too long" / "Links are not
//        allowed...", 422 a bad address, 429 the day's 25 invitation emails are used up
//        (its detail is shown as the server says it)
// The main button is pinned in the sheet's footer, so it is in view on any phone.
import { useEffect, useRef, useState } from 'react'
import posthog from 'posthog-js'
import { apiFetch } from '../lib/http.js'
import { Button } from '../ui/Button.jsx'
import { Field } from '../ui/Field.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import s from './InviteSheet.module.css'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const FORM_ID = 'ofsa-invite-email'

/** What a failed send says: the server's own words where it gives them. */
function problemOf(err) {
  if (err?.status === 0) return 'Could not reach Our Family Socials. Check your connection and try again.'
  const said = typeof err?.data?.detail === 'string' ? err.data.detail : null
  if (said && [400, 403, 429, 503].includes(err?.status)) return said
  return 'The invitation did not send. Try again in a moment.'
}

/**
 * <InviteSheet open onClose onSent={(invitation) => …} onFindPeople={() => …} userId />
 * onSent: after the server accepted an invitation (reload the list).
 * onFindPeople: "Find them" when the address already has an account.
 */
export default function InviteSheet({ open, onClose, onSent, onFindPeople, userId }) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null) // on the email field
  const [exists, setExists] = useState(false) // the address already has an account
  const [problem, setProblem] = useState(null) // under the form
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(null)
  const checked = useRef('')

  const reset = () => {
    setEmail('')
    setName('')
    setMessage('')
    setError(null)
    setExists(false)
    setProblem(null)
    setSent(null)
    checked.current = ''
  }
  useEffect(() => {
    if (open) reset()
  }, [open])

  // as the classic form did: once they leave the field, say if they were invited already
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
    setExists(false)
    if (!EMAIL_RE.test(addr)) {
      setError(addr ? 'That does not look like an email address.' : 'Add their email address.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const inv = await apiFetch('/invitations', { method: 'POST', body: { email: addr, name: name.trim() || null, personal_message: message.trim() || null } })
      setSent(name.trim() || addr)
      if (posthog.__loaded) posthog.capture('invite_member', { user_id: userId, method: 'email' })
      onSent?.(inv)
    } catch (err) {
      const code = err?.data?.detail?.code
      if (code === 'USER_EXISTS') {
        setError('This person already has an account.')
        setExists(true)
      } else if (code === 'ALREADY_INVITED') setError('You have already invited this person.')
      else if (err?.status === 422) setError('That does not look like an email address.')
      else setProblem(problemOf(err))
    } finally {
      setBusy(false)
    }
  }

  const footer = sent ? (
    <>
      <Button variant="ghost" onClick={reset} data-ui="invite-again">
        Invite another
      </Button>
      <Button onClick={onClose} data-ui="invite-done">
        Done
      </Button>
    </>
  ) : (
    <Button full type="submit" form={FORM_ID} busy={busy} data-ui="invite-send">
      Send invitation
    </Button>
  )

  return (
    <Sheet open={open} onClose={onClose} title="Invite by email" footer={footer} className={s.sheet}>
      {sent ? (
        <div className={s.panel} data-ui="invite-sent">
          <p className={s.done}>
            <span className={s.doneMark}>
              <Icon name="check" size={22} />
            </span>
            <span>
              Invitation sent to <strong>{sent}</strong>.
            </span>
          </p>
          <p className={s.hint}>When they join, you follow each other. You can send it again from this page if it gets lost.</p>
        </div>
      ) : (
        <form id={FORM_ID} className={s.panel} onSubmit={send} noValidate data-ui="invite-sheet">
          <p className={s.lead}>We send them an email with a link to join. Once they do, you follow each other.</p>
          <Field label="Their email" error={error}>
            <input
              type="email"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="name@example.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value)
                checked.current = ''
                if (error) setError(null)
                if (exists) setExists(false)
              }}
              onBlur={check}
            />
          </Field>
          {exists && onFindPeople ? (
            <Button variant="ghost" size="sm" icon="search" onClick={onFindPeople} className={s.find} data-ui="invite-find">
              Find them and follow
            </Button>
          ) : null}
          <Field label="Their name" optional hint="We greet them by it, like Mom or Uncle Joe.">
            <input type="text" autoComplete="off" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="A note from you" optional hint={message.length > 400 ? `${message.length} of 500` : null}>
            <textarea rows={3} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} className={s.note} />
          </Field>
          {problem ? (
            <p className={s.problem} role="alert" data-ui="invite-problem">
              {problem}
            </p>
          ) : null}
        </form>
      )}
    </Sheet>
  )
}
