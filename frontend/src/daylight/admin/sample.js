// The admin routes in sample mode (owner: ADMIN). docs/app/ADMIN-ANALYTICS.md "Sample mode".
// Pure ESM, loaded by dev/sampleApi.js (dev server) and by scripts/daylight/check-contract.mjs,
// which compares every answer here with scripts/daylight/fixtures/admin-contract.json.
//
//   GET  /admin/analytics/overview?range&interval&include_staff
//   POST /admin/analytics/members          (body as the spec)
//   GET  /admin/analytics/unfinished?range
//   GET  /admin/analytics/visitors?range&interval&include_staff
//   the Tools tab's classic routes: see tools() below
//   /__fx/admin-posthog?on=0|1|fail        visitors not set up, set up, or PostHog failing
//   /__fx/admin-state?overview=ok|404|error|noauth|sessions|empty&delay=ms
//                                          the page's other states (404: the server is older)
// A request may carry __posthog=0|1|fail or __overview=<mode> to set them for itself only
// (the overlap sweep rewrites one page's requests, so viewports run side by side).
//
// Deterministic: a seeded generator makes the same members, sign-ins and visitors every
// time, and "now" is the sample clock, 26 November 2026 at noon in Chicago. The story it
// tells: a small family site for a year, then a post on X on the evening of 25 November.
import { TZ, isoInZone, zoneParts, zoneTime } from './time.js'

export const SAMPLE_NOW = Date.parse('2026-11-26T18:00:00Z') // noon in Chicago
const H = 3600e3
const D = 24 * H

// ---------------------------------------------------------------- seeded generator
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (r, list) => list[Math.floor(r() * list.length)]
const hash = (n) => {
  let x = (n * 2654435761) >>> 0
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b) >>> 0
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296
}

const FIRST = ['Ava', 'Ben', 'Cara', 'Dev', 'Ella', 'Felix', 'Gina', 'Hugo', 'Iris', 'Jack', 'Lena', 'Milo', 'Nora', 'Owen', 'Pia', 'Quinn', 'Rosa', 'Sean', 'Tara', 'Uma', 'Vic', 'Wes', 'Yara', 'Zoe', 'Abe', 'Bea', 'Cole', 'Dina', 'Eli', 'Faye', 'Gus', 'Hana']
const LAST = ['Adams', 'Brooks', 'Chen', 'Diaz', 'Evans', 'Fox', 'Garcia', 'Hughes', 'Ito', 'Jensen', 'Khan', 'Lopez', 'Morris', 'Novak', 'Ortiz', 'Park', 'Reyes', 'Shah', 'Tran', 'Vega', 'Webb', 'Young']

// ---------------------------------------------------------------- the sample's people
/**
 * The members (users rows, each with its Supabase account unless legacy), the accounts that
 * never made a profile, and every sign-in event. Built once per sample state.
 */
