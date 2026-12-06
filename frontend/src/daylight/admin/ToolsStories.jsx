// Tools: Stories (owner: ADMIN). Find a story by its title; published, drafts, and the hidden
// ones too; who wrote it, who can open it, its date and counts; hide it, or bring it back,
// each after a plain question. GET /admin/events, PATCH /admin/events/{id}/visibility (a
// toggle: the server answers the new is_deleted).
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Field } from '../ui/Field.jsx'
import { Menu } from '../ui/Menu.jsx'
import { useToast } from '../../components/Toast.jsx'
import { getStories, toggleStory, useDebounced } from './api.js'
import { dayLabel } from './time.js'
import { STORY_FILTERS, STORY_SORTS, audienceLabel, storiesQuery, storyCounts, storyStatus, wallDay } from './tools.js'
import { Confirm, CountLine, ListState, Pager, changeError, countOf, useLast, useList } from './ToolsParts.jsx'
import t from './Tools.module.css'

const PAGE = 20

export default function Stories({ onChanged }) {
  const { showToast } = useToast() || { showToast: () => {} }
  const [text, setText] = useState('')
  const search = useDebounced(text, 300)
  const [status, setStatus] = useState('all')
  const [hidden, setHidden] = useState(false)
  const [sort, setSort] = useState({ by: 'created_at', order: 'desc' })
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [search])
  const query = storiesQuery({ search, status, hidden, sort: sort.by, order: sort.order, page, pageSize: PAGE })
  const list = useList(`stories|${JSON.stringify(query)}`, (signal) => getStories(query, signal), (d) => d.events)
  const [asking, setAsking] = useState(null) // the story being hidden or restored
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const to = (fn) => (v) => {
    fn(v)
    setPage(1)
  }

  const confirm = async () => {
    const e = asking
    setBusy(true)
    setError(null)
    try {
      const res = await toggleStory(e.id)
      const nowHidden = typeof res?.is_deleted === 'boolean' ? res.is_deleted : !e.is_deleted
      list.patch(e.id, { is_deleted: nowHidden })
      setAsking(null)
      showToast(nowHidden ? 'Story hidden' : 'Story restored', 'success')
      onChanged?.()
    } catch (err) {
      setError(changeError(err, 'That did not work. Try again.'))
    } finally {
      setBusy(false)
    }
  }
  const shown = useLast(asking)
  const sortLabel = STORY_SORTS.find((x) => x.value === sort.by)?.label
  const by = (e) => e.creator_username

  return (
    <div className={t.panel} data-ui="tools-stories-panel">
      <Field label="Search stories" hideLabel>
        <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Title" maxLength={200} autoComplete="off" spellCheck={false} enterKeyHint="search" data-ui="stories-search" />
      </Field>
      <div className={t.chipRow} role="group" aria-label="Show stories">
        {STORY_FILTERS.map((o) => (
          <Chip key={o.value} selected={status === o.value} onClick={() => to(setStatus)(o.value)}>{o.label}</Chip>
        ))}
        <Chip selected={hidden} onClick={() => to(setHidden)(!hidden)} icon={hidden ? 'check' : undefined} data-ui="stories-hidden">Hidden too</Chip>
      </div>
      <div className={t.barRow}>
        <CountLine>{list.total == null ? '' : `${countOf(list.total, 'story', 'stories')}${search.trim() ? ' found' : ''}${hidden ? ', hidden ones included' : ''}`}</CountLine>
        <Menu
          label="Sort stories"
          align="end"
          trigger={(props) => (
            <Button {...props} variant="ghost" size="sm" iconAfter={sort.order === 'asc' ? 'chevron-up' : 'chevron-down'} data-ui="stories-sort">
              {sortLabel}
            </Button>
          )}
          items={[
            ...STORY_SORTS.map((o) => ({ label: o.label, icon: o.value === sort.by ? 'check' : undefined, onClick: () => to(setSort)({ by: o.value, order: o.value === 'title' ? 'asc' : 'desc' }) })),
            { divider: true },
            { label: sort.by === 'title' ? 'A to Z' : sort.by === 'is_published' ? 'Drafts first' : 'Oldest first', icon: sort.order === 'asc' ? 'check' : undefined, onClick: () => to(setSort)({ ...sort, order: 'asc' }) },
            { label: sort.by === 'title' ? 'Z to A' : sort.by === 'is_published' ? 'Published first' : 'Newest first', icon: sort.order === 'desc' ? 'check' : undefined, onClick: () => to(setSort)({ ...sort, order: 'desc' }) },
          ]}
        />
      </div>
      <ListState
        list={list}
        what="Stories"
        ui="stories-list"
        empty={{
          icon: 'stories',
          title: search.trim() ? 'No story has that title.' : 'No stories here.',
          body: search.trim() ? 'Try a shorter word from the title.' : status !== 'all' || !hidden ? 'Try All, or Hidden too.' : 'Nobody has written a story yet.',
          action: search.trim() || status !== 'all' ? <Button variant="ghost" onClick={() => { setText(''); to(setStatus)('all') }}>Show every story</Button> : null,
        }}
      >
        <ul className={t.list}>
          {(list.rows || []).map((e) => {
            const st = storyStatus(e)
            return (
              <li key={e.id} className={t.item} data-ui="story-row">
                <div className={t.itemBody}>
                  <span className={t.itemTop}>
                    <Chip size="sm" wash={st.wash}>{st.label}</Chip>
                    <span className={t.when}>{e.event_date ? dayLabel(wallDay(e.event_date)) : 'No date'}</span>
                  </span>
                  {e.is_deleted ? (
                    <span className={t.itemTitle}>{e.title || 'Untitled'}</span>
                  ) : (
                    <Link to={`/event/${e.slug || e.id}`} className={`${t.itemTitle} ${t.link}`}>{e.title || 'Untitled'}</Link>
                  )}
                  <span className={t.meta}>
                    {by(e) ? <>By <Link to={`/profile/${by(e)}`} className={t.link}>@{by(e)}</Link></> : 'By a deleted member'}
                    {' · '}
                    {audienceLabel(e.privacy_level)} can open it
                  </span>
                  <span className={t.meta}>{storyCounts(e)}</span>
                </div>
                <div className={t.itemAction}>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={e.is_deleted ? 'eye' : 'eye-off'}
                    onClick={() => {
                      setError(null)
                      setAsking(e)
                    }}
                    aria-label={`${e.is_deleted ? 'Restore' : 'Hide'} ${e.title || 'this story'}`}
                    data-ui={e.is_deleted ? 'story-restore' : 'story-hide'}
                  >
                    {e.is_deleted ? 'Restore' : 'Hide'}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
        <Pager page={page} pageSize={PAGE} total={list.total} onPage={setPage} />
      </ListState>
      <Confirm
        open={!!asking}
        title={shown?.is_deleted ? 'Restore this story?' : 'Hide this story?'}
        body={
          !shown
            ? []
            : shown.is_deleted
              ? [`“${shown.title || 'Untitled'}” comes back for everyone who could open it before.`, 'If its author deleted it, it comes back for them too.']
              : [`Nobody will be able to open “${shown.title || 'Untitled'}”, not even ${shown.creator_username ? `@${shown.creator_username}` : 'its author'}. It drops out of every feed.`, 'Nothing is deleted: you can restore it here.']
        }
        yes={shown?.is_deleted ? 'Restore' : 'Hide story'}
        danger={!shown?.is_deleted}
        busy={busy}
        error={error}
        onCancel={() => setAsking(null)}
        onConfirm={confirm}
        ui="story-confirm"
      />
    </div>
  )
}
