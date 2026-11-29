// Notifications in sample mode (round 1, plan B "B2"). Asked before the core answers; see
// dev/sampleApi.js. Pure: no browser or Node globals. Shapes are the server's:
//   GET  /users/me/notification-counts       users.py get_notification_counts
//   GET  /users/me/follow-requests[/sent]    users.py (request_id, user_id, username, full_name, avatar_url, created_at)
//   POST /users/me/follow-requests/{id}/accept|reject
//   DELETE /users/{username}/follow          withdraws a follow request you sent
//   GET  /me/tag-requests[/sent]             event_tags.py TagRequestResponse
//   POST /me/tag-requests/{id}/accept|reject
//   GET  /me/tag-profile-claims[/sent]       tag_profiles.py TagProfileClaimResponse / ...SentResponse
//   POST /me/tag-profile-claims/{id}/approve|reject
//   GET  /users/me/activity?limit=&before=   the activity contract (round 3, plan B "B13"):
//        {items: [{id, kind, at, actor, event, comment, image_id}], has_more}
//   notification-counts also carries relationship_requests (in total) and, when
//   activity_since is given, activity (not in total), as the contract changes that route.
// Family-tree requests (/relationships/pending, /me/tag-profile-relationship-requests) are the
// family package's (family/sample.js).
//
// Which requests exist follows the family sample's set, so a scene sees one consistent family:
//   requests (/__fx/family?set=requests)   Maya has two follow requests (Jordan, Nico), Tom's
//            tag on "Dad's first marathon", Gina's claim on a tag, a follow request she sent
//            to Ann and her own tag of Kate still waiting; plus the family set's Nico.
//   any other set                          nothing waiting, as the recorded snapshot says.
// Activity is Maya's in every set: comments, a reply, likes (four on "Ivy turns nine" on one
// day, so they group), photo comments and likes, and two new followers, all inside the
// contract's 60 days before the sample's clock (26 November 2026, noon in Chicago). Anyone
// else has none.
// Everything lives in state.notifications, so GET /__fx/reset puts it back.
//
// Asking again, muting and blocking (the follow contract, 29 November 2026): Rory's request
// (8103) is muted and Jordan's is his third ask (ask_number 3). Who is muted and blocked, and
// the routes for them, are account/sample/blocking.js's; the counts and the follow-request
// list here leave muted people out of follow_requests (follow_requests_muted) and list them
// last with muted: true.
import { mutedIds, withMute } from '../account/sample/blocking.js'

const AV = (k) => `__ORIGIN__/__fx/avatar/${k}.webp`
const COVER_MARATHON = '__ORIGIN__/landing/img/cover-marathon.81ac08a4.webp'
const COVER_WEDDING = '__ORIGIN__/landing/img/cover-wedding.28409989.webp'