export function world(st) {
  if (st.adminWorld) return st.adminWorld
  const r = rng(20261125)
  const users = []
  const accounts = [] // Supabase accounts with no profile
  const add = (u) => users.push(u)
  let nextId = 101

  const trialOf = (joined) => joined + 30 * D
  const planFor = (u, roll) => {
    if (u.legacy) return { state: 'legacy', tier: 'free', status: 'active', trial_ends_at: null }
    if (u.viewer) return { state: 'viewer', tier: 'free', status: 'active', trial_ends_at: null }
    if (roll < 0.16) return { state: 'paid', tier: roll < 0.05 ? 'family' : 'premium', status: 'active', trial_ends_at: new Date(trialOf(u.joined)).toISOString() }
    if (roll < 0.2) return { state: 'canceled', tier: 'premium', status: 'canceled', trial_ends_at: new Date(trialOf(u.joined)).toISOString() }
    const end = trialOf(u.joined)
    return { state: end > SAMPLE_NOW ? 'trial' : 'trial_ended', tier: 'free', status: end > SAMPLE_NOW ? 'trial' : 'expired', trial_ends_at: new Date(end).toISOString() }
  }

  // the family the sample already has (snapshot users), joined over the first week
  const cast = Object.entries(st.db.users)
  const castEngage = { maya: 0.75, tom: 0.55, ruth: 0.45, joe: 0.3, kate: 0.25, priya: 0.2, deb: 0.12 }
  const castGoogle = new Set(['tom', 'kate', 'priya', 'sam'])
  cast.forEach(([key, cu], i) => {
    const joined = Date.parse(cu.created_at) + i * 26 * H
    const stories = st.db.list.filter((e) => e.author_username === key).length
    const u = {
      id: cu.id, username: cu.username, display_name: cu.display_name || cu.full_name, full_name: cu.full_name, email: cu.email || `${key}@example.test`,
      avatar_url: cu.avatar_url || null, joined, method: castGoogle.has(key) ? 'google' : 'email', confirmed: true,
      invited_by: i === 0 ? null : i < 4 ? 1 : 2, engage: castEngage[key] ?? 0.08, stories, published: stories,
    }
    u.plan = i < 2 ? { state: 'paid', tier: 'family', status: 'active', trial_ends_at: new Date(trialOf(joined)).toISOString() } : planFor(u, 0.3 + hash(i) * 0.7)
    add(u)
  })

  const person = (joined, { method, invitedBy = null, engage, legacy = false }) => {
    const id = nextId++
    const first = FIRST[(id * 7) % FIRST.length]
    const last = LAST[(id * 5 + Math.floor(id / 7)) % LAST.length]
    const username = `${first}${last}`.toLowerCase().slice(0, 10) + (id % 10)
    const u = {
      id, username, display_name: `${first} ${last}`, full_name: `${first} ${last}`, email: `${username}@example.test`, avatar_url: null,
      joined, method: legacy ? 'legacy' : method, confirmed: legacy ? null : method === 'google' || r() > 0.04, invited_by: invitedBy, engage, legacy,
      viewer: !!invitedBy && r() < 0.3,
    }
    const storyRoll = r()
    u.stories = engage > 0.2 && storyRoll < 0.75 ? 1 + Math.floor(r() * 6) : storyRoll < 0.15 ? 1 : 0
    u.published = u.stories ? Math.max(0, u.stories - (r() < 0.4 ? 1 : 0)) : 0
    u.plan = planFor(u, r())
    add(u)
    return u
  }
  const someone = () => (r() < 0.55 ? 1 + Math.floor(r() * 3) : users[Math.floor(r() * users.length)].id)

  // legacy members from before Supabase sign-in (no account there)
  for (let i = 0; i < 6; i++) person(Date.parse('2025-08-04T15:00:00Z') + i * 9 * D + r() * D, { engage: 0.03 + r() * 0.05, legacy: true })
  // a year of slow growth, mostly family invitations
  for (let i = 0; i < 82; i++) {
    const joined = Date.parse('2025-11-20T15:00:00Z') + Math.pow(r(), 0.8) * (Date.parse('2026-11-18T23:00:00Z') - Date.parse('2025-11-20T15:00:00Z'))
    const invited = r() < 0.55
    person(joined, { method: r() < 0.6 ? 'email' : 'google', invitedBy: invited ? someone() : null, engage: pick(r, [0.02, 0.05, 0.08, 0.15, 0.3, 0.5]) })
  }
  // the week before the post
  for (let i = 0; i < 8; i++) person(Date.parse('2026-11-19T16:00:00Z') + i * 18 * H + r() * 6 * H, { method: r() < 0.5 ? 'email' : 'google', invitedBy: r() < 0.5 ? someone() : null, engage: 0.3 })
  // the post on X, 25 November at about 7 pm Chicago (01:00Z on the 26th)
  const POST = Date.parse('2026-11-26T01:00:00Z')
  for (let i = 0; i < 24; i++) {
    const joined = POST + Math.pow(r(), 1.7) * (SAMPLE_NOW - 6 * 60e3 - POST)
    const u = person(joined, { method: r() < 0.6 ? 'google' : 'email', invitedBy: r() < 0.12 ? someone() : null, engage: 0.6 })
    u.stories = i < 3 ? 1 : 0
    u.published = i < 2 ? 1 : 0
  }
  // one member with a very long name and email, for the Tools tab's wrapping (no rng draw, so
  // everyone else stays as they were)
  add({
    id: nextId++, username: 'maxfitzgeraldmontgomery', display_name: 'Maximilian Alexander Fitzgerald-Montgomery the Third', full_name: 'Maximilian Alexander Fitzgerald-Montgomery the Third',
    email: 'maximilian.alexander.fitzgerald-montgomery.family.archive@example.test', avatar_url: null, joined: Date.parse('2026-09-12T15:00:00Z'), method: 'email', confirmed: true,
    invited_by: 2, engage: 0.3, stories: 1, published: 0, plan: { state: 'trial_ended', tier: 'free', status: 'expired', trial_ends_at: '2026-10-12T15:00:00Z' },
  })
  // staff: the owner and the demo account (left out unless include_staff)
  add({ id: 900, username: 'owner', display_name: 'Site owner', full_name: 'Site owner', email: 'owner@example.test', avatar_url: null, joined: Date.parse('2025-10-30T15:00:00Z'), method: 'email', confirmed: true, invited_by: null, engage: 0.9, stories: 2, published: 2, staff: true, is_superuser: true, plan: { state: 'paid', tier: 'family', status: 'active', trial_ends_at: null } })
  add({ id: 901, username: 'demo', display_name: 'Demo account', full_name: 'Demo account', email: 'demo@example.test', avatar_url: null, joined: Date.parse('2025-11-10T15:00:00Z'), method: 'email', confirmed: true, invited_by: null, engage: 0.4, stories: 4, published: 4, staff: true, is_superuser: false, plan: { state: 'paid', tier: 'premium', status: 'active', trial_ends_at: null } })

  // accounts with no profile: where a broken sign-up shows
  const unfinished = [
    [POST + 0.4 * H, 'email', false, 'kim.sorensen'], [POST + 2.6 * H, 'google', true, 'ray.oduya'], [SAMPLE_NOW - 3.2 * H, 'email', false, 'lou.marchetti'],
    [Date.parse('2026-11-22T21:10:00Z'), 'email', true, 'dana.whit'], [Date.parse('2026-10-14T13:30:00Z'), 'email', false, 'pat.liu'], [Date.parse('2026-08-02T18:45:00Z'), 'google', true, 'mo.fernandes'],
  ]
  for (const [at, method, confirmed, name] of unfinished) accounts.push({ created: at, method, confirmed, email: `${name}@example.test` })
  // one account deleted in Supabase: never counted
  accounts.push({ created: POST + 1.1 * H, method: 'email', confirmed: true, email: 'gone@example.test', deleted: true })

  // sign-in events: a login when they join, then days they came back (token refreshes) and
  // the days they signed in again. Busier just after the post.
  const events = []
  for (const u of users) {
    if (u.legacy) {
      u.last_login = u.joined + (SAMPLE_NOW - u.joined) * (0.2 + hash(u.id) * 0.5)
      continue
    }
    const rr = rng(u.id * 7919)
    events.push({ at: u.joined + 9e3, actor: u.id, action: 'login', provider: u.method })
    for (let day = Math.floor(u.joined / D) + 1; day * D < SAMPLE_NOW; day++) {
      const boost = day * D > POST - D ? 1.6 : 1
      if (rr() > u.engage * boost) continue
      const at = day * D + (13 + rr() * 11) * H
      if (at > SAMPLE_NOW) continue
      events.push({ at, actor: u.id, action: rr() < 0.35 ? 'login' : 'token_refreshed', provider: u.method })
    }
  }
  for (const a of accounts) if (!a.deleted) events.push({ at: a.created + 9e3, actor: `acct:${a.email}`, action: 'login', provider: a.method })
  events.sort((a, b) => a.at - b.at)
  const lastBy = {}
  const lastLoginBy = {}
  for (const e of events) {
    lastBy[e.actor] = e.at
    if (e.action === 'login') lastLoginBy[e.actor] = e.at
  }
  for (const u of users) {
    if (u.legacy) continue
    u.last_sign_in = lastLoginBy[u.id] ?? null
    // users.last_login: written at most once an hour, so it can trail the latest event
    u.last_login = lastBy[u.id] != null ? Math.floor(lastBy[u.id] / H) * H : null
  }
  for (const u of users) u.last_active = Math.max(u.last_login ?? -Infinity, u.last_sign_in ?? -Infinity)
  for (const u of users) if (!Number.isFinite(u.last_active)) u.last_active = null

  st.adminWorld = { users, accounts, events, post: POST, firstCreated: Math.min(...users.map((u) => u.joined)) }
  return st.adminWorld
}

