// Sharing and groups in sample mode (owner: the Sharing and groups batch, round 2). The shapes
// are the server's:
//   POST   /invitations/link                  {token, invite_url, message}; one reusable link
//                                             (backend/app/api/invitations.py create_invite_link)
//   GET    /invitations[?status=]             {invitations: [InvitationResponse], total}
//   DELETE /invitations/{id}                  {message}; 404, 400 once they signed up
//   POST   /invitations/{id}/resend           {message}; 400 after two resends, 429 when the day's
//                                             25 invitation emails are used up (the server's detail)
//   PATCH  /users/me/followers/{id}/close-family?close_family=true|false
//                                             {message, is_close_family}; 404 if not a follower
//   GET    /custom-groups/                    [{id, name, member_count}] (CustomGroupSummary)
//   GET    /custom-groups/{id}                the group with members [{id, group_id, user_id,
//                                             added_at, username, full_name, avatar_url}]
//   POST   /custom-groups/ {name, description, member_ids}   400 "Group with this name already
//                                             exists"; people Maya does not follow are skipped
//   PATCH  /custom-groups/{id} {name, description}
//   DELETE /custom-groups/{id}
//   POST   /custom-groups/{id}/members/{user_id}   400 "Can only add followers to groups" when
//                                             Maya does not follow them, 400 "User is already a member"
//   DELETE /custom-groups/{id}/members/{user_id}   404 "Member not found in group"
//   GET    /share-links                       {share_links: [{event_id, event_title, share_token,
//                                             share_url, expires_at, view_count, is_expired, shared_on}]}
// (custom_groups.py, users.py, share_links.py). Times are naive UTC, as the server sends them.
//
// One list of invitations: the story share sheet's sample (share.js, asked first) makes new
// ones in state.account.share.invites, and this file seeds three more there (one sent, one with
// no resends left, one who joined), so "invited already" and the list agree. The story links
// are share.js's too (104 live, 111 ran out). GET /users/me/followers and /following are the
// recorded routes; a close-family change updates the recorded list, so a reload shows it.
// Follow requests are notifications/sample.js's. No email is ever sent: a resend only counts.
// Everything lives in state.account (and the recorded lists), so GET /__fx/reset puts it back.
const NOW_UTC = Date.UTC(2026, 10, 26, 18, 0, 0)
const DAY = 864e5
const MAX_RESENDS = 2
const PER_DAY = 25
const naive = (ms) => new Date(ms).toISOString().slice(0, 19)
const AV = (k) => `__ORIGIN__/__fx/avatar/${k}.webp`
const LINK_TOKEN = 'Hk3d9QxWm2LpR7vT8nYb4HcF6sZa1GeU5oNi0XqVwKt3MjBy7PdLr9AhSf2CuEg8'

const INVITES = () => [
  {
    id: 691, inviter_id: 1, invited_email: 'ellen.hartley@example.test', invited_name: 'Aunt Ellen', status: 'pending',
    created_at: '2026-11-24T15:10:00', signed_up_at: null, resulting_user: null, resend_count: 0, last_sent_at: '2026-11-24T15:10:00', resends_remaining: 2,
  },
  {
    id: 692, inviter_id: 1, invited_email: 'rosa.martinez.family.photos@example.test', invited_name: null, status: 'pending',
    created_at: '2026-11-12T19:30:00', signed_up_at: null, resulting_user: null, resend_count: 2, last_sent_at: '2026-11-19T19:30:00', resends_remaining: 0,
  },
  {
    id: 693, inviter_id: 1, invited_email: 'ruth@example.test', invited_name: 'Mom', status: 'signed_up',
    created_at: '2025-11-03T14:00:00', signed_up_at: '2025-11-04T09:20:00', resulting_user: { id: 5, username: 'ruth', display_name: 'Ruth Hartley', avatar_url: AV('ruth') },
    resend_count: 0, last_sent_at: '2025-11-03T14:00:00', resends_remaining: 2,
  },
]

