// Activity on the member's own stories (round 3, plan B "B13"; the activity contract):
// comments, replies, likes, photo comments, photo likes and new followers.
//
//   GET /users/me/activity?limit=40&before=<ISO>  -> {items: [...], has_more}
//
//   useActivity(userId) -> {items, hasMore, loading, error, missing, reload,
//                           more(), moreBusy, moreError}
//     missing: the server answered 404, so it is older than this page. The page then shows
//              no section and no error.
//     more():  asks again with before = the oldest item's `at`, while hasMore.
//   groupActivity(items) -> rows, newest first:
//     [{key, kind, at (ms), items, actors, event, comment, imageIds}]
//     Likes on one story on one day (the member's own day) are one row; so are photo likes.
//     Every other item is its own row.
//   atOf(item) -> ms | null
import { useCallback, useEffect, useRef, useState } from 'react'
import { apiFetch } from '../lib/http.js'

export const LIMIT = 40
export const KINDS = ['comment', 'reply', 'like', 'photo_comment', 'photo_like', 'follow']
const GROUPED = new Set(['like', 'photo_like'])

/** When it happened (ms). The contract sends UTC ending in Z; a naive time is read as UTC. */
export function atOf(item) {
  const raw = item?.at
  if (!raw) return null
  const s = String(raw)
  const t = Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s.replace(' ', 'T')}Z`)
  return Number.isFinite(t) ? t : null
}

/** Only items this page knows how to say: a known kind, a time, an actor, and a story unless a follow. */
const usable = (items) =>
  (Array.isArray(items) ? items : []).filter(
    (it) => it && KINDS.includes(it.kind) && atOf(it) != null && it.actor && (it.kind === 'follow' || it.event),
  )

const dayOf = (t) => {
  const d = new Date(t)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

export function groupActivity(items) {
  const rows = []
  const groups = new Map()
  for (const it of [...usable(items)].sort((a, b) => atOf(b) - atOf(a))) {
    const t = atOf(it)
    const key = GROUPED.has(it.kind) ? `${it.kind}:${it.event.id}:${dayOf(t)}` : it.id
    const row = groups.get(key)
    if (row) {
      row.items.push(it)
      if (!row.actors.some((a) => a.id === it.actor.id)) row.actors.push(it.actor)
      if (it.image_id != null && !row.imageIds.includes(it.image_id)) row.imageIds.push(it.image_id)
      continue
    }
    const next = {
      key,
      kind: it.kind,
      at: t,
      items: [it],
      actors: [it.actor],
      event: it.event || null,
      comment: it.comment || null,
      imageIds: it.image_id != null ? [it.image_id] : [],
    }
    groups.set(key, next)
    rows.push(next)
  }
  return rows
}

export function useActivity(userId) {
  const [s, setS] = useState({ items: [], hasMore: false, loading: true, error: null, missing: false })
  const [moreState, setMoreState] = useState({ busy: false, error: null })
  const [nonce, setNonce] = useState(0)
  const busy = useRef(false)

  useEffect(() => {
    if (userId == null) return undefined
    let live = true
    setS((x) => ({ ...x, loading: true, error: null }))
    setMoreState({ busy: false, error: null })
    apiFetch('/users/me/activity', { query: { limit: LIMIT } }).then(
      (r) => live && setS({ items: usable(r?.items), hasMore: !!r?.has_more, loading: false, error: null, missing: false }),
      (e) => {
        if (!live) return
        // 404: a server older than this page; the section simply is not there
        const missing = e?.status === 404
        setS({ items: [], hasMore: false, loading: false, error: missing ? null : e, missing })
      },
    )
    return () => {
      live = false
    }
  }, [userId, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  const oldest = s.items.length ? s.items.reduce((a, b) => (atOf(b) < atOf(a) ? b : a)) : null
  const more = useCallback(async () => {
    if (busy.current || !oldest) return
    busy.current = true
    setMoreState({ busy: true, error: null })
    try {
      const r = await apiFetch('/users/me/activity', { query: { limit: LIMIT, before: oldest.at } })
      setS((x) => {
        const have = new Set(x.items.map((i) => i.id))
        return { ...x, items: [...x.items, ...usable(r?.items).filter((i) => !have.has(i.id))], hasMore: !!r?.has_more }
      })
      setMoreState({ busy: false, error: null })
    } catch (e) {
      setMoreState({ busy: false, error: e })
    } finally {
      busy.current = false
    }
  }, [oldest])

  return { ...s, reload, more, moreBusy: moreState.busy, moreError: moreState.error }
}
