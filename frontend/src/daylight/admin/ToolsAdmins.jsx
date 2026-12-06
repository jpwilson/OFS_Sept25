// Tools: Admins (owner: ADMIN). Find a member by name, @username or email (or page through
// everyone), see their email, plan, when they joined and last signed in, and their stories;
// give or remove admin rights after a plain question. Never your own: the server refuses to
// take your own away, and this page offers no button for you at all.
// GET /admin/users, PATCH /admin/users/{id}/superuser.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../components/Toast.jsx'
import { Avatar } from '../ui/Avatar.jsx'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Field } from '../ui/Field.jsx'
import { Menu } from '../ui/Menu.jsx'
import { getUsers, setAdmin, useDebounced } from './api.js'
import { ago, dayLabel } from './time.js'
import { MEMBER_SORTS, memberName, planLabel, usersQuery, utc, wallDay } from './tools.js'
import { Confirm, CountLine, ListState, Pager, changeError, countOf, useLast, useList } from './ToolsParts.jsx'
import t from './Tools.module.css'

const PAGE = 20
const first = (name) => String(name || '').trim().split(/\s+/)[0] || name
/** "3 stories, Mar 4, 2025 to Nov 2, 2026" */
function storiesLine(u) {
  if (!u.event_count) return 'No stories'
  const n = countOf(u.event_count, 'story', 'stories')
  if (!u.earliest_event) return n
  const a = dayLabel(wallDay(u.earliest_event))
  const b = dayLabel(wallDay(u.latest_event))
  return a === b || !b ? `${n}, ${a}` : `${n}, ${a} to ${b}`
}

export default function Admins({ onChanged }) {
  const { user } = useAuth() || {}
  const { showToast } = useToast() || { showToast: () => {} }
  const [text, setText] = useState('')
  const search = useDebounced(text, 300)
  const [sort, setSort] = useState({ by: 'created_at', order: 'desc' })
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [search])
  const query = usersQuery({ search, sort: sort.by, order: sort.order, page, pageSize: PAGE })
  const list = useList(`admins|${JSON.stringify(query)}`, (signal) => getUsers(query, signal), (d) => d.users)
  const [asking, setAsking] = useState(null)
  const shown = useLast(asking)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const isMe = (u) => user?.id != null && u.id === user.id

  const confirm = async () => {
    const u = asking
    const on = !u.is_superuser
    setBusy(true)
    setError(null)
    try {
      await setAdmin(u.id, on)
      list.patch(u.id, { is_superuser: on })
      setAsking(null)
      showToast(on ? `${first(memberName(u))} is an admin now` : `${first(memberName(u))} is no longer an admin`, 'success')
      onChanged?.()
    } catch (e) {
      setError(changeError(e))
    } finally {
      setBusy(false)
    }
  }
  const sortTo = (v) => {
    setSort(v)
    setPage(1)
  }
  const sortLabel = MEMBER_SORTS.find((x) => x.value === sort.by)?.label
  const alpha = sort.by === 'username' || sort.by === 'email' || sort.by === 'subscription_tier'
  const name = shown ? memberName(shown) : ''

  return (
    <div className={t.panel} data-ui="tools-admins-panel">
      <Field label="Find a member" hideLabel>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, @username or email" maxLength={200} autoComplete="off" spellCheck={false} enterKeyHint="search" data-ui="admins-search" />
      </Field>
      <div className={t.barRow}>
        <CountLine>{list.total == null ? '' : `${countOf(list.total, 'member')}${search.trim() ? ' found' : ''}`}</CountLine>
        <Menu
          label="Sort members"
          align="end"
          trigger={(props) => (
            <Button {...props} variant="ghost" size="sm" iconAfter={sort.order === 'asc' ? 'chevron-up' : 'chevron-down'} data-ui="admins-sort">
              {sortLabel}
            </Button>
          )}
          items={[
            ...MEMBER_SORTS.map((o) => ({ label: o.label, icon: o.value === sort.by ? 'check' : undefined, onClick: () => sortTo({ by: o.value, order: ['username', 'email', 'subscription_tier'].includes(o.value) ? 'asc' : 'desc' }) })),
            { divider: true },
            { label: alpha ? 'A to Z' : 'Oldest first', icon: sort.order === 'asc' ? 'check' : undefined, onClick: () => sortTo({ ...sort, order: 'asc' }) },
            { label: alpha ? 'Z to A' : 'Newest first', icon: sort.order === 'desc' ? 'check' : undefined, onClick: () => sortTo({ ...sort, order: 'desc' }) },
          ]}
        />
      </div>
      <ListState
        list={list}
        what="Members"
        ui="admins-list"
        empty={{
          icon: 'user',
          title: search.trim() ? 'Nobody matches.' : 'No members yet.',
          body: search.trim() ? 'Try part of their name, their @username or their email.' : 'Members show here once someone joins.',
          action: search.trim() ? <Button variant="ghost" onClick={() => setText('')}>Clear the search</Button> : null,
        }}
      >
        <ul className={t.list}>
          {(list.rows || []).map((u) => (
            <li key={u.id} className={t.item} data-ui="admin-row">
              <div className={t.itemBody}>
                <Link to={`/profile/${u.username}`} className={t.personLink}>
                  <Avatar name={memberName(u)} size={40} />
                  <span className={t.personName}>
                    <span className={t.itemTitle}>{memberName(u)}</span>
                    <span className={t.meta}>@{u.username}</span>
                  </span>
                </Link>
                {u.email ? <span className={t.meta}>{u.email}</span> : null}
                <span className={t.meta}>
                  Joined {dayLabel(utc(u.created_at))} · {u.last_login ? `signed in ${ago(utc(u.last_login))}` : 'never signed in'}
                </span>
                <span className={t.meta}>{storiesLine(u)}</span>
                <span className={t.itemTop}>
                  {u.is_superuser ? <Chip size="sm" wash="violet" icon="lock">Admin</Chip> : null}
                  {isMe(u) ? <Chip size="sm">You</Chip> : null}
                  <Chip size="sm">{planLabel(u)}</Chip>
                  {u.is_active === false ? <Chip size="sm" wash="zest">Turned off</Chip> : null}
                </span>
              </div>
              <div className={t.itemAction}>
                {isMe(u) ? (
                  <span className={t.quiet}>Your own rights can’t be changed here.</span>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setError(null)
                      setAsking(u)
                    }}
                    aria-label={`${u.is_superuser ? 'Remove admin rights from' : 'Make'} ${memberName(u)}${u.is_superuser ? '' : ' an admin'}`}
                    data-ui={u.is_superuser ? 'admin-remove' : 'admin-make'}
                  >
                    {u.is_superuser ? 'Remove admin' : 'Make admin'}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
        <Pager page={page} pageSize={PAGE} total={list.total} onPage={setPage} />
      </ListState>
      <Confirm
        open={!!asking}
        title={shown?.is_superuser ? `Remove ${first(name)}’s admin rights?` : `Make ${first(name)} an admin?`}
        body={
          !shown
            ? []
            : shown.is_superuser
              ? [`${name} will no longer be able to open this admin page or change anything on it.`, 'Their account and stories stay as they are.']
              : [`${name} (@${shown.username}) will be able to open this admin page: every member’s email, all feedback, hiding stories, the demo password and the AI model, and giving other people admin rights.`, 'You can remove it here later.']
        }
        yes={shown?.is_superuser ? 'Remove admin' : 'Make admin'}
        danger={!!shown?.is_superuser}
        busy={busy}
        error={error}
        onCancel={() => setAsking(null)}
        onConfirm={confirm}
        ui="admin-confirm"
      />
    </div>
  )
}