// ---------------------------------------------------------------- windows and buckets
const RANGE_INTERVALS = { '24h': ['hour'], '7d': ['day', 'hour'], '30d': ['day'], '90d': ['day', 'month'], all: ['month', 'day'] }
const DAYS = { '7d': 7, '30d': 30, '90d': 90 }

/** The server's window rules: {range, interval, start, end, buckets: [ms], tOf(i), partialAt(i), indexOf(ms)}.
 * A first bucket that starts before the window (90 days by month) is partial, and its t is the window start. */
export function resolveWindow(range, interval, now, firstCreated) {
  if (!RANGE_INTERVALS[range]) range = '7d'
  const allowed = RANGE_INTERVALS[range]
  if (!allowed.includes(interval)) interval = allowed[0]
  let start
  if (range === '24h') start = Math.floor(now / H) * H - 23 * H
  else if (range === 'all') {
    const p = zoneParts(firstCreated) // the first sign-up, floored to the interval
    start = zoneTime(p.y, p.mo, interval === 'month' ? 1 : p.d).getTime()
  }
  else {
    const p = zoneParts(now)
    start = zoneTime(p.y, p.mo, p.d - (DAYS[range] - 1)).getTime()
  }
  const buckets = []
  if (interval === 'hour') for (let t = Math.floor(start / H) * H; t <= now; t += H) buckets.push(t)
  else {
    const p = zoneParts(start)
    let t = interval === 'day' ? zoneTime(p.y, p.mo, p.d).getTime() : zoneTime(p.y, p.mo, 1).getTime()
    for (let i = 1; t <= now; i++) {
      buckets.push(t)
      t = interval === 'day' ? zoneTime(p.y, p.mo, p.d + i).getTime() : zoneTime(p.y, p.mo + i, 1).getTime()
    }
  }
  const indexOf = (ms) => {
    if (ms < start || ms > now) return -1
    let lo = 0, hi = buckets.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (buckets[mid] <= ms) lo = mid
      else hi = mid - 1
    }
    return buckets[lo] <= ms ? lo : -1
  }
  const partialAt = (i) => i === buckets.length - 1 || buckets[i] < start
  return { range, interval, start, end: now, buckets, tOf: (i) => isoInZone(Math.max(buckets[i], start)), partialAt, indexOf }
}

