// Settings in sample mode (rails; the Settings batch owns it from here).
//   PUT /users/me/notification-preferences   merges the body into what GET answers and
//                                            returns the whole set, as the server does
// GET is the recorded route (fixtures/sample.json routes['GET /users/me/notification-preferences']).
// Note: that recording is older than the server and has other keys (notify_follow_requests,
// notify_new_comments, notify_new_events); backend/app/api/users.py answers eight keys
// (email_notifications_enabled, notify_new_follower, notify_new_comment, notify_trial_reminder,
// notify_event_shared, notify_new_event_from_followed, notify_invitee_new_event,
// notify_tag_request). The Settings batch should answer GET here in that shape.
const KEY = 'GET /users/me/notification-preferences'

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, body } = req
  if (!(m === 'PUT' && p === '/users/me/notification-preferences')) return undefined
  if (!body || typeof body !== 'object') return err(422, 'Expected a JSON body')
  const routes = state.db.routes
  const next = { ...(routes[KEY] || {}) }
  for (const [k, v] of Object.entries(body)) if (v !== null && v !== undefined) next[k] = v
  routes[KEY] = next
  return ok(clone(next))
}
