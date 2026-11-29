// What needs the member, and what they sent (Notifications, round 1, plan B "B2").
// The same routes the classic pages/Notifications.jsx calls, with two rules for a database
// that allows few connections:
//   - a list is fetched only when GET /users/me/notification-counts says it has something
//     (follow requests, tag requests, tag claims; follow requests from muted people count in
//     follow_requests_muted, never in the total, and are listed after the rest with
//     muted: true, as the follow contract of 29 November 2026 says). The two lists that count leaves out (tag
//     links and family-tree requests) are always fetched;
//   - at most POOL requests at a time, and "Requests you sent" only when it is opened.
//
//   useRequests(userId) -> {follow, tags, family, loading, reload, act}
//     each group: {list, error}; tags.list holds {kind: 'tag'|'claim'|'link', ...the row}
//     act(kind, row, yes) -> Promise: accept or decline one request (throws on failure)
//   useSent(open) -> {list, error, loading, reload, withdraw(row)}
import { useCallback, useEffect, useState } from 'react'
import { apiFetch } from '../lib/http.js'

const POOL = 2

/** Runs async jobs, POOL at a time; each settles to {ok, value|error}. */
async function pooled(jobs) {
  const out = new Array(jobs.length)
  let next = 0
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++
      try {
        out[i] = { ok: true, value: await jobs[i]() }
      } catch (error) {
        out[i] = { ok: false, error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(POOL, jobs.length) }, worker))
  return out
}

const list = (path) => () => apiFetch(path).then((x) => (Array.isArray(x) ? x : []))
const none = () => Promise.resolve([])
const pending = (rows) => rows.filter((r) => !r.status || r.status === 'pending')
const EMPTY = { list: [], error: null }

export function useRequests(userId) {
  const [s, setS] = useState({ follow: EMPTY, tags: EMPTY, family: EMPTY, loading: true })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (userId == null) return undefined
    let live = true
    setS((x) => ({ ...x, loading: true }))
    ;(async () => {
      let counts = null
      let countsError = null
      try {
        counts = await apiFetch('/users/me/notification-counts')
      } catch (e) {
        countsError = e
      }
      const c = counts || {}
      const [follow, tags, claims, links, family] = await pooled([
        countsError ? () => Promise.reject(countsError) : (c.follow_requests || 0) + (c.follow_requests_muted || 0) > 0 ? list('/users/me/follow-requests') : none,
        countsError ? () => Promise.reject(countsError) : c.tag_requests > 0 ? list('/me/tag-requests') : none,
        countsError ? () => Promise.reject(countsError) : c.profile_claims > 0 ? list('/me/tag-profile-claims') : none,
        list('/me/tag-profile-relationship-requests'),
        list('/relationships/pending'),
      ])
      if (!live) return
      const tagError = [tags, claims, links].find((r) => !r.ok)?.error || null
      setS({
        loading: false,
        follow: follow.ok ? { list: follow.value, error: null } : { list: [], error: follow.error },
        tags: tagError
          ? { list: [], error: tagError }
          : {
              list: [
                ...pending(tags.value).map((r) => ({ kind: 'tag', ...r })),
                ...pending(claims.value).map((r) => ({ kind: 'claim', ...r })),
                ...pending(links.value).map((r) => ({ kind: 'link', ...r })),
              ],
              error: null,
            },
        family: family.ok ? { list: family.value, error: null } : { list: [], error: family.error },
      })
    })()
    return () => {
      live = false
    }
  }, [userId, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])

  // the server's routes for a yes and a no, by kind
  const act = useCallback(async (kind, row, yes) => {
    const path = {
      follow: `/users/me/follow-requests/${row.request_id}/${yes ? 'accept' : 'reject'}`,
      tag: `/me/tag-requests/${row.id}/${yes ? 'accept' : 'reject'}`,
      claim: `/me/tag-profile-claims/${row.id}/${yes ? 'approve' : 'reject'}`,
      link: `/me/tag-profile-relationship-requests/${row.id}/${yes ? 'approve' : 'reject'}`,
    }[kind]
    await apiFetch(path, { method: 'POST' })
  }, [])

  return { ...s, reload, act }
}

/** The requests the member sent and nobody has answered yet; fetched the first time it opens. */
export function useSent(open) {
  const [s, setS] = useState({ list: [], error: null, loading: false, fetchedFor: -1 })
  const [nonce, setNonce] = useState(0)
  const due = open && s.fetchedFor !== nonce
  useEffect(() => {
    if (!due) return undefined
    let live = true
    setS((x) => ({ ...x, loading: true, error: null }))
    pooled([
      list('/users/me/follow-requests/sent'),
      list('/me/tag-requests/sent'),
      list('/me/tag-profile-claims/sent'),
      list('/me/tag-profile-relationship-requests/sent'),
    ]).then(([follow, tags, claims, links]) => {
      if (!live) return
      const bad = [follow, tags, claims, links].find((r) => !r.ok)
      if (bad) return setS({ list: [], error: bad.error, loading: false, fetchedFor: nonce })
      setS({
        loading: false,
        fetchedFor: nonce,
        error: null,
        list: [
          ...follow.value.map((r) => ({ kind: 'follow', ...r })),
          ...pending(tags.value).map((r) => ({ kind: 'tag', ...r })),
          ...pending(claims.value).map((r) => ({ kind: 'claim', ...r })),
          ...pending(links.value).map((r) => ({ kind: 'link', ...r })),
        ],
      })
    })
    return () => {
      live = false
    }
  }, [due, nonce])

  const reload = useCallback(() => setNonce((n) => n + 1), [])
  /** Withdraws a follow request you sent (DELETE /users/{username}/follow, as the classic page). */
  const withdraw = useCallback(async (row) => {
    await apiFetch(`/users/${encodeURIComponent(row.username)}/follow`, { method: 'DELETE' })
    setS((x) => ({ ...x, list: x.list.filter((r) => !(r.kind === 'follow' && r.username === row.username)) }))
  }, [])

  return { ...s, loaded: s.fetchedFor === nonce, reload, withdraw }
}