const iso = (ms) => (ms == null ? null : new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z'))

// ---------------------------------------------------------------- modes
function modes(st, q = {}) {
  const m = (st.adminMode ||= { posthog: '1', overview: 'ok', delay: 0 })
  return { posthog: q.__posthog ?? m.posthog, overview: q.__overview ?? m.overview, delay: Number(q.__delay ?? m.delay) || 0 }
}
const truthy = (v) => v === true || v === 'true' || v === '1'

function people(st, mode, includeStaff) {
  const w = world(st)
  let users = w.users.filter((u) => includeStaff || !u.staff)
  if (mode === 'empty') users = [] // a site nobody has joined yet
  return { w, users, accounts: mode === 'empty' ? [] : w.accounts.filter((a) => !a.deleted) }
}

// ---------------------------------------------------------------- overview
export function overview(st, q = {}) {
  const md = modes(st, q)
  const auth = md.overview !== 'noauth'
  const viaSessions = md.overview === 'sessions'
  const { w, users, accounts } = people(st, md.overview, truthy(q.include_staff))
  const win = resolveWindow(q.range || '7d', q.interval, SAMPLE_NOW, w.firstCreated)
  const n = win.buckets.length
  const inWin = (ms) => ms != null && ms >= win.start && ms <= win.end

  // sign-ups: Supabase accounts started, and profiles made
  const zero = () => ({ started: auth ? 0 : null, profiles: 0, email: auth ? 0 : null, google: auth ? 0 : null, other: 0, invited: 0, organic: 0 })
  const sSeries = Array.from({ length: n }, zero)
  const sTot = zero()
  const startedOf = (ms) => {
    const i = win.indexOf(ms)
    if (i < 0) return
    sSeries[i].started++
    sTot.started++
  }
  if (auth) {
    for (const u of users) if (!u.legacy) startedOf(u.joined - 8e3)
    for (const a of accounts) startedOf(a.created)
  }
  for (const u of users) {
    const i = win.indexOf(u.joined)
    if (i < 0) continue
    const method = !auth ? 'other' : u.method === 'legacy' ? 'other' : u.method
    for (const o of [sSeries[i], sTot]) {
      o.profiles++
      if (o[method] != null) o[method]++
      else o.other++
      o[u.invited_by ? 'invited' : 'organic']++
    }
  }

  // the funnel: accounts made in the range, and how far each has got by now
  const steps = () => ({ accounts: auth ? 0 : null, confirmed: auth ? 0 : null, profiles: 0, with_story: 0, with_published: 0 })
  const all = steps()
  const byMethod = { email: steps(), google: steps() }
  // without the auth schema the method is unknown: the server keeps the keys, all null
  const nullSteps = () => ({ accounts: null, confirmed: null, profiles: null, with_story: null, with_published: null })
  const bump = (o, f) => {
    if (o.accounts != null) o.accounts++
    if (o.confirmed != null && f.confirmed) o.confirmed++
    if (f.profile) o.profiles++
    if (f.stories) o.with_story++
    if (f.published) o.with_published++
  }
  const cohort = []
  for (const u of users) if (inWin(u.joined) && (!auth || !u.legacy)) cohort.push({ method: u.method, confirmed: u.confirmed, profile: true, stories: u.stories > 0, published: u.published > 0 })
  if (auth) for (const a of accounts) if (inWin(a.created)) cohort.push({ method: a.method, confirmed: a.confirmed, profile: false })
  for (const f of cohort) {
    bump(all, f)
    if (byMethod[f.method]) bump(byMethod[f.method], f)
  }

  // sign-ins
  const userIds = new Set(users.map((u) => u.id))
  const counted = (e) => userIds.has(e.actor) || (typeof e.actor === 'string' && md.overview !== 'empty')
  const iSeries = Array.from({ length: n }, () => (auth ? { signins: 0, members: 0, google: 0, email: 0, active: viaSessions ? null : 0 } : { signins: null, members: null, google: null, email: null, active: null }))
  const seen = Array.from({ length: n }, () => ({ members: new Set(), active: new Set() }))
  const totMembers = new Set(), totActive = new Set()
  let totSignins = 0
  // the audit log has no index on created_at: the server reads at most the last 90 days
  const p90 = zoneParts(SAMPLE_NOW)
  const signinFloor = win.range === 'all' ? zoneTime(p90.y, p90.mo, p90.d - 89).getTime() : -Infinity
  if (auth) {
    for (const e of w.events) {
      if (!counted(e) || e.at < signinFloor) continue
      const i = win.indexOf(e.at)
      if (i < 0) continue
      // sessions keep only people still signed in: about one in five has since signed out
      if (viaSessions && (e.action !== 'login' || hash(Math.floor(e.at / 1000)) < 0.2)) continue
      seen[i].active.add(e.actor)
      totActive.add(e.actor)
      if (e.action !== 'login') continue
      const b = iSeries[i]
      b.signins++
      totSignins++
      if (b[e.provider] != null) b[e.provider]++
      seen[i].members.add(e.actor)
      totMembers.add(e.actor)
    }
    iSeries.forEach((b, i) => {
      b.members = seen[i].members.size
      if (!viaSessions) b.active = seen[i].active.size
    })
  }

  // activity right now
  const ago = (ms, h) => ms != null && ms >= SAMPLE_NOW - h * H
  const lastLogins = users.map((u) => u.last_login).filter((x) => x != null)
  const activity = {
    members: users.length,
    active_24h: users.filter((u) => ago(auth ? u.last_active : u.last_login, 24)).length,
    active_7d: users.filter((u) => ago(auth ? u.last_active : u.last_login, 24 * 7)).length,
    active_30d: users.filter((u) => ago(auth ? u.last_active : u.last_login, 24 * 30)).length,
    signed_in_24h: auth ? users.filter((u) => ago(u.last_sign_in, 24)).length : null,
    signed_in_7d: auth ? users.filter((u) => ago(u.last_sign_in, 24 * 7)).length : null,
    last_login_rows: lastLogins.length,
    last_login_latest: lastLogins.length ? iso(Math.max(...lastLogins)) : null,
  }

  return {
    range: win.range,
    interval: win.interval,
    tz: TZ,
    start: isoInZone(win.start),
    end: isoInZone(win.end),
    generated_at: iso(SAMPLE_NOW),
    sources: { auth, signins: !auth ? null : viaSessions ? 'sessions' : 'audit_log' },
    signups: {
      series: sSeries.map((b, i) => ({ t: win.tOf(i), partial: win.partialAt(i), ...b })),
      totals: sTot,
    },
    funnel: { steps: all, by_method: auth ? byMethod : { email: nullSteps(), google: nullSteps() }, unfinished: all.accounts == null ? null : all.accounts - all.profiles },
    signins: {
      series: iSeries.map((b, i) => ({ t: win.tOf(i), partial: win.partialAt(i), ...b })),
      totals: auth ? { signins: totSignins, members: totMembers.size, active: viaSessions ? null : totActive.size } : { signins: null, members: null, active: null },
      note: !auth
        ? 'Supabase sign-in data could not be read.'
        : [viaSessions ? 'Counted from Supabase sessions: people who later signed out are not counted.' : null, win.range === 'all' ? 'Sign-ins cover only the last 90 days; earlier bars show 0.' : null].filter(Boolean).join(' ') || null,
    },
    activity,
  }
}

// ---------------------------------------------------------------- members
const SORT_KEYS = { joined: (u) => u.joined, last_active: (u) => u.last_active, last_sign_in: (u) => u.last_sign_in, stories: (u) => u.stories, name: (u) => (u.display_name || u.username).toLowerCase() }
const JOINED_HOURS = { '24h': 24, '7d': 24 * 7, '30d': 24 * 30, '90d': 24 * 90 }

export function members(st, body = {}, q = {}) {
  const md = modes(st, q)
  const auth = md.overview !== 'noauth'
  const sort = body.sort || 'joined'
  if (!SORT_KEYS[sort]) return { status: 422, json: { detail: [{ loc: ['body', 'sort'], msg: 'Unknown sort', type: 'value_error' }] } }
  if (String(body.q || '').length > 200) return { status: 422, json: { detail: [{ loc: ['body', 'q'], msg: 'Search text is at most 200 characters', type: 'value_error' }] } }
  const order = body.order === 'asc' ? 'asc' : 'desc'
  const page = Math.max(1, Number(body.page) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(body.page_size) || 25))
  const { w, users } = people(st, md.overview, !!body.include_staff)
  const byId = Object.fromEntries(w.users.map((u) => [u.id, u]))
  const term = String(body.q || '').trim().toLowerCase()
  let list = users.filter((u) => {
    if (term && ![u.username, u.email, u.display_name, u.full_name].some((x) => String(x || '').toLowerCase().includes(term))) return false
    if (body.method && u.method !== body.method) return false
    if (body.source && (body.source === 'invited') !== !!u.invited_by) return false
    if (body.plan && u.plan.state !== body.plan) return false
    if (body.activity === 'active_7d' && !(u.last_active >= SAMPLE_NOW - 7 * D)) return false
    if (body.activity === 'quiet_30d' && u.last_active != null && u.last_active >= SAMPLE_NOW - 30 * D) return false
    if (body.stories === 'has' && !u.stories) return false
    if (body.stories === 'none' && u.stories) return false
    if (body.confirmed != null && u.confirmed !== body.confirmed) return false
    if (JOINED_HOURS[body.joined] && u.joined < SAMPLE_NOW - JOINED_HOURS[body.joined] * H) return false
    return true
  })
  const key = SORT_KEYS[sort]
  list = [...list].sort((a, b) => {
    const x = key(a), y = key(b)
    if (x == null && y == null) return b.id - a.id
    if (x == null) return 1 // NULLS LAST, either way
    if (y == null) return -1
    if (x < y) return order === 'asc' ? -1 : 1
    if (x > y) return order === 'asc' ? 1 : -1
    return b.id - a.id
  })
  const rows = list.slice((page - 1) * pageSize, page * pageSize).map((u) => {
    const inv = u.invited_by ? byId[u.invited_by] : null
    return {
      id: u.id, username: u.username, display_name: u.display_name, email: u.email, avatar_url: u.avatar_url,
      joined_at: iso(u.joined), last_sign_in_at: auth ? iso(u.last_sign_in) : null, last_active_at: iso(auth ? u.last_active : u.last_login),
      email_confirmed: auth ? u.confirmed : null, method: auth ? u.method : u.legacy ? 'legacy' : null,
      invited_by: inv ? { id: inv.id, username: inv.username, display_name: inv.display_name } : null,
      plan: { ...u.plan }, stories: u.stories, published: u.published, is_superuser: !!u.is_superuser,
    }
  })
  return { status: 200, json: { total: list.length, page, page_size: pageSize, sources: { auth }, members: rows } }
}

