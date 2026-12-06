// The parts the Tools tab's lists share (owner: ADMIN): a list's load with its rows kept
// editable, the loading / failed / empty states, paging, and the confirmation dialog.
import { useEffect, useRef, useState } from 'react'
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { EmptyState } from '../ui/EmptyState.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { cx } from '../ui/cx.js'
import { LoadError } from '../account/LoadError.jsx'
import { num, useResource } from './api.js'
import { pageLine } from './query.js'
import s from './AdminPage.module.css'
import t from './Tools.module.css'

/**
 * useList(key, load, pick) -> {r, rows, total, retry, patch(id, fields)}
 * load(signal) runs when `key` changes or on retry; pick(data) -> the rows. `rows` follow
 * each answer and take local changes (a status set, a story hidden) until the next one.
 */
export function useList(key, load, pick) {
  const [retries, setRetries] = useState(0)
  const r = useResource(`${key}|${retries}`, load)
  const [rows, setRows] = useState(null)
  useEffect(() => {
    if (r.data) setRows(pick(r.data))
    else if (r.error) setRows(null)
  }, [r.data, r.error])
  const patch = (id, fields) => setRows((xs) => xs && xs.map((x) => (x.id === id ? { ...x, ...fields } : x)))
  return { r, rows, total: r.data?.total ?? null, retry: () => setRetries((n) => n + 1), patch }
}

/**
 * <ListState list={useList(...)} what="Feedback" empty={{title, body, action}} rows={3}>{rows}</ListState>
 * Failed: an error with Try again (never an empty list). Loading the first time: skeleton
 * rows. Nothing: the empty state. Otherwise the rows, dimmed while the next page loads.
 */
export function ListState({ list, what, empty, skeletonRows = 3, children, ui }) {
  const { r, rows } = list
  if (r.error) {
    const body = r.error.status === 0 ? r.error.message : r.error.status === 403 ? 'Only admins can see this. Sign in with the site owner’s account.' : 'Something went wrong on our side or with the connection. Try again in a moment.'
    return <LoadError title={`${what} did not load.`} body={body} onRetry={list.retry} retrying={r.loading} as="h3" className={t.state} />
  }
  if (!rows) {
    return (
      <Loading label={`Loading ${what.toLowerCase()}`} className={t.skeletons}>
        {Array.from({ length: skeletonRows }, (_, i) => <Skeleton key={i} h={76} r={14} />)}
      </Loading>
    )
  }
  if (!rows.length) return <EmptyState icon={empty.icon || 'search'} as="h3" title={empty.title} body={empty.body} action={empty.action} className={t.state} />
  return (
    <div className={cx(r.loading && s.stale)} aria-busy={r.loading || undefined} data-ui={ui}>
      {children}
    </div>
  )
}

/** Previous and Next under a list, with "21–40 of 135". Nothing when it fits on one page. */
export function Pager({ page, pageSize, total, onPage }) {
  if (!total || total <= pageSize) return null
  return (
    <nav className={cx(s.pager, t.pager)} aria-label="Pages">
      <span className={s.pageLine}>{pageLine(page, pageSize, total)}</span>
      <span className={s.pageButtons}>
        <Button variant="ghost" size="sm" icon="chevron-left" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
        <Button variant="ghost" size="sm" iconAfter="chevron-right" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>Next</Button>
      </span>
    </nav>
  )
}

/** "14 in all" over a list, read out when it changes. */
export function CountLine({ children }) {
  return <p className={cx(s.countLine, t.countLine)} aria-live="polite">{children || ' '}</p>
}
export const countOf = (n, one, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`

/**
 * <Confirm open title body yes danger busy error onCancel onConfirm ui />
 * Asks before something powerful (admin rights, hiding a story), in plain words. A failure
 * is said inside it, and it stays open so the owner can try again or cancel.
 */
export function Confirm({ open, title, body, yes, danger, busy, error, onCancel, onConfirm, ui }) {
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title}
      actions={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button variant={danger ? 'danger' : 'solid'} busy={busy} onClick={onConfirm} data-ui={ui}>{yes}</Button>
        </>
      }
    >
      <div className={t.dialogBody} data-ui="tools-confirm">
        {body.map((p) => <p key={p} className={t.dialogText}>{p}</p>)}
        {error ? <p className={t.errorLine} role="alert">{error}</p> : null}
      </div>
    </Dialog>
  )
}

/** The value, or the last one it had: a closing sheet or dialog keeps its words while it slides away. */
export function useLast(value) {
  const ref = useRef(value)
  if (value != null) ref.current = value
  return value ?? ref.current
}

/** What a failed change says: the server's own words when it gave a reason. */
export function changeError(e, fallback = 'That did not save. Try again.') {
  if (e?.status === 0) return e.message
  if ((e?.status === 400 || e?.status === 404) && e.message && !/^Request failed/.test(e.message)) return e.message
  return fallback
}
