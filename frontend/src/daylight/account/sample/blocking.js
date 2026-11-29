// Asking again, muting and blocking in sample mode (the follow contract, 29 November 2026).
// An account area (account/sample.js asks these before the auth stub, so the sample people's
// profiles answer). Pure: no browser or Node globals. Maya's, in every family set, kept in
// state.blocking and in the muted list the core keeps (db.routes['GET /users/me/muted']), so
// GET /__fx/reset puts it back and a block made on a request card shows in Settings.
//   susie (140, Susie Park)    declined Maya's request; Maya has 3 asks left
//   grace (141, Grace Okafor)  Maya is at the limit (5 asks used)
//   rex   (142, Rex Dawson)    blocked by Maya (and so muted)
//   rory  (143, Rory Quinn)    muted; in the requests set his request 8103 waits for Maya
//                              (notifications/sample.js)
// Routes, as the contract's table:
//   GET  /users/me/muted, /users/me/blocked (newest first)
//   POST|DELETE /users/{id}/mute, /users/{id}/block   (a block removes the request, the
//        follows both ways and adds a mute; an unblock brings nothing back, the mute stays)
//   GET  /users/{username}/is-following   {is_following, status, asks_left, blocked} for the
//        people above and anyone Maya blocked; the core answers the rest as an older server
//   POST /users/{username}/follow          asks again (asks_left), 409 at the limit or when
//        Maya blocked them; DELETE withdraws
//   GET  /users/{username}[/followers|/following] for the people above
// A family set that brings its own "grace" (family/fixtures.js) keeps her: these answer only
// for a username the sample's users do not already have.
const MAX_ASKS = 5
const PEOPLE = {
  susie: { id: 140, full_name: 'Susie Park', bio: 'Pottery on Saturdays, the Park family archivist the rest of the week.' },
  grace: { id: 141, full_name: 'Grace Okafor', bio: 'Two kids, one dog, too many photos.' },
  rex: { id: 142, full_name: 'Rex Dawson', bio: null },
  rory: { id: 143, full_name: 'Rory Quinn', bio: null },
}
const personOf = (key) => (PEOPLE[key] ? { id: PEOPLE[key].id, username: key, full_name: PEOPLE[key].full_name, avatar_url: null } : null)
const SAMPLE_NOW = '2026-11-26T12:00:00'

/** Maya's blocks and her asks to the sample people; the mutes are the core's list. */
function blocksOf(state) {
  if (!state.blocking) {
    state.blocking = {
      blocked: [{ ...personOf('rex'), blocked_at: '2026-11-20T15:30:00' }],
      // Maya's asks to them: [asks used, the follow row's status]
      asks: { susie: [2, 'rejected'], grace: [5, 'rejected'] },
      dropped: [], // usernames whose follows a block took away (nothing brings them back)
    }
    const muted = mutedOf(state)
    for (const k of ['rex', 'rory']) if (!muted.some((x) => x.id === PEOPLE[k].id)) muted.push(personOf(k))
  }
  return state.blocking
}
const mutedOf = (state) => (state.db.routes['GET /users/me/muted'] ||= [])
export const mutedIds = (state) => ((state.viewer || 'maya') === 'maya' ? (blocksOf(state), new Set(mutedOf(state).map((x) => x.id))) : new Set())
/** A follow request row as the server sends it now: muted and ask_number. */
export const withMute = (rows, ids) => rows.map((r) => ({ ...r, muted: ids.has(r.user_id), ask_number: r.ask_number ?? null }))