// ---------------------------------------------------------------- unfinished
export function unfinished(st, q = {}) {
  const md = modes(st, q)
  if (md.overview === 'noauth') return { available: false, accounts: [] }
  const { w, accounts } = people(st, md.overview, false)
  const win = resolveWindow(q.range || '7d', null, SAMPLE_NOW, w.firstCreated)
  return {
    available: true,
    accounts: accounts.filter((a) => a.created >= win.start && a.created <= win.end).sort((a, b) => b.created - a.created).slice(0, 50)
      .map((a) => ({ created_at: iso(a.created), confirmed: a.confirmed, method: a.method, email: a.email })),
  }
}

// ---------------------------------------------------------------- visitors (PostHog)
const LINKS = { posthog: 'https://us.posthog.com', vercel_analytics: 'https://vercel.com/jpwilsons-projects/ofs-sept25-frontend/analytics' }
const REFERRERS = [['t.co', 0.52], ['$direct', 0.24], ['m.facebook.com', 0.09], ['www.google.com', 0.07], ['mail.google.com', 0.04], ['duckduckgo.com', 0.02]]
// shares of the range's visitors, as PostHog names them; blank values are one "Unknown" row, last
const DEVICES = [['Mobile', 0.66], ['Desktop', 0.27], ['Tablet', 0.05], ['Unknown', 0.02]]
const SYSTEMS = [['iOS', 0.41], ['Android', 0.25], ['Mac OS X', 0.15], ['Windows', 0.12], ['Linux', 0.01], ['Unknown', 0.02]]
const COUNTRIES = [['United States', 0.71], ['Canada', 0.08], ['United Kingdom', 0.07], ['Australia', 0.04], ['Ireland', 0.03], ['Germany', 0.02], ['New Zealand', 0.01], ['Unknown', 0.01]]
const shares = (rows, total) => (total ? rows.map(([name, share]) => ({ name, visitors: Math.round(total * share) })).filter((x) => x.visitors > 0) : [])
const REF_LABEL = { 't.co': 'X (Twitter)', 'x.com': 'X (Twitter)', 'twitter.com': 'X (Twitter)', $direct: 'Direct', 'm.facebook.com': 'Facebook', 'facebook.com': 'Facebook', 'l.facebook.com': 'Facebook', 'mail.google.com': 'Gmail' }

/** Visitors in one clock hour: a quiet daily rhythm, and the post's wave. */
function hourVisitors(h, post) {
  const hourOfDay = ((h / H) % 24 + 24 - 6) % 24 // Chicago, near enough for a rhythm
  const rhythm = 0.25 + 0.75 * Math.max(0, Math.sin(((hourOfDay - 6) / 18) * Math.PI))
  const since = (h - post) / H
  const wave = since >= -0.5 ? 70 * Math.exp(-Math.max(0, since) / 5) + 6 : 0
  return Math.round((0.9 * rhythm + wave) * (0.7 + 0.6 * hash(h / H)))
}

export function visitors(st, q = {}) {
  const md = modes(st, q)
  if (md.posthog === '0' || md.posthog === 'off') return { configured: false, missing: ['POSTHOG_PERSONAL_API_KEY', 'POSTHOG_PROJECT_ID'], links: { ...LINKS } }
  if (md.posthog === 'fail') return { configured: true, ok: false, error: 'PostHog did not answer (timeout)' }
  const empty = md.overview === 'empty'
  const w = world(st)
  const win = resolveWindow(q.range || '7d', q.interval, SAMPLE_NOW, w.firstCreated)
  const series = win.buckets.map((b, i) => ({ t: win.tOf(i), partial: win.partialAt(i), visitors: 0, pageviews: 0 }))
  const from = Math.max(win.start, Date.parse('2025-11-01T00:00:00Z')) // PostHog was added in November 2025
  for (let h = Math.floor(from / H) * H; h <= SAMPLE_NOW; h += H) {
    const i = win.indexOf(Math.max(h, win.start))
    if (i < 0 || empty) continue
    const v = hourVisitors(h, w.post)
    series[i].visitors += v
    series[i].pageviews += Math.round(v * (2.2 + hash(h / H + 7) * 1.4))
  }
  // a visitor who comes back in another hour is one visitor over the range
  const sum = series.reduce((a, b) => a + b.visitors, 0)
  const total = Math.round(sum * 0.86)
  const pageviews = series.reduce((a, b) => a + b.pageviews, 0)
  const signedUp = overview(st, { ...q, include_staff: false }).signups.totals.profiles
  const referrers = total ? REFERRERS.map(([domain, share]) => ({ domain, label: REF_LABEL[domain] || domain, visitors: Math.round(total * share) })).filter((x) => x.visitors > 0) : []
  const fromX = referrers.find((x) => x.domain === 't.co')?.visitors || 0
  return {
    configured: true,
    ok: true,
    interval: win.interval,
    cached_at: iso(SAMPLE_NOW - 2 * 60e3),
    series,
    totals: { visitors: total, pageviews, landing_cta: Math.round(total * 0.11), signed_up: signedUp, landing_visitors: Math.round(total * 0.8) },
    referrers,
    utm_sources: fromX ? [{ source: 'x', visitors: Math.round(fromX * 0.14) }] : [],
    devices: shares(DEVICES, total),
    systems: shares(SYSTEMS, total),
    countries: shares(COUNTRIES, total),
  }
}

