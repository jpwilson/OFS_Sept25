// The story share sheet in sample mode (owner: the Share sheet batch, round 1). The shapes are
// the server's:
//   GET|POST|PATCH|DELETE /events/{id}/share         backend/app/api/share_links.py
//     GET   -> {share_token, share_url, expires_at, view_count}; 404 "No active share link for
//              this event" when there is none, 404 "Share link has expired" when it ran out
//     POST  body {expires_in_days 1..5} -> the same plus shared_on; 400 outside 1..5
//     PATCH body {expires_in_days} -> expiry set to now + days (not added); 404 with no link
//     DELETE -> {message: 'Share link disabled'}
//   POST /email/share-event body {event_id, recipient_email, personal_message}
//                                                     backend/app/api/email_api.py
//     -> {success, message, share_url}
//   GET  /invitations/check-email?email= -> {exists_as_user, existing_user_username,
//        already_invited_by_me, my_invitation_id, invited_by_others}
//   POST /invitations body {email, name, personal_message} -> InvitationResponse; 400 with
//        detail {code: 'USER_EXISTS' | 'ALREADY_INVITED', message} (backend/app/api/invitations.py)
// Expiry times are naive UTC, as the server's datetime.utcnow() serialises them. The sample's
// "now" is the fake clock's: 26 November 2026, noon in Chicago.
//
// Seeded, so each state can be opened without making it first:
//   story 104 (Ivy turns nine) has a live link, /share/ivy-share
//   story 111 (Spring break in Maui) has a link that ran out. Unlike the server, the sample
//   keeps answering "expired" until a new link is made, so every viewport of a scene sees it.
// Everything changed lives in state.account.share, so GET /__fx/reset puts it back. Email and
// invitations are recorded there, never sent.
const NOW_UTC = Date.UTC(2026, 10, 26, 18, 0, 0)
const naive = (ms) => new Date(ms).toISOString().slice(0, 19)

const seed = () => ({
  links: {
    104: { share_token: 'ivy-share', expires_at: '2026-11-28T16:00:00', view_count: 4, shared_on: '2026-11-25T16:00:00', enabled: true },
    111: { share_token: 'maui-share', expires_at: '2026-11-20T15:00:00', view_count: 9, shared_on: '2026-11-17T15:00:00', enabled: true },
  },
  emails: [],
  invites: [],
  nextInvite: 700,
})

const view = (l) => ({ share_token: l.share_token, share_url: `/share/${l.share_token}`, expires_at: l.expires_at, view_count: l.view_count })

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, query: q = {}, body } = req
  const acc = (state.account ||= {})
  if (!acc.share) {
    acc.share = seed()
    // the share page (core) finds a story by its token in db.share
    for (const [id, l] of Object.entries(acc.share.links)) state.db.share[l.share_token] = Number(id)
  }
  const sh = acc.share
  const db = state.db
  let r
  const is = (re) => (r = p.match(re))

  if (is(/^\/events\/(\d+)\/share$/)) {
    const id = r[1]
    const d = db.details[id]
    const me = db.users[state.viewer]
    if (!d || d.is_deleted) return err(404, 'Event not found')
    if (d.author_username !== me?.username) {
      return m === 'POST' ? err(403, 'Only the event author can create share links') : err(404, 'Event not found')
    }
    const l = sh.links[id]
    const days = Number(body?.expires_in_days)
    if (m === 'GET') {
      if (!l || !l.enabled) return err(404, 'No active share link for this event')
      if (Date.parse(l.expires_at + 'Z') < NOW_UTC) return err(404, 'Share link has expired')
      return ok(view(l))
    }
    if (m === 'POST') {
      if (!(days >= 1 && days <= 5)) return err(400, 'Expiration must be between 1 and 5 days')
      if (!d.is_published) return err(400, 'Cannot share unpublished events')
      if (l) delete db.share[l.share_token]
      const token = `${d.slug || id}-${(state.nextCommentId++).toString(36)}`
      const fresh = { share_token: token, expires_at: naive(NOW_UTC + days * 864e5), view_count: 0, shared_on: naive(NOW_UTC), enabled: true }
      sh.links[id] = fresh
      db.share[token] = Number(id)
      return ok({ ...view(fresh), shared_on: fresh.shared_on })
    }
    if (m === 'PATCH') {
      if (!(days >= 1 && days <= 5)) return err(400, 'Expiration must be between 1 and 5 days')
      if (!l || !l.enabled) return err(404, 'Event not found or sharing not enabled')
      l.expires_at = naive(NOW_UTC + days * 864e5)
      return ok(view(l))
    }
    if (m === 'DELETE') {
      if (l) {
        delete db.share[l.share_token]
        delete sh.links[id]
      }
      return ok({ message: 'Share link disabled' })
    }
    return undefined
  }

  if (m === 'POST' && p === '/email/share-event') {
    const d = db.details[body?.event_id]
    if (!d) return err(404, 'Event not found')
    if (d.author_username !== db.users[state.viewer]?.username) return err(403, 'You can only share your own events')
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body?.recipient_email || '')) return { status: 422, json: { detail: [{ loc: ['body', 'recipient_email'], msg: 'value is not a valid email address', type: 'value_error' }] } }
    sh.emails.push(clone(body))
    return ok({ success: true, message: `Event shared with ${body.recipient_email}`, share_url: 'https://www.ourfamilysocials.com/shared/sample-email-token' })
  }

  const myInvite = (email) => sh.invites.find((i) => i.invited_email === String(email || '').toLowerCase() && i.status === 'pending')
  if (m === 'GET' && p === '/invitations/check-email') {
    const mine = myInvite(q.email)
    return ok({ exists_as_user: false, existing_user_username: null, already_invited_by_me: !!mine, my_invitation_id: mine?.id ?? null, invited_by_others: [] })
  }
  if (m === 'POST' && p === '/invitations') {
    const email = String(body?.email || '').toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { status: 422, json: { detail: [{ loc: ['body', 'email'], msg: 'value is not a valid email address', type: 'value_error' }] } }
    if ((body?.personal_message || '').length > 500) return err(400, 'Personal message is too long (max 500 characters)')
    if (/https?:\/\/|www\./i.test(`${body?.personal_message || ''} ${body?.name || ''}`)) return err(400, 'Links are not allowed in invitations. The email already includes the link to join.')
    if (Object.values(db.users).some((u) => (u.email || '').toLowerCase() === email)) return { status: 400, json: { detail: { code: 'USER_EXISTS', message: 'This email already has an account' } } }
    const mine = myInvite(email)
    if (mine) return { status: 400, json: { detail: { code: 'ALREADY_INVITED', message: "You've already invited this person", invitation_id: mine.id } } }
    const inv = {
      id: sh.nextInvite++, inviter_id: db.users[state.viewer]?.id, invited_email: email, invited_name: body?.name || null, status: 'pending',
      created_at: naive(NOW_UTC), signed_up_at: null, resulting_user: null, resend_count: 0, last_sent_at: naive(NOW_UTC), resends_remaining: 2,
    }
    sh.invites.push(inv)
    return ok(clone(inv))
  }
  return undefined
}
