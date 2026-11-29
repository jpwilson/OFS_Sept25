// Settings in sample mode (owner: the Settings batch, round 1). Shapes from backend/app/api/users.py.
//   GET /users/me/notification-preferences     the eight keys the server sends, each true by
//                                              default as the server answers a new member
//   PUT /users/me/notification-preferences     merges the keys it knows (null and unknown keys
//                                              are ignored, as the server's model does) and
//                                              returns the whole set
//   PATCH /users/me/following/{id}/notify-events?notify=true|false
//                                              {success, notify_new_events}; 404 when Maya does
//                                              not follow that person. GET /users/me/following
//                                              stays the recorded route (or the family set's),
//                                              and the recorded list is updated so a reload shows it.
// The preferences are kept under state.account.settings, so GET /__fx/reset puts them back.
// The recorded GET (fixtures/sample.json) is older than the server, with other keys, so it is
// not used.
const PREFS = '/users/me/notification-preferences'
const KEYS = [
  'email_notifications_enabled',
  'notify_new_follower',
  'notify_new_comment',
  'notify_trial_reminder',
  'notify_event_shared',
  'notify_new_event_from_followed',
  'notify_invitee_new_event',
  'notify_tag_request',
]
const seed = () => ({ prefs: Object.fromEntries(KEYS.map((k) => [k, true])) })

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, query: q = {}, body } = req
  const acc = (state.account ||= {})
  if (p === PREFS) {
    const st = (acc.settings ||= seed())
    if (m === 'GET') return ok(clone(st.prefs))
    if (m === 'PUT') {
      if (!body || typeof body !== 'object') return err(422, 'Expected a JSON body')
      for (const k of KEYS) if (typeof body[k] === 'boolean') st.prefs[k] = body[k]
      return ok(clone(st.prefs))
    }
    return undefined
  }
  const r = p.match(/^\/users\/me\/following\/(\d+)\/notify-events$/)
  if (m === 'PATCH' && r) {
    const id = Number(r[1])
    if (String(q.notify) !== 'true' && String(q.notify) !== 'false') return err(422, 'notify must be true or false')
    const notify = String(q.notify) === 'true'
    const recorded = state.db.routes['GET /users/me/following'] || []
    const row = recorded.find((f) => f.user_id === id || f.id === id)
    const known = row || Object.values(state.db.users || {}).some((u) => u?.id === id)
    if (!known) return err(404, 'You are not following this user')
    if (row) row.notify_new_events = notify
    return ok({ success: true, notify_new_events: notify })
  }
  return undefined
}