// ---------------------------------------------------------------- the Tools tab
// The classic admin routes the Tools tab calls (backend/app/api/admin.py), with the server's
// shapes, filters, sorts and refusals. What the owner changes here lasts until the sample
// is reset. ?__overview=empty (or /__fx/admin-state?overview=empty) empties the lists.
//   GET /admin/stats, /admin/users, /admin/events, /admin/feedback, /admin/demo-account,
//       /admin/settings/ai-model
//   PATCH /admin/users/{id}/superuser, /admin/events/{id}/visibility, /admin/feedback/{id}
//   PUT /admin/demo-password, /admin/settings/ai-model
export const AI_MODELS = [
  { id: 'anthropic/claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', provider: 'anthropic', vision: true },
  { id: 'anthropic/claude-sonnet-4-5-20250514', name: 'Claude Sonnet 4.5', provider: 'anthropic', vision: true },
  { id: 'openrouter/google/gemini-2.0-flash-001', name: 'Gemini 2.0 Flash', provider: 'openrouter', vision: true },
  { id: 'openrouter/google/gemini-2.5-flash-preview', name: 'Gemini 2.5 Flash', provider: 'openrouter', vision: true },
  { id: 'openrouter/meta-llama/llama-4-scout', name: 'Llama 4 Scout', provider: 'openrouter', vision: true },
  { id: 'openrouter/openai/gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openrouter', vision: true },
  { id: 'openrouter/openai/gpt-4o', name: 'GPT-4o', provider: 'openrouter', vision: true },
]
const LONG_FEEDBACK = [
  'I love the app and so does my mother, who is 84 and has never liked a single website before this one. A few things that would make it even better for us:',
  'First, when I upload more than about forty photos from my iPhone at once, the progress bar stops at 90% and sits there for a long time. It does finish in the end, but my mother thought it had broken and closed the tab, and then half of the photos were missing and she had to start again.',
  'Second, it would be lovely if the map could show the route between the places in order, like a little dotted line, because our trips are usually road trips and the order matters to us.',
  'Third, my brother-in-law signed up with Google and now cannot find where to change his name, because it shows his work email address as his name everywhere, which he finds a bit embarrassing at family events.',
  'Thank you for making something that feels like ours and not like an advertising company. We have recommended it to two other families at church already.',
].join('\n\n')
// [days ago, member key (sample.json users, 'long' for the long-named member, null for anonymous), type, status, message, extras]
const FEEDBACK = [
  [0.1, 'kate', 'bug', 'new', 'The share button on a story does nothing on my iPad. I tap it and nothing opens.', { page_url: '/event/seven-days-in-the-tetons', is_mobile: true }],
  [0.6, 'long', 'feature', 'new', LONG_FEEDBACK, { page_url: '/create?from=photos' }],
  [1.4, null, 'general', 'new', 'Is there a way to print a story as a little book? My grandmother does not use a computer and would love a paper copy.', { page_url: '/' }],
  [3, 'tom', 'bug', 'in_progress', 'Videos longer than a minute show a black square in the feed until you open the story.', { page_url: '/feed', is_mobile: true, attachment_url: '__ORIGIN__/__fx/ph/feedback-black-square-3.png', admin_notes: 'Seen on iOS 18 only. The poster frame is not made for long videos.' }],
  [5, 'priya', 'feature', 'in_progress', 'Could followers get an email when I add photos to an old story, not only for new ones?', { page_url: '/settings' }],
  [9, 'ruth', 'general', 'in_progress', 'Thank you for this. Our whole family is on it now, all eleven of us.', { admin_reply: 'Thank you, Ruth! That made our week.', admin_reply_at: 8 }],
  [14, 'joe', 'bug', 'resolved', 'I signed up twice by mistake and now I have two accounts.', { admin_notes: 'Merged by hand.', admin_reply: 'All sorted: your stories are on the account you sign in to with Google.', admin_reply_at: 13 }],
  [21, 'deb', 'feature', 'resolved', 'Dark mode please! I read stories in bed.', { admin_reply: 'It is here: Settings, then Light or dark.', admin_reply_at: 2 }],
  [30, 'maya', 'bug', 'resolved', 'The calendar view showed my birthday story a day early.', { page_url: '/feed?view=calendar' }],
  [42, 'sam', 'general', 'resolved', 'Love the new map.', {}],
  [55, 'leo', 'bug', 'resolved', 'Could not crop my profile photo on Android.', { is_mobile: true }],
  [70, null, 'feature', 'resolved', 'Please add Spanish. My parents read Spanish better than English.', {}],
  [88, 'finn', 'general', 'resolved', 'How do I leave a group?', {}],
  [120, 'ivy', 'bug', 'resolved', 'Typo on the pricing page: "familys".', { page_url: '/pricing' }],
]
// the stories beyond the sample's eleven: a long draft, one hidden, one more published
const MORE_STORIES = [
  { id: 120, title: 'The summer we drove the whole length of Route 66 with three kids, two grandparents and a dog who hated the car', slug: 'the-summer-we-drove-route-66', author: 'long', privacy_level: 'private', is_published: false, is_deleted: false, start_date: '2026-07-01T09:00:00', created_at: '2026-11-25T21:10:00Z', photos: 64, videos: 3, reactions: 0, comments: 0 },
  { id: 121, title: 'Test story please ignore', slug: 'test-story-please-ignore', author: 'deb', privacy_level: 'public', is_published: true, is_deleted: true, start_date: '2026-10-02T12:00:00', created_at: '2026-10-02T12:05:00Z', photos: 1, videos: 0, reactions: 0, comments: 0 },
  { id: 122, title: 'Saturday parkrun in the snow', slug: 'saturday-parkrun-in-the-snow', author: 'priya', privacy_level: 'followers', is_published: true, is_deleted: false, start_date: '2026-11-21T08:00:00', created_at: '2026-11-21T13:00:00Z', photos: 9, videos: 1, reactions: 14, comments: 5 },
]

const pageArgs = (q, max = 100) => ({ skip: Math.max(0, Number(q.skip) || 0), limit: Math.min(max, Math.max(1, Number(q.limit) || 50)) })
const ilike = (term, ...xs) => xs.some((x) => String(x || '').toLowerCase().includes(term))
/** Postgres order: NULLs first when descending, last when ascending (the server sets neither). */
function pgSort(list, key, order) {
  const dir = order === 'asc' ? 1 : -1
  return [...list].sort((a, b) => {
    const x = key(a), y = key(b)
    if (x == null && y == null) return 0
    if (x == null) return order === 'asc' ? 1 : -1
    if (y == null) return order === 'asc' ? -1 : 1
    return x < y ? -dir : x > y ? dir : 0
  })
}
const viewerId = (st) => st.db.users[st.viewer]?.id
const isEmpty = (st, q) => modes(st, q).overview === 'empty'

