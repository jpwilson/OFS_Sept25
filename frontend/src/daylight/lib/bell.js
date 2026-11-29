// The bell's badge and what the member has seen (the Notifications batch, round 1, plan B
// "B2"; PLAN.md decision 5). The Shell reads the badge only through useBell().
//
//   useBell() -> {count, requests, stories}
//     requests: GET /users/me/notification-counts .total (the 30s poll in data.js)
//     stories:  stories from people the member follows, posted since they last opened
//               Notifications, counted only from a story list some page has already loaded
//               (noteStories). The bell never fetches the feed itself: most pages do not load
//               it, and the database allows few connections.
//   readSeen(userId) -> ms | null      markSeen(userId)      localStorage['ofs.seen.<userId>']
//   noteStories(events, following)     a page that holds the feed passes it here
//   newStories(events, {seenAt, following, me, now}) -> the ones that count as new
//   postedAt(event) -> ms | null       the server's created_at (naive means UTC)
//
// Seen-state lives on this device only (PLAN.md decision 6 cuts syncing it). Before the
// member has ever opened Notifications here, "new" means posted in the last FIRST_LOOK_DAYS.
//
// Activity (comments, likes, new followers) is round 3: GET /users/me/activity and
// notification-counts?activity_since=<seen> (plan A section 4). It adds a third term to
// count here, from the same seen time; nothing counts it yet.
import { useSyncExternalStore } from 'react'
import { useAuth } from '../../context/AuthContext.jsx'
import { useNotificationCounts } from './data.js'

export const FIRST_LOOK_DAYS = 14
const DAY = 86400000
const seenKey = (userId) => `ofs.seen.${userId}`

// one tiny store for both the seen times and the stories a page has noted
let state = { seen: {}, events: [], following: null }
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
  set({ seen: { ...state.seen, [userId]: at } })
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

export function useBell() {
  const counts = useNotificationCounts()
  const { user } = useAuth() || {}
  const s = useSyncExternalStore(subscribe, get, get)
  const requests = counts.total || 0
  const stories = user?.id != null && s.events.length && s.following
    ? newStories(s.events, { seenAt: readSeen(user.id), following: s.following, me: user.username }).length
    : 0
  return { count: requests + stories, requests, stories }
}
