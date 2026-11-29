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
// Family-tree requests (/relationships/pending, /me/tag-profile-relationship-requests) are the
// family package's (family/sample.js).
//
// Which requests exist follows the family sample's set, so a scene sees one consistent family:
//   requests (/__fx/family?set=requests)   Maya has two follow requests (Jordan, Nico), Tom's
//            tag on "Dad's first marathon", Gina's claim on a tag, a follow request she sent
//            to Ann and her own tag of Kate still waiting; plus the family set's Nico.
//   any other set                          nothing waiting, as the recorded snapshot says.
// Everything lives in state.notifications, so GET /__fx/reset puts it back.
const AV = (k) => `__ORIGIN__/__fx/avatar/${k}.webp`
const COVER_MARATHON = '__ORIGIN__/landing/img/cover-marathon.81ac08a4.webp'
const COVER_WEDDING = '__ORIGIN__/landing/img/cover-wedding.28409989.webp'

function seed(set) {
  const n = { set, follow: [], followSent: [], tags: [], tagsSent: [], claims: [], claimsSent: [] }
  if (set !== 'requests') return n
  n.follow = [
    { request_id: 8101, user_id: 130, username: 'jordan', full_name: 'Jordan Lee', avatar_url: null, created_at: '2026-11-25T21:40:00' },
    { request_id: 8102, user_id: 103, username: 'nico', full_name: 'Nico Russo', avatar_url: null, created_at: '2026-11-25T18:25:00' },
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
  if (!/^\/(users\/me\/(notification-counts|follow-requests)|me\/(tag-requests|tag-profile-claims)|users\/[^/]+\/follow$)/.test(p)) return undefined
  if (!req.auth) return { status: 403, json: { detail: 'Not authenticated' } }
  // only Maya has sample requests; anyone else has none
  const n = (state.viewer || 'maya') === 'maya' ? notesOf(state) : seed('none')
  let r

  if (m === 'GET' && p === '/users/me/notification-counts') {
    const counts = { follow_requests: n.follow.length, tag_requests: n.tags.length, profile_claims: n.claims.length }
    return ok({ total: counts.follow_requests + counts.tag_requests + counts.profile_claims, ...counts })
  }
  if (m === 'GET' && p === '/users/me/follow-requests') return ok(clone(n.follow))
  if (m === 'GET' && p === '/users/me/follow-requests/sent') return ok(clone(n.followSent))
  if (m === 'GET' && p === '/users/me/follow-requests/count') return ok({ count: n.follow.length })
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
