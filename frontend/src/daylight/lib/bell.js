// The bell's badge and what the member has seen (the Notifications batch, round 1, plan B
// "B2"; round 3 "B13" adds activity; PLAN.md decision 5). The Shell reads the badge only
// through useBell().
//
//   useBell() -> {count, requests, stories, activity}
//     requests: GET /users/me/notification-counts .total
//     activity: the same answer's .activity, asked with activity_since = the seen time below:
//               comments, replies, likes and new followers on the member's own stories. An
//               older server leaves the field out and it counts 0.
//     stories:  stories from people the member follows, posted since they last opened
//               Notifications, counted only from a story list some page has already loaded
//               (noteStories). The bell never fetches the feed itself: most pages do not load
//               it, and the database allows few connections.
//     The counts are asked every 30s while signed in, paused while the tab is hidden: this
//     poll replaces data.js useNotificationCounts() for the bell (one request, not two).
//   refreshBell()                      asks the counts once now (after a mute or a block)
//   readSeen(userId) -> ms | null      markSeen(userId)      localStorage['ofs.seen.<userId>']
//   seenSince(userId, now) -> ms       the seen time, or FIRST_LOOK_DAYS ago if never opened
//   noteStories(events, following)     a page that holds the feed passes it here
//   newStories(events, {seenAt, following, me, now}) -> the ones that count as new
//   postedAt(event) -> ms | null       the server's created_at (naive means UTC)
//
// Seen-state lives on this device only (PLAN.md decision 6 cuts syncing it). Before the
// member has ever opened Notifications here, "new" means posted in the last FIRST_LOOK_DAYS.
// Opening Notifications marks stories and activity seen alike.
import { useEffect, useSyncExternalStore } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { apiFetch } from './http.js'

export const FIRST_LOOK_DAYS = 14
const DAY = 86400000
const seenKey = (userId) => `ofs.seen.${userId}`

// one tiny store for the seen times, the stories a page has noted and the polled counts
// (counts.for: whose they are, so another account's never show)
let state = { seen: {}, events: [], following: null, counts: { for: null, total: 0, activity: undefined } }
const subs = new Set()
const set = (patch) => {
  state = { ...state, ...patch }
  subs.forEach((f) => f())
}
const subscribe = (f) => {
  subs.add(f)
  return () => subs.delete(f)
}
const get = () => state

/** When this member last opened Notifications on this device (ms), or null. */
export function readSeen(userId) {
  if (userId == null) return null
  if (state.seen[userId] !== undefined) return state.seen[userId]
  let v = null
  try {
    const raw = localStorage.getItem(seenKey(userId))
    const t = raw ? Date.parse(raw) : NaN
    v = Number.isFinite(t) ? t : null
  } catch {
    /* private mode or blocked storage: nothing seen yet */
  }
  state.seen[userId] = v
  return v
}

/** Opening Notifications: everything up to now has been seen. */
export function markSeen(userId, at = Date.now()) {
  if (userId == null) return
  try {
    localStorage.setItem(seenKey(userId), new Date(at).toISOString())
  } catch {
    /* kept for this visit only */
  }
  // what was new is now seen: the activity count drops at once, the next poll confirms it
  const c = state.counts
  set({ seen: { ...state.seen, [userId]: at }, ...(c.for === userId && c.activity ? { counts: { ...c, activity: 0 } } : {}) })
}

/** The time "new" is measured from: the last visit, or FIRST_LOOK_DAYS ago before the first. */
export function seenSince(userId, now = Date.now()) {
  return readSeen(userId) ?? now - FIRST_LOOK_DAYS * DAY
}

/**
 * A page that has the story list loaded passes it here, with the people the member follows
 * ([{username}] from usePeople), so the bell can count new stories without fetching.
 */
export function noteStories(events, following) {
  if (!Array.isArray(events)) return
  const patch = {}
  if (events !== state.events && events.length) patch.events = events
  if (Array.isArray(following) && following !== state.following) patch.following = following
  if (Object.keys(patch).length) set(patch)
}

/** When the story was posted (ms). The server sends created_at in UTC, often without a Z. */
export function postedAt(e) {
  const raw = e?.created_at
  if (!raw) return null
  const s = String(raw)
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`)
  return Number.isFinite(t) ? t : null
}

/** The stories that count as new: by someone the member follows, posted after seenAt. */
export function newStories(events, { seenAt, following, me, now = Date.now() }) {
  const follows = new Set((following || []).map((f) => f.username))
  const since = seenAt ?? now - FIRST_LOOK_DAYS * DAY
  return (events || []).filter((e) => {
    if (!e || e.author_username === me || !follows.has(e.author_username)) return false
    const t = postedAt(e)
    return t != null && t > since
  })
}

// ---------------------------------------------------------------- the counts poll
let pollFor = null
let pollers = 0
let timer = null
async function pollCounts() {
  if (typeof document !== 'undefined' && document.hidden) return
  const owner = pollFor
  if (owner == null) return
  try {
    const res = await apiFetch('/users/me/notification-counts', { query: { activity_since: new Date(seenSince(owner)).toISOString() } })
    if (owner !== pollFor) return
    const activity = typeof res?.activity === 'number' ? res.activity : undefined
    set({ counts: { for: owner, total: res?.total || 0, activity } })
  } catch {
    /* keep the last value */
  }
}
const onVisible = () => !document.hidden && pollCounts()

/** Ask the counts once now, after a change that moves them (a mute, a block). Not a poll. */
export function refreshBell() {
  return pollCounts()
}

function useCounts(userId) {
  useEffect(() => {
    if (userId == null) return undefined
    pollFor = userId
    if (pollers++ === 0) {
      pollCounts()
      timer = setInterval(pollCounts, 30000)
      document.addEventListener('visibilitychange', onVisible)
    }
    return () => {
      if (--pollers === 0) {
        clearInterval(timer)
        document.removeEventListener('visibilitychange', onVisible)
      }
    }
  }, [userId])
}

export function useBell() {
  const { user } = useAuth() || {}
  useCounts(user?.id)
  const s = useSyncExternalStore(subscribe, get, get)
  const mine = user?.id != null && s.counts.for === user.id
  const requests = mine ? s.counts.total : 0
  const activity = mine ? s.counts.activity || 0 : 0
  const stories = user?.id != null && s.events.length && s.following
    ? newStories(s.events, { seenAt: readSeen(user.id), following: s.following, me: user.username }).length
    : 0
  return { count: requests + stories + activity, requests, stories, activity }
}