const COVER = {
  104: '__ORIGIN__/landing/img/cover-birthday.ff3e0b7f.webp',
  103: '__ORIGIN__/landing/img/cover-coast.ca508953.webp',
  102: COVER_MARATHON,
  112: COVER_WEDDING,
  111: '__ORIGIN__/landing/img/cover-maui.ff7ad955.webp',
  101: '__ORIGIN__/landing/img/cover-kitchen.8242b75b.webp',
}
const STORY = {
  104: ['ivy-turns-nine', 'Ivy turns nine'],
  103: ['a-week-on-the-maine-coast', 'A week on the Maine coast'],
  102: ['dads-first-marathon', "Dad's first marathon"],
  112: ['kate-and-james-get-married', 'Kate and James get married'],
  111: ['spring-break-in-maui', 'Spring break in Maui'],
  101: ['six-weeks-without-a-kitchen', 'Six weeks without a kitchen'],
}
const ACTOR = {
  ruth: [5, 'Ruth Hartley'], tom: [2, 'Tom Hartley'], ivy: [3, 'Ivy Hartley'], leo: [4, 'Leo Hartley'], joe: [6, 'Joe Russo'],
  kate: [7, 'Kate Hartley'], finn: [9, 'Finn Hartley'], priya: [10, 'Priya Nair'], sam: [11, 'Sam Lin'], deb: [12, 'Deb Walsh'],
}
const ACTIVITY = [
  // [kind, row id, at, actor, story, comment id, excerpt, image id]
  ['comment', 9501, '2026-11-26T16:42:00Z', 'ruth', 104, 9501, 'Nine already! That cake is a work of art. Tell her Grandma Ruth says happy birthday.'],
  ['like', 7701, '2026-11-26T15:20:00Z', 'ruth', 104],
  ['like', 7702, '2026-11-26T14:05:00Z', 'tom', 104],
  ['like', 7703, '2026-11-26T13:30:00Z', 'leo', 104],
  ['like', 7704, '2026-11-26T12:10:00Z', 'kate', 104],
  ['reply', 9502, '2026-11-25T23:10:00Z', 'tom', 102, 9502, 'Thank you! I could not have done the last six miles without you all shouting at mile 20.'],
  ['photo_comment', 9601, '2026-11-24T19:00:00Z', 'joe', 103, 9601, 'Is that the lighthouse at Pemaquid? We went there the summer you were born.', 10301],
  ['photo_like', 7801, '2026-11-24T17:15:00Z', 'kate', 103, null, null, 10302],
  ['photo_like', 7802, '2026-11-24T16:40:00Z', 'kate', 103, null, null, 10300],
  ['follow', 4401, '2026-11-22T20:30:00Z', 'sam'],
  ['like', 7705, '2026-11-20T18:00:00Z', 'finn', 112],
  ['comment', 9503, '2026-11-12T02:15:00Z', 'priya', 111, 9503, 'These photos make me want to book a flight tonight.'],
  ['like', 7706, '2026-10-30T15:45:00Z', 'joe', 101],
  ['follow', 4402, '2026-10-15T13:00:00Z', 'deb'],
]
function activityItems() {
  return ACTIVITY.map(([kind, rid, at, who, story, cid, excerpt, imageId]) => {
    const [uid, name] = ACTOR[who]
    return {
      id: `${kind}:${rid}`,
      kind,
      at,
      actor: { id: uid, username: who, full_name: name, avatar_url: AV(who) },
      event: story ? { id: story, slug: STORY[story][0], title: STORY[story][1], cover_image_url: COVER[story] } : null,
      comment: cid ? { id: cid, excerpt } : null,
      image_id: imageId ?? null,
    }
  })
}
const isoTime = (v) => {
  if (v == null || v === '') return undefined
  const s = String(v)
  const t = /^\d{4}-\d\d-\d\dT/.test(s) ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`) : NaN
  return Number.isFinite(t) ? t : null
}
const unprocessable = (field) => ({ status: 422, json: { detail: [{ loc: ['query', field], msg: 'Input should be a valid value', type: 'value_error' }] } })

function seed(set) {
  const n = { set, follow: [], followSent: [], tags: [], tagsSent: [], claims: [], claimsSent: [], activity: activityItems() }
  if (set !== 'requests') return n
  n.follow = [
    { request_id: 8101, user_id: 130, username: 'jordan', full_name: 'Jordan Lee', avatar_url: null, created_at: '2026-11-25T21:40:00', ask_number: 3 },
    { request_id: 8102, user_id: 103, username: 'nico', full_name: 'Nico Russo', avatar_url: null, created_at: '2026-11-25T18:25:00', ask_number: 1 },
    { request_id: 8103, user_id: 143, username: 'rory', full_name: 'Rory Quinn', avatar_url: null, created_at: '2026-11-24T16:05:00', ask_number: 1 },
  ]
  n.followSent = [
    { request_id: 8201, user_id: 101, username: 'ann', full_name: 'Ann Russo', avatar_url: null, created_at: '2026-11-23T20:00:00' },
  ]
  n.tags = [
    {
      id: 8301, event_id: 102, event_title: "Dad's first marathon", event_cover_image_url: COVER_MARATHON,
      tagged_by_id: 2, tagged_by_username: 'tom', tagged_by_display_name: 'Tom Hartley', tagged_by_avatar_url: AV('tom'),
      status: 'pending', created_at: '2026-11-25T09:30:00',
      tagged_user_id: null, tagged_user_username: null, tagged_user_display_name: null, tagged_user_avatar_url: null,
    },
  ]
  n.tagsSent = [
    {
      id: 8302, event_id: 112, event_title: 'Kate and James get married', event_cover_image_url: COVER_WEDDING,
      tagged_by_id: 1, tagged_by_username: 'maya', tagged_by_display_name: 'Maya Hartley', tagged_by_avatar_url: AV('maya'),
      status: 'pending', created_at: '2026-11-22T19:00:00',
      tagged_user_id: 7, tagged_user_username: 'kate', tagged_user_display_name: 'Kate Hartley', tagged_user_avatar_url: AV('kate'),
    },
  ]
  n.claims = [
    {
      id: 8401, tag_profile_id: 950, tag_profile_name: 'Gina Russo', tag_profile_photo_url: null, tag_profile_relationship: 'cousin',
      claimant_id: 104, claimant_username: 'gina', claimant_display_name: 'Gina Russo', claimant_avatar_url: null,
      message: "That's me! I joined last week.", status: 'pending', created_at: '2026-11-24T17:45:00',
    },
  ]
  return n
}

/** Maya's notifications, seeded for the family sample's current set. */
function notesOf(state) {
  const set = state.family?.set || 'hartley'
  if (!state.notifications || state.notifications.set !== set) state.notifications = seed(set)
  return state.notifications
}

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p } = req
  if (!/^\/(users\/me\/(notification-counts|follow-requests|activity$)|me\/(tag-requests|tag-profile-claims)|users\/[^/]+\/follow$)/.test(p)) return undefined
  if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
  // only Maya has sample requests; anyone else has none
  const viewer = state.viewer || 'maya'
  const n = viewer === 'maya' ? notesOf(state) : { ...seed('none'), activity: [] }
  const q = req.query || {}
  let r

  if (m === 'GET' && p === '/users/me/notification-counts') {
    // the family tree's requests waiting for me (family/sample.js keeps them)
    const rel = (state.family?.pairs || []).filter((x) => x.status === 'pending' && x.by !== viewer && (x.a === viewer || x.b === viewer)).length
    const ids = mutedIds(state)
    const quietOnes = n.follow.filter((x) => ids.has(x.user_id)).length
    const counts = { follow_requests: n.follow.length - quietOnes, tag_requests: n.tags.length, profile_claims: n.claims.length, relationship_requests: rel }
    // muted people's requests: counted apart, never in the total
    const out = { total: counts.follow_requests + counts.tag_requests + counts.profile_claims + rel, ...counts, follow_requests_muted: quietOnes }
    if (q.activity_since !== undefined) {
      const since = isoTime(q.activity_since)
      if (since == null) return unprocessable('activity_since')
      out.activity = Math.min(99, n.activity.filter((x) => Date.parse(x.at) > since).length)
    }
    return ok(out)
  }
  if (m === 'GET' && p === '/users/me/activity') {
    const limit = q.limit === undefined ? 40 : Number(q.limit)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) return unprocessable('limit')
    const before = isoTime(q.before)
    if (before === null) return unprocessable('before')
    const now = Date.parse('2026-11-26T18:00:00Z')
    const all = n.activity.filter((x) => Date.parse(x.at) > now - 60 * 86400000 && (before === undefined || Date.parse(x.at) < before))
    return ok({ items: clone(all.slice(0, limit)), has_more: all.length > limit })
  }
  if (m === 'GET' && p === '/users/me/follow-requests') {
    const rows = withMute(n.follow, mutedIds(state))
    return ok(clone([...rows.filter((x) => !x.muted), ...rows.filter((x) => x.muted)]))
  }
  if (m === 'GET' && p === '/users/me/follow-requests/sent') return ok(clone(n.followSent))
  if (m === 'GET' && p === '/users/me/follow-requests/count') {
    const ids = mutedIds(state)
    return ok({ count: n.follow.filter((x) => !ids.has(x.user_id)).length })
  }
  if (m === 'POST' && (r = p.match(/^\/users\/me\/follow-requests\/(\d+)\/(accept|reject)$/))) {
    const i = n.follow.findIndex((x) => x.request_id === Number(r[1]))
    if (i < 0) return err(404, 'Follow request not found')
    n.follow.splice(i, 1)
    return r[2] === 'accept' ? ok({ message: 'Follow request accepted', status: 'accepted' }) : ok({ message: 'Follow request rejected', status: 'rejected' })
  }
  if (m === 'DELETE' && (r = p.match(/^\/users\/([^/]+)\/follow$/))) {
    const i = n.followSent.findIndex((x) => x.username === r[1])
    if (i < 0) return undefined // an accepted follow: the core's unfollow answers
    n.followSent.splice(i, 1)
    return ok({ message: `Unfollowed ${r[1]}` })
  }

  if (m === 'GET' && p === '/me/tag-requests') return ok(clone(n.tags))
  if (m === 'GET' && p === '/me/tag-requests/count') return ok({ count: n.tags.length })
  if (m === 'GET' && p === '/me/tag-requests/sent') return ok(clone(n.tagsSent))
  if (m === 'POST' && (r = p.match(/^\/me\/tag-requests\/(\d+)\/(accept|reject)$/))) {
    const i = n.tags.findIndex((x) => x.id === Number(r[1]))
    if (i < 0) return err(404, 'Tag request not found')
    n.tags.splice(i, 1)
    return ok({ message: r[2] === 'accept' ? 'Tag accepted' : 'Tag rejected' })
  }

  if (m === 'GET' && p === '/me/tag-profile-claims') return ok(clone(n.claims))
  if (m === 'GET' && p === '/me/tag-profile-claims/count') return ok({ count: n.claims.length })
  if (m === 'GET' && p === '/me/tag-profile-claims/sent') return ok(clone(n.claimsSent))
  if (m === 'POST' && (r = p.match(/^\/me\/tag-profile-claims\/(\d+)\/(approve|reject)$/))) {
    const i = n.claims.findIndex((x) => x.id === Number(r[1]))
    if (i < 0) return err(404, 'Claim not found')
    n.claims.splice(i, 1)
    return ok({ message: r[2] === 'approve' ? 'Claim approved' : 'Claim rejected' })
  }
  return undefined
}
