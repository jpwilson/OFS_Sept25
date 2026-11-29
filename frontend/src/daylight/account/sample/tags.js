// The Tags page and a tag's own page in sample mode (owner: the Tags batch, round 2). The
// family sample (family/sample.js) already answers the tag-profile reads and writes, except:
//   DELETE /tag-profiles/{id}       backend/app/api/tag_profiles.py delete_tag_profile
//     -> {message: 'Tag profile deleted'}; 404 "Tag profile not found"; 403 "You can only
//        delete your own tag profiles"; 403 for a demo account (core/deps.py require_not_demo)
//     The server deletes the tag's notes and history (family_notes), its links, claims and
//     link requests with it, and the stories' tags of it (event_tags, ON DELETE CASCADE).
//   POST /tag-profiles/{id}/claim  body {message}   create_claim_request ("This is me")
//     -> TagProfileClaimSentResponse; 404; 400 "This tag profile has already been claimed",
//        "You cannot claim your own tag profile", "You already have a pending claim for this profile"
//   GET  /me/tag-profile-claims/sent                get_claims_by_me, newest first
//     (answered here once the sample member has claimed something; until then the recording's [])
// The tags live in the family sample's state (state.family), and the claims in
// state.account.tags, so GET /__fx/reset puts both back.
import { familyOf } from '../../family/sample.js'

const NOW = '2026-11-26T12:00:00'
const NOT_SIGNED_IN = { status: 403, json: { detail: 'Not authenticated' } }
const isDemo = (state, viewer) => !!state.db.me?.[viewer]?.is_demo_account
const DEMO = 'Demo accounts cannot perform this action. Sign up for your own account!'

/** TagProfileClaimSentResponse. */
function claimRow(c, tag, creator) {
  return {
    id: c.id, tag_profile_id: tag.id, tag_profile_name: tag.name, tag_profile_photo_url: tag.photoUrl || (tag.photo ? `__ORIGIN__/__fx/avatar/${tag.photo}.webp` : null),
    tag_profile_relationship: tag.word || null, profile_creator_id: creator?.id ?? 0,
    profile_creator_username: creator?.username ?? tag.by, profile_creator_display_name: creator ? creator.display_name || creator.full_name : null,
    message: c.message, status: c.status, created_at: c.created_at,
  }
}

export function answer(req, state, { ok, err }) {
  const { method: m, path: p, body } = req
  const viewer = state.viewer || 'maya'
  const acc = (state.account ||= {})
  const T = (acc.tags ||= { claims: [], nextClaim: 900 })
  const tagOf = (id) => familyOf(state).tags.find((t) => t.id === id)

  if (m === 'GET' && p === '/me/tag-profile-claims/sent') {
    if (!req.auth) return NOT_SIGNED_IN
    const mine = T.claims.filter((c) => c.by === viewer && tagOf(c.tag))
    if (!mine.length) return undefined
    return ok(mine.slice().reverse().map((c) => { const t = tagOf(c.tag); return claimRow(c, t, state.db.users[t.by]) }))
  }
  let r = m === 'POST' && p.match(/^\/tag-profiles\/(\d+)\/claim$/)
  if (r) {
    if (!req.auth) return NOT_SIGNED_IN
    const tag = tagOf(Number(r[1]))
    if (!tag) return err(404, 'Tag profile not found')
    if (isDemo(state, viewer)) return err(403, DEMO)
    if (tag.merged) return err(400, 'This tag profile has already been claimed')
    if (tag.by === viewer) return err(400, 'You cannot claim your own tag profile')
    if (T.claims.some((c) => c.tag === tag.id && c.by === viewer && c.status === 'pending')) return err(400, 'You already have a pending claim for this profile')
    const c = { id: T.nextClaim++, tag: tag.id, by: viewer, message: body?.message ?? null, status: 'pending', created_at: NOW }
    T.claims.push(c)
    return ok(claimRow(c, tag, state.db.users[tag.by]))
  }

  r = m === 'DELETE' && p.match(/^\/tag-profiles\/(\d+)$/)
  if (!r) return undefined
  if (!req.auth) return NOT_SIGNED_IN
  const F = familyOf(state)
  const id = Number(r[1])
  const tag = F.tags.find((t) => t.id === id)
  if (!tag) return err(404, 'Tag profile not found')
  if (isDemo(state, viewer)) return err(403, DEMO)
  if (tag.by !== viewer) return err(403, 'You can only delete your own tag profiles')
  F.tags = F.tags.filter((t) => t !== tag)
  F.notes = (F.notes || []).filter((n) => n.tag !== id)
  F.tagRequests = (F.tagRequests || []).filter((x) => x.tag !== id)
  T.claims = T.claims.filter((c) => c.tag !== id)
  // the recorded list the core falls back to (family/sample.js syncRecorded keeps it for Maya)
  const mine = state.db.routes?.['GET /tag-profiles/mine']
  if (Array.isArray(mine)) state.db.routes['GET /tag-profiles/mine'] = mine.filter((t) => t.id !== id)
  // and the tag's own recorded page, so it answers 404 as the server would
  for (const k of Object.keys(state.db.routes || {})) if (k === `GET /tag-profiles/${id}` || k.startsWith(`GET /tag-profiles/${id}/`)) delete state.db.routes[k]
  return ok({ message: 'Tag profile deleted' })
}