/** Every member as GET /admin/users sends them (staff included), with the owner's changes. */
function adminUsers(st) {
  const w = world(st)
  const sup = (st.adminSuper ||= {})
  return w.users.map((u) => {
    const own = st.db.list.filter((e) => e.author_username === u.username).map((e) => Date.parse(e.start_date))
    let first = own.length ? Math.min(...own) : null
    let last = own.length ? Math.max(...own) : null
    if (!own.length && u.stories) {
      first = u.joined + (2 + hash(u.id) * 20) * D
      last = u.stories > 1 ? Math.min(SAMPLE_NOW - D, first + (10 + hash(u.id + 1) * 120) * D) : first
    }
    const superuser = sup[u.id] ?? (!!u.is_superuser || u.id === viewerId(st))
    return {
      id: u.id, username: u.username, email: u.email, display_name: u.display_name, full_name: u.full_name,
      subscription_tier: u.plan.tier, subscription_status: u.plan.status, is_superuser: superuser, is_active: true,
      created_at: iso(u.joined), last_login: iso(u.last_login),
      event_count: u.stories, earliest_event: first == null ? null : iso(first), latest_event: last == null ? null : iso(last),
    }
  })
}

function listUsers(st, q) {
  const { skip, limit } = pageArgs(q)
  const term = String(q.search || '').trim().toLowerCase()
  let list = isEmpty(st, q) ? [] : adminUsers(st)
  if (term) list = list.filter((u) => ilike(term, u.username, u.email, u.full_name, u.display_name))
  const sortBy = ['username', 'email', 'created_at', 'subscription_tier', 'last_login'].includes(q.sort_by) ? q.sort_by : 'created_at'
  list = pgSort(list, (u) => (u[sortBy] == null ? null : String(u[sortBy]).toLowerCase()), q.sort_order === 'asc' ? 'asc' : 'desc')
  return { users: list.slice(skip, skip + limit), total: list.length, skip, limit }
}

function allStories(st) {
  const hidden = (st.adminHidden ||= {})
  const w = world(st)
  const byName = Object.fromEntries(w.users.map((u) => [u.username, u]))
  const longName = 'maxfitzgeraldmontgomery'
  const base = st.db.list.map((e) => {
    const media = st.db.details[e.slug]?.event_images || st.db.details[e.id]?.event_images || []
    return {
      id: e.id, title: e.title, slug: e.slug, author_id: e.author_id, creator_username: e.author_username, privacy_level: e.privacy_level,
      is_published: e.is_published !== false, is_deleted: false, view_count: e.view_count || 0, event_date: e.start_date, created_at: e.created_at,
      photo_count: media.filter((m) => (m.media_type || 'image') === 'image').length || 6 + (e.id % 9), video_count: media.filter((m) => m.media_type === 'video').length,
      comment_count: e.comment_count || 0, reaction_count: e.like_count || 0,
    }
  })
  const more = MORE_STORIES.map((x) => {
    const username = x.author === 'long' ? longName : x.author
    return {
      id: x.id, title: x.title, slug: x.slug, author_id: byName[username]?.id ?? null, creator_username: username, privacy_level: x.privacy_level,
      is_published: x.is_published, is_deleted: x.is_deleted, view_count: x.is_published ? 40 + x.id : 0, event_date: x.start_date, created_at: x.created_at,
      photo_count: x.photos, video_count: x.videos, comment_count: x.comments, reaction_count: x.reactions,
    }
  })
  return [...base, ...more].map((e) => (hidden[e.id] == null ? e : { ...e, is_deleted: hidden[e.id] }))
}

function listStories(st, q) {
  const { skip, limit } = pageArgs(q)
  let list = isEmpty(st, q) ? [] : allStories(st)
  if (!truthy(q.include_deleted)) list = list.filter((e) => !e.is_deleted)
  if (q.status_filter === 'published') list = list.filter((e) => e.is_published)
  else if (q.status_filter === 'draft') list = list.filter((e) => !e.is_published)
  const term = String(q.search || '').trim().toLowerCase()
  if (term) list = list.filter((e) => ilike(term, e.title, e.slug))
  const col = { title: (e) => e.title.toLowerCase(), created_at: (e) => e.created_at, start_date: (e) => e.event_date, is_published: (e) => (e.is_published ? 1 : 0) }
  list = pgSort(list, col[q.sort_by] || col.created_at, q.sort_order === 'asc' ? 'asc' : 'desc')
  return { events: list.slice(skip, skip + limit), total: list.length, skip, limit }
}

function feedbackRows(st) {
  if (st.adminFeedback) return st.adminFeedback
  const w = world(st)
  const longOne = w.users.find((u) => u.username === 'maxfitzgeraldmontgomery')
  st.adminFeedback = FEEDBACK.map(([daysAgo, key, type, status, message, x], i) => {
    const u = key === 'long' ? longOne : key ? st.db.users[key] : null
    return {
      id: 400 + FEEDBACK.length - i, user_id: u?.id ?? null, username: u?.username ?? null, display_name: u ? u.display_name || u.full_name : null, email: u?.email ?? null,
      feedback_type: type, message, page_url: x.page_url ?? null, status, admin_notes: x.admin_notes ?? null, admin_reply: x.admin_reply ?? null,
      admin_reply_at: x.admin_reply_at == null ? null : iso(SAMPLE_NOW - x.admin_reply_at * D), is_mobile: !!x.is_mobile, attachment_url: x.attachment_url ?? null,
      created_at: iso(SAMPLE_NOW - daysAgo * D),
    }
  })
  return st.adminFeedback
}

function listFeedback(st, q) {
  const { skip, limit } = pageArgs(q)
  let list = isEmpty(st, q) ? [] : feedbackRows(st)
  if (q.status_filter) list = list.filter((f) => f.status === q.status_filter)
  list = [...list].sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  return { feedback: list.slice(skip, skip + limit), total: list.length, skip, limit }
}