function seed(db) {
  const recorded = db.routes['GET /custom-groups/31']
  const member = (id, gid, k, uid) => {
    const u = db.users[k]
    return { id, group_id: gid, user_id: uid ?? u.id, added_at: '2026-10-02T10:00:00', username: u.username, full_name: u.full_name, avatar_url: u.avatar_url }
  }
  return {
    groups: [
      recorded
        ? JSON.parse(JSON.stringify(recorded))
        : { id: 31, owner_id: 1, name: 'Run club', description: null, created_at: '2026-01-04T10:00:00', updated_at: '2026-04-01T10:00:00', members: [] },
      {
        id: 32, owner_id: 1, name: 'Thanksgiving crew', description: "Who's cooking what this year.", created_at: '2026-10-02T10:00:00', updated_at: '2026-10-02T10:00:00',
        members: [member(41, 32, 'ruth'), member(42, 32, 'joe'), member(43, 32, 'kate'), member(44, 32, 'marcus')],
      },
    ],
    nextGroup: 60,
    nextMember: 500,
    linkToken: null,
    sentToday: 0,
  }
}

const full = (g) => ({
  id: g.id, owner_id: g.owner_id, name: g.name, description: g.description ?? null, created_at: g.created_at, updated_at: g.updated_at,
  member_count: g.members.length, members: g.members,
})

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, query: q = {}, body } = req
  if (!/^\/(invitations|custom-groups|share-links|users\/me\/followers\/)/.test(p)) return undefined
  if (p === '/invitations/check-email' || (m === 'POST' && p === '/invitations')) return undefined // share.js
  const db = state.db
  const acc = (state.account ||= {})
  const sh = (acc.share ||= { links: {}, emails: [], invites: [], nextInvite: 700 })
  if (!acc.sharing) {
    acc.sharing = seed(db)
    sh.invites.push(...INVITES())
  }
  const st = acc.sharing
  const me = db.users[state.viewer] || {}
  let r
  const is = (re) => (r = p.match(re))

  // ---------------------------------------------------------------- invitations
  if (m === 'POST' && p === '/invitations/link') {
    const fresh = !st.linkToken
    st.linkToken ||= LINK_TOKEN
    return ok({ token: st.linkToken, invite_url: `https://www.ourfamilysocials.com/join/${st.linkToken}`, message: fresh ? 'Created new invite link' : 'Retrieved existing invite link' })
  }
  if (m === 'GET' && p === '/invitations') {
    const list = sh.invites
      .filter((i) => !q.status || i.status === q.status)
      .map((i) => ({ ...i, resends_remaining: Math.max(0, MAX_RESENDS - (i.resend_count || 0)) }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    return ok({ invitations: clone(list), total: list.length })
  }
  if (is(/^\/invitations\/(\d+)$/) && m === 'DELETE') {
    const inv = sh.invites.find((i) => i.id === Number(r[1]))
    if (!inv) return err(404, 'Invitation not found')
    if (inv.status === 'signed_up') return err(400, 'Cannot cancel - this person has already signed up')
    sh.invites = sh.invites.filter((i) => i !== inv)
    return ok({ message: 'Invitation cancelled' })
  }
  if (is(/^\/invitations\/(\d+)\/resend$/) && m === 'POST') {
    const inv = sh.invites.find((i) => i.id === Number(r[1]))
    if (!inv) return err(404, 'Invitation not found')
    if (inv.status === 'signed_up') return err(400, 'Cannot resend - this person has already signed up')
    if ((inv.resend_count || 0) >= MAX_RESENDS) return err(400, `Maximum resends reached. You can only send ${MAX_RESENDS + 1} emails per invitation.`)
    // the server's daily allowance: what was sent in the last day, counted as it counts it
    const since = NOW_UTC - DAY
    const recent = sh.invites.filter((i) => i.invited_email && (Date.parse(i.created_at + 'Z') >= since || Date.parse((i.last_sent_at || i.created_at) + 'Z') >= since)).length
    if (Math.max(recent, st.sentToday) >= PER_DAY) return err(429, `You can send up to ${PER_DAY} invitation emails a day. Please try again tomorrow.`)
    st.sentToday = Math.max(recent, st.sentToday) + 1
    inv.resend_count = (inv.resend_count || 0) + 1
    inv.last_sent_at = naive(NOW_UTC)
    inv.resends_remaining = Math.max(0, MAX_RESENDS - inv.resend_count)
    const left = MAX_RESENDS - inv.resend_count
    return ok({ message: left > 0 ? `Invitation resent! (${left} resend${left > 1 ? 's' : ''} remaining)` : 'Invitation resent! (no more resends available)' })
  }

  // ---------------------------------------------------------------- close family
  if (m === 'PATCH' && is(/^\/users\/me\/followers\/(\d+)\/close-family$/)) {
    const v = String(q.close_family)
    if (v !== 'true' && v !== 'false') return { status: 422, json: { detail: [{ loc: ['query', 'close_family'], msg: 'value could not be parsed to a boolean', type: 'type_error.bool' }] } }
    const row = (db.routes['GET /users/me/followers'] || []).find((f) => f.id === Number(r[1]) && f.status === 'accepted')
    if (!row) return err(404, 'Follower relationship not found')
    row.is_close_family = v === 'true'
    return ok({ message: 'Close family status updated', is_close_family: row.is_close_family })
  }

  // ---------------------------------------------------------------- custom groups
  const following = () => (db.routes['GET /users/me/following'] || []).map((f) => f.user_id ?? f.id)
  const userById = (id) => Object.values(db.users).find((u) => u?.id === id)
  if (is(/^\/custom-groups\/?$/)) {
    if (m === 'GET') return ok(st.groups.map((g) => ({ id: g.id, name: g.name, member_count: g.members.length })))
    if (m === 'POST') {
      const name = body?.name
      if (typeof name !== 'string') return { status: 422, json: { detail: [{ loc: ['body', 'name'], msg: 'field required', type: 'value_error.missing' }] } }
      if (st.groups.some((g) => g.name === name)) return err(400, 'Group with this name already exists')
      const g = { id: st.nextGroup++, owner_id: me.id, name, description: body.description ?? null, created_at: naive(NOW_UTC), updated_at: naive(NOW_UTC), members: [] }
      const mine = following()
      for (const uid of body.member_ids || []) {
        const u = userById(uid)
        if (!u || !mine.includes(uid)) continue
        g.members.push({ id: st.nextMember++, group_id: g.id, user_id: uid, added_at: naive(NOW_UTC), username: u.username, full_name: u.full_name, avatar_url: u.avatar_url })
      }
      st.groups.push(g)
      return ok(clone(full(g)))
    }
    return undefined
  }
  if (is(/^\/custom-groups\/(\d+)(?:\/members\/(\d+))?$/)) {
    const g = st.groups.find((x) => x.id === Number(r[1]))
    if (!g) return err(404, 'Group not found')
    if (r[2]) {
      const uid = Number(r[2])
      if (m === 'POST') {
        const u = userById(uid)
        if (!u) return err(404, 'User not found')
        if (!following().includes(uid)) return err(400, 'Can only add followers to groups')
        if (g.members.some((x) => x.user_id === uid)) return err(400, 'User is already a member')
        g.members.push({ id: st.nextMember++, group_id: g.id, user_id: uid, added_at: naive(NOW_UTC), username: u.username, full_name: u.full_name, avatar_url: u.avatar_url })
        return ok({ message: 'Member added successfully' })
      }
      if (m === 'DELETE') {
        if (!g.members.some((x) => x.user_id === uid)) return err(404, 'Member not found in group')
        g.members = g.members.filter((x) => x.user_id !== uid)
        return ok({ message: 'Member removed successfully' })
      }
      return undefined
    }
    if (m === 'GET') return ok(clone(full(g)))
    if (m === 'PATCH') {
      if (body?.name != null) {
        if (st.groups.some((x) => x.name === body.name && x.id !== g.id)) return err(400, 'Group with this name already exists')
        g.name = body.name
      }
      if (body?.description != null) g.description = body.description
      g.updated_at = naive(NOW_UTC)
      return ok({ ...clone(full(g)), members: [] })
    }
    if (m === 'DELETE') {
      st.groups = st.groups.filter((x) => x !== g)
      return ok({ message: 'Group deleted successfully' })
    }
    return undefined
  }

  // ---------------------------------------------------------------- story links
  if (m === 'GET' && p === '/share-links') {
    const out = []
    for (const [id, l] of Object.entries(sh.links || {})) {
      const d = db.details[id]
      if (!d || d.is_deleted || !l.enabled) continue
      out.push({
        event_id: Number(id), event_title: d.title, share_token: l.share_token, share_url: `/share/${l.share_token}`,
        expires_at: l.expires_at, view_count: l.view_count || 0, is_expired: !!l.expires_at && Date.parse(l.expires_at + 'Z') < NOW_UTC, shared_on: l.shared_on || null,
      })
    }
    return ok({ share_links: out })
  }
  return undefined
}