/** Someone by id: the cast, the sample people, or a person whose request is waiting. */
function personById(state, id) {
  const u = Object.values(state.db.users).find((x) => x.id === id)
  if (u) return { id: u.id, username: u.username, full_name: u.full_name, avatar_url: u.avatar_url ?? null }
  const k = Object.keys(PEOPLE).find((x) => PEOPLE[x].id === id)
  if (k) return personOf(k)
  const r = (state.notifications?.follow || []).find((x) => x.user_id === id)
  return r ? { id: r.user_id, username: r.username, full_name: r.full_name, avatar_url: r.avatar_url ?? null } : null
}
const isSample = (state, key) => !!PEOPLE[key] && !state.db.users[key] // a family set's own "grace" stays theirs

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p } = req
  if (!/^\/users\/(me\/(muted|blocked)$|\d+\/(mute|block)$|[^/]+(\/(is-following|follow|followers|following))?$)/.test(p)) return undefined
  if ((state.viewer || 'maya') !== 'maya') return undefined
  const db = state.db
  const B = blocksOf(state)
  let r
  const me = db.users.maya
  const blockedBy = (username) => B.blocked.find((x) => x.username === username)

  if (m === 'GET' && p === '/users/me/muted') {
    if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
    return ok(clone(mutedOf(state)))
  }
  if (m === 'GET' && p === '/users/me/blocked') {
    if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
    return ok(clone([...B.blocked].sort((a, b) => String(b.blocked_at).localeCompare(String(a.blocked_at)))))
  }
  if ((m === 'POST' || m === 'DELETE') && (r = p.match(/^\/users\/(\d+)\/(mute|block)$/))) {
    if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
    const id = Number(r[1])
    if (id === me.id) return err(400, r[2] === 'mute' ? 'You cannot mute yourself' : 'You cannot block yourself')
    const who = personById(state, id)
    if (!who) return err(404, 'User not found')
    const muted = mutedOf(state)
    if (r[2] === 'mute') {
      if (m === 'POST' && !muted.some((x) => x.id === id)) muted.push(who)
      if (m === 'DELETE') db.routes['GET /users/me/muted'] = muted.filter((x) => x.id !== id)
      return ok({ message: m === 'POST' ? `Muted ${who.username}` : `Unmuted ${who.username}` })
    }
    if (m === 'DELETE') {
      B.blocked = B.blocked.filter((x) => x.id !== id)
      return ok({ blocked: false, message: `Unblocked ${who.username}` })
    }
    if (!B.blocked.some((x) => x.id === id)) {
      B.blocked.push({ ...who, blocked_at: SAMPLE_NOW })
      if (!muted.some((x) => x.id === id)) muted.push(who)
      // the follows between them go, both ways, whatever their status
      const n = state.notifications
      if (n) {
        n.follow = n.follow.filter((x) => x.user_id !== id)
        n.followSent = n.followSent.filter((x) => x.user_id !== id)
      }
      db.following = (db.following || []).filter((u) => u !== who.username)
      db.followers = (db.followers || []).filter((u) => u !== who.username)
      for (const k of ['GET /users/me/following', 'GET /users/me/followers']) if (Array.isArray(db.routes[k])) db.routes[k] = db.routes[k].filter((x) => x.username !== who.username)
      if (!B.dropped.includes(who.username)) B.dropped.push(who.username)
      if (B.asks[who.username]) B.asks[who.username][1] = null
    }
    return ok({ blocked: true, muted: true, message: `Blocked ${who.username}` })
  }

  if (m === 'GET' && (r = p.match(/^\/users\/([^/]+)\/is-following$/))) {
    const u = r[1]
    const [used, status] = B.asks[u] || [0, null]
    if (blockedBy(u)) return ok({ is_following: false, status: null, asks_left: MAX_ASKS - used, blocked: true })
    if (isSample(state, u) || B.dropped.includes(u)) return ok({ is_following: false, status, asks_left: MAX_ASKS - used, blocked: false })
    return undefined
  }
  if ((m === 'POST' || m === 'DELETE') && (r = p.match(/^\/users\/([^/]+)\/follow$/))) {
    const u = r[1]
    const b = blockedBy(u)
    const who = b || (isSample(state, u) ? personOf(u) : null)
    if (!who && !B.dropped.includes(u)) return undefined
    if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
    if (m === 'POST' && b) return { status: 409, json: { detail: `Unblock ${b.full_name || b.username} first.` } }
    const ask = (B.asks[u] ||= [0, null])
    const n = state.notifications
    if (m === 'DELETE') {
      if (ask[1] === 'pending') ask[1] = 'cancelled'
      if (n) n.followSent = n.followSent.filter((x) => x.username !== u)
      return ok({ message: `Unfollowed ${u}` })
    }
    if (ask[1] === 'pending' || ask[1] === 'accepted') return ok({ message: 'Already following this user' })
    if (ask[0] >= MAX_ASKS) return { status: 409, json: { detail: `You can't ask to follow ${who?.full_name || u} again.` } }
    ask[0] += 1
    ask[1] = 'pending'
    if (n && who && !n.followSent.some((x) => x.username === u)) n.followSent.unshift({ request_id: 8290 + ask[0], user_id: who.id, username: u, full_name: who.full_name, avatar_url: null, created_at: SAMPLE_NOW })
    return ok({ message: 'Follow request sent', status: 'pending', asks_left: MAX_ASKS - ask[0] })
  }
  if (m === 'GET' && (r = p.match(/^\/users\/([^/]+)$/)) && isSample(state, r[1])) {
    const k = r[1]
    return ok({ ...personOf(k), display_name: PEOPLE[k].full_name, bio: PEOPLE[k].bio, banner_url: null, event_count: 0, follower_count: 0, following_count: 0, created_at: '2026-03-02T09:00:00Z', is_active_member: true, subscription_tier: 'free' })
  }
  if (m === 'GET' && (r = p.match(/^\/users\/([^/]+)\/(followers|following)$/)) && isSample(state, r[1])) return ok([])
  return undefined
}

