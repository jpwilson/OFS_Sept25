// Edit profile in sample mode (owner: the Edit profile batch, round 2).
//   PUT /users/me/profile   backend/app/api/users.py update_profile: every field that is not
//                           null is stored as sent ('' clears a photo); a demo account gets 403.
//                           It answers id, username, email, full_name, bio, avatar_url,
//                           banner_url, theme_preference and created_at, plus the member's
//                           birth keys (utils/family.py birthday_fields), as the server does.
// The new values go into the snapshot's copies of the member (me, users, profiles), so
// GET /users/me and the profile page show them; GET /__fx/reset rebuilds the snapshot. The
// birthday itself is the family sample's (PUT /users/me/family-details, family/sample.js).
// A member signed in through the auth sample's stand-in accounts is that account's profile;
// an account with no profile yet is left to the auth sample (its 401).
import { familyOf } from '../../family/sample.js'

const FIELDS = ['full_name', 'bio', 'avatar_url', 'banner_url', 'theme_preference']
const DEMO = 'Demo accounts cannot perform this action. Sign up for your own account!'

function whoIs(req, state) {
  const tok = (String(req.auth || '').match(/^Bearer\s+(.+)$/i) || [])[1]
  const a = state.auth
  const acct = tok && a?.tokens?.[tok] ? a.accounts[a.tokens[tok]] : null
  if (acct) return acct.profile || null
  return state.viewer || 'maya'
}

export function answer(req, state, { ok, err }) {
  if (req.method !== 'PUT' || req.path !== '/users/me/profile') return undefined
  const key = whoIs(req, state)
  const db = state.db
  const me = key && db.me[key]
  if (!me) return undefined
  if (me.is_demo_account) return err(403, DEMO)
  const body = req.body && typeof req.body === 'object' ? req.body : {}
  for (const k of FIELDS) {
    if (body[k] == null) continue
    if (typeof body[k] !== 'string') return err(422, [{ loc: ['body', k], msg: 'Input should be a valid string', type: 'string_type' }])
    me[k] = body[k]
    if (k === 'theme_preference') continue
    if (db.profiles?.[key]) db.profiles[key][k] = body[k]
    if (db.users[key] && k in db.users[key]) db.users[key][k] = body[k]
  }
  const d = familyOf(state).details?.[key]
  return ok({
    id: me.id,
    username: me.username,
    email: me.email,
    full_name: me.full_name,
    bio: me.bio ?? null,
    avatar_url: me.avatar_url ?? null,
    banner_url: me.banner_url ?? null,
    theme_preference: me.theme_preference,
    created_at: me.created_at,
    birth_date: d?.birth_date ?? null,
    birthplace: d?.birthplace ?? null,
    birth_date_visibility: d?.birth_date_visibility ?? 'relatives',
  })
}