/** The Tools tab's routes; undefined for anything else. */
export function tools(req, st, ok = (json) => ({ status: 200, json }), later = (r) => r) {
  const { method: m, path: p, query: q = {}, body } = req
  const no = (status, detail) => later({ status, json: { detail } })
  let r
  if (m === 'GET' && p === '/admin/stats') {
    const users = isEmpty(st, q) ? [] : adminUsers(st)
    const stories = isEmpty(st, q) ? [] : allStories(st).filter((e) => !e.is_deleted)
    const fb = isEmpty(st, q) ? [] : feedbackRows(st)
    return later(ok({
      total_users: users.length, total_events: stories.length, published_events: stories.filter((e) => e.is_published).length,
      total_feedback: fb.length, new_feedback: fb.filter((f) => f.status === 'new').length,
      premium_users: users.filter((u) => ['premium', 'family'].includes(u.subscription_tier)).length, superusers: users.filter((u) => u.is_superuser).length,
    }))
  }
  if (m === 'GET' && p === '/admin/users') return later(ok(listUsers(st, q)))
  if (m === 'PATCH' && (r = /^\/admin\/users\/(\d+)\/superuser$/.exec(p))) {
    const u = adminUsers(st).find((x) => x.id === Number(r[1]))
    if (!u) return no(404, 'User not found')
    if (u.id === viewerId(st) && !body?.is_superuser) return no(400, 'Cannot remove your own superuser status')
    st.adminSuper[u.id] = !!body?.is_superuser
    return later(ok({ message: `User ${u.username} superuser status: ${!!body?.is_superuser}` }))
  }
  if (m === 'GET' && p === '/admin/events') return later(ok(listStories(st, q)))
  if (m === 'PATCH' && (r = /^\/admin\/events\/(\d+)\/visibility$/.exec(p))) {
    const e = allStories(st).find((x) => x.id === Number(r[1]))
    if (!e) return no(404, 'Event not found')
    st.adminHidden[e.id] = !e.is_deleted
    return later(ok({ message: `Event '${e.title}' ${e.is_deleted ? 'restored' : 'hidden'}`, is_deleted: !e.is_deleted }))
  }
  if (m === 'GET' && p === '/admin/feedback') return later(ok(listFeedback(st, q)))
  if (m === 'PATCH' && (r = /^\/admin\/feedback\/(\d+)$/.exec(p))) {
    const f = feedbackRows(st).find((x) => x.id === Number(r[1]))
    if (!f) return no(404, 'Feedback not found')
    if (body?.status != null) f.status = body.status
    if (body?.admin_notes != null) f.admin_notes = body.admin_notes
    if (body?.admin_reply != null) {
      f.admin_reply = body.admin_reply
      f.admin_reply_at = iso(SAMPLE_NOW)
    }
    return later(ok({ message: 'Feedback updated', id: f.id, status: f.status }))
  }
  if (m === 'GET' && p === '/admin/demo-account') return later(ok({ configured: true, username: 'demo', email: 'demo@example.test', updated_at: st.adminDemoAt || '2026-11-02T15:00:00' }))
  if (m === 'PUT' && p === '/admin/demo-password') {
    // the password itself is never kept or logged, here or on the server
    if (String(body?.password ?? '').length < 4) return no(400, 'Password must be at least 4 characters')
    st.adminDemoAt = new Date(SAMPLE_NOW).toISOString().slice(0, 19)
    return later(ok({ message: 'Demo password updated successfully' }))
  }
  if (m === 'GET' && p === '/admin/settings/ai-model') return later(ok({ current_model: (st.adminAiModel ||= AI_MODELS[0].id), available_models: AI_MODELS, has_openrouter_key: false }))
  if (m === 'PUT' && p === '/admin/settings/ai-model') {
    const model = AI_MODELS.find((x) => x.id === body?.model_id)
    if (!model) return no(400, 'Invalid model ID')
    if (model.provider === 'openrouter') return no(400, 'OpenRouter API key not configured. Set OPENROUTER_API_KEY in environment.')
    st.adminAiModel = model.id
    return later(ok({ message: `AI model updated to ${model.name}`, current_model: model.id }))
  }
  return undefined
}

// ---------------------------------------------------------------- the router
export function answer(req, st, h) {
  const { method: m, path: p, query: q = {}, body } = req
  if (!p.startsWith('/admin/')) return undefined
  const ok = h?.ok || ((json) => ({ status: 200, json }))
  const later = (r) => {
    const ms = modes(st, q).delay
    return ms ? new Promise((res) => setTimeout(() => res(r), ms)) : r
  }
  if (p.startsWith('/admin/analytics/')) {
    const mode = modes(st, q).overview
    if (mode === '404') return later({ status: 404, json: { detail: 'Not Found' } })
    if (mode === 'error' && p.endsWith('/overview')) return later({ status: 500, json: { detail: 'Could not load the numbers.' } })
    if (m === 'GET' && p === '/admin/analytics/overview') return later(ok(overview(st, q)))
    if (m === 'POST' && p === '/admin/analytics/members') return later(members(st, body || {}, q))
    if (m === 'GET' && p === '/admin/analytics/unfinished') return later(ok(unfinished(st, q)))
    if (m === 'GET' && p === '/admin/analytics/visitors') return later(ok(visitors(st, q)))
    return undefined
  }
  return tools(req, st, ok, later)
}

/** /__fx/admin-posthog?on=0|1|fail and /__fx/admin-state?overview=…&delay=…  (optional &next=/admin) */
export function fixturePage(req, st) {
  const { path, query = {} } = req
  if (path !== '/__fx/admin-posthog' && path !== '/__fx/admin-state') return null
  const m = (st.adminMode ||= { posthog: '1', overview: 'ok', delay: 0 })
  if (path === '/__fx/admin-posthog') m.posthog = ['0', '1', 'fail'].includes(query.on) ? query.on : '1'
  else {
    if (query.overview) m.overview = ['ok', '404', 'error', 'noauth', 'sessions', 'empty'].includes(query.overview) ? query.overview : 'ok'
    if (query.delay != null) m.delay = Math.min(30000, Math.max(0, Number(query.delay) || 0))
  }
  if (query.next && /^\/[^/]/.test(query.next)) return { redirect: query.next }
  const text = `PostHog: ${m.posthog === '0' ? 'not set up' : m.posthog === 'fail' ? 'failing' : 'set up'} · overview: ${m.overview} · delay: ${m.delay} ms`
  return { html: `<!doctype html><meta charset="utf-8"><title>Admin sample</title><p style="font:16px system-ui;padding:24px">${text}. <a href="/admin">Open the admin page</a></p>` }
}
