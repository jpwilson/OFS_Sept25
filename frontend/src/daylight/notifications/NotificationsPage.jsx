// Notifications in the new look (round 1, plan B "B2", plan A batch 4; phone review items 9
// and 53). One calm page, top to bottom:
//   - Waiting for you: follow requests, requests about your tags (tags on stories, people
//     claiming a tag, tag links) and one row for the family tree's requests. Each group has
//     its own error. ?tab=tags scrolls to the tags group (the family tree links here).
//   - Latest stories: from people you follow, newest posted first; the ones posted since the
//     member last opened this page carry "New" (lib/bell.js, localStorage['ofs.seen.<id>']).
//   - Activity (round 3, plan B "B13"; the activity contract): comments, replies, likes and
//     new followers on the member's own stories, from GET /users/me/activity (activity.js).
//     Likes on one story on one day are one row. New is judged from the same seen time as the
//     stories. A 404 means a server older than this page: no section and no error.
//   - Requests you sent: closed until opened, then fetched.
// Opened from the family tree (router state {from:'family-tree'} or ?from=tree) it offers
// "Back to your family tree". No other back link (PLAN.md decision 3).
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { AccountPage, Section, LoadError } from '../account/index.js'
import { Avatar } from '../ui/Avatar.jsx'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { EmptyState } from '../ui/EmptyState.jsx'
import { Icon } from '../ui/Icon.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import { Menu } from '../ui/Menu.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { cx } from '../ui/cx.js'
import { imageSrc, useFeed, usePeople } from '../lib/data.js'
import { FIRST_LOOK_DAYS, markSeen, noteStories, postedAt, readSeen } from '../lib/bell.js'
import { BlockDialog } from '../account/BlockDialog.jsx'
import { block, mute, unmute } from '../account/blocking.js'
import { W, failLine, requestLine } from '../account/blockWords.js'
import { useRequests, useSent } from './requests.js'
import { groupActivity, useActivity } from './activity.js'
import s from './NotificationsPage.module.css'

const STORIES_SHOWN = 5
const DAY = 86400000
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const firstOf = (name) => String(name || '').trim().split(/\s+/)[0] || 'They'
const word = (w) => String(w || '').trim().toLowerCase()
const storyPath = (e) => `/event/${e.slug || e.id}`

/** "Today", "Yesterday", "3 days ago", "Oct 12", "Dec 14, 2025". */
function postedLabel(t, now = Date.now()) {
  if (t == null) return ''
  const d = new Date(t)
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((startOf(new Date(now)) - startOf(d)) / DAY)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  const md = `${MON[d.getMonth()]} ${d.getDate()}`
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${md}, ${d.getFullYear()}`
}

// ---------------------------------------------------------------- one request
const WORDS = {
  follow: (r) => ({
    name: r.full_name || r.username,
    face: r.avatar_url,
    who: r.username,
    line: 'Wants to follow you',
    yes: 'Accept',
    yesDone: `You accepted. ${firstOf(r.full_name || r.username)} now follows you.`,
  }),
  tag: (r) => ({
    name: r.tagged_by_display_name || r.tagged_by_username,
    face: r.tagged_by_avatar_url,
    who: r.tagged_by_username,
    cover: r.event_cover_image_url,
    line: (
      <>
        Tagged you in <Link to={`/event/${r.event_id}`} className={s.inline}>{r.event_title}</Link>
      </>
    ),
    yes: 'Accept',
    yesDone: `You're tagged in ${r.event_title}.`,
    noDone: "You said not now. You won't be tagged in it.",
  }),
  claim: (r) => ({
    name: r.claimant_display_name || r.claimant_username,
    face: r.claimant_avatar_url,
    who: r.claimant_username,
    line: (
      <>
        Says they are <b>{r.tag_profile_name}</b>{r.tag_profile_relationship ? `, your ${word(r.tag_profile_relationship)}` : ''}, on your tree
      </>
    ),
    message: r.message,
    yes: 'Approve',
    yesDone: `Approved. ${r.tag_profile_name} is now ${firstOf(r.claimant_display_name || r.claimant_username)}'s account.`,
    noDone: 'You said not now.',
  }),
  link: (r) => ({
    name: r.proposer_display_name || r.proposer_username,
    face: r.proposer_avatar_url,
    who: r.proposer_username,
    line: (
      <>
        Wants to add <b>{r.tag_profile_name}</b> as their {word(r.relationship_type)}
      </>
    ),
    message: r.message,
    yes: 'Approve',
    yesDone: `Approved. ${r.tag_profile_name} is linked to ${firstOf(r.proposer_display_name || r.proposer_username)}.`,
    noDone: 'You said not now.',
  }),
}

/** The face (or the story's cover), the name and the line: the top of every request card. */
function CardHead({ w, row, chip, line }) {
  return (
    <>
      {w.cover ? (
        <Link to={`/event/${row.event_id}`} className={s.cover} tabIndex={-1} aria-hidden="true">
          <img src={imageSrc(w.cover, 'small')} alt="" loading="lazy" decoding="async" />
        </Link>
      ) : (
        <Avatar name={w.name} src={w.face} size={48} className={s.face} />
      )}
      <div className={s.words}>
        <p className={s.name}>
          <Link to={`/profile/${w.who}`} className={s.nameLink}>{w.name}</Link>
          {chip ? (
            <Chip size="sm" className={s.chip} data-ui="muted-chip">
              {chip}
            </Chip>
          ) : null}
        </p>
        <p className={s.line}>{line || w.line}</p>
        {w.message ? <p className={s.message}>“{w.message}”</p> : null}
      </div>
    </>
  )
}

function RequestCard({ kind, row, act }) {
  const w = WORDS[kind](row)
  const [busy, setBusy] = useState(null)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const answer = async (yes) => {
    setBusy(yes ? 'yes' : 'no')
    setError('')
    try {
      await act(kind, row, yes)
      setDone(yes ? w.yesDone : w.noDone)
    } catch (e) {
      setError(failLine(e))
    } finally {
      setBusy(null)
    }
  }
  return (
    <article className={s.card} data-ui="request-card" data-kind={kind}>
      <CardHead w={w} row={row} />
      {done ? (
        <p className={s.done} role="status">
          <Icon name="check" size={18} /> {done}
        </p>
      ) : (
        <div className={s.buttons}>
          <Button size="sm" onClick={() => answer(true)} busy={busy === 'yes'} disabled={!!busy}>
            {w.yes}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => answer(false)} busy={busy === 'no'} disabled={!!busy}>
            Not now
          </Button>
        </div>
      )}
      {error ? <p className={s.err} role="alert">{error}</p> : null}
    </article>
  )
}

/**
 * A follow request (the follow contract, "Request card" 1-7): Accept, Not now and a More menu
 * to mute or block the person asking. What happened stays on the card (data-after): accepted,
 * declined (with Mute and Block), muted (with Undo, back to where it was) or blocked.
 */
function FollowCard({ row, act }) {
  const w = WORDS.follow(row)
  const first = firstOf(row.full_name || row.username)
  const [muted, setMuted] = useState(!!row.muted)
  const [after, setAfter] = useState(null) // {kind: 'accepted'|'declined'|'muted'|'blocked', back}
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [asking, setAsking] = useState(false)
  const run = async (key, fn) => {
    setBusy(key)
    setError('')
    try {
      await fn()
    } catch (e) {
      setError(failLine(e))
    } finally {
      setBusy(null)
    }
  }
  const answer = (yes) => run(yes ? 'yes' : 'no', async () => {
    await act('follow', row, yes)
    setAfter({ kind: yes ? 'accepted' : 'declined' })
  })
  const doMute = () => run('mute', async () => {
    await mute(row.user_id)
    setMuted(true)
    setAfter((a) => ({ kind: 'muted', back: a }))
  })
  const doUnmute = () => run('mute', async () => {
    await unmute(row.user_id)
    setMuted(false)
  })
  const undo = () => run('undo', async () => {
    await unmute(row.user_id)
    setMuted(false)
    setAfter((a) => a?.back || null)
  })
  const doBlock = async () => {
    await run('block', async () => {
      await block(row.user_id)
      setMuted(true)
      setAfter({ kind: 'blocked' })
    })
    setAsking(false)
  }
  const items = [
    muted ? { label: W.unmute(first), icon: 'eye', onClick: doUnmute } : { label: W.mute(first), note: W.muteNote, icon: 'eye-off', onClick: doMute },
    { label: W.block(first), note: W.blockNote, icon: 'close', danger: true, onClick: () => setAsking(true) },
  ]
  const blocked = W.blocked(first)
  let foot
  if (!after) {
    foot = (
      <div className={s.buttons}>
        <Button size="sm" onClick={() => answer(true)} busy={busy === 'yes'} disabled={!!busy}>
          {w.yes}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => answer(false)} busy={busy === 'no'} disabled={!!busy}>
          Not now
        </Button>
        <Menu
          align="end"
          width={300}
          label={W.moreFor(first)}
          items={items}
          trigger={(props) => <IconButton {...props} icon="more" label={W.moreFor(first)} variant="keyline" className={s.moreBtn} disabled={!!busy} data-ui="request-more" />}
        />
      </div>
    )
  } else if (after.kind === 'accepted') {
    foot = <Done>{w.yesDone}</Done>
  } else if (after.kind === 'declined') {
    foot = (
      <>
        <Done>{W.declined(first)}</Done>
        <div className={s.after}>
          {muted ? null : (
            <Button size="sm" variant="ghost" onClick={doMute} busy={busy === 'mute'} disabled={!!busy}>
              {W.mute(first)}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setAsking(true)} disabled={!!busy}>
            {W.block(first)}
          </Button>
        </div>
      </>
    )
  } else if (after.kind === 'muted') {
    foot = (
      <>
        <Done>{W.muted(first)}</Done>
        <div className={s.after}>
          <Button size="sm" variant="ghost" onClick={undo} busy={busy === 'undo'} disabled={!!busy}>
            {W.undo}
          </Button>
        </div>
      </>
    )
  } else {
    foot = (
      <Done>
        {blocked.before}
        <Link to={W.settingsLink} className={s.inline}>{blocked.link}</Link>
        {blocked.after}
      </Done>
    )
  }
  return (
    <article className={s.card} data-ui="request-card" data-kind="follow" data-after={after?.kind}>
      <CardHead w={w} row={row} chip={muted && !after ? W.mutedChip : null} line={requestLine(row)} />
      {foot}
      {error ? <p className={s.err} role="alert">{error}</p> : null}
      <BlockDialog open={asking} first={first} busy={busy === 'block'} onCancel={() => setAsking(false)} onConfirm={doBlock} />
    </article>
  )
}

function Done({ children }) {
  return (
    <p className={s.done} role="status">
      <Icon name="check" size={18} /> <span>{children}</span>
    </p>
  )
}

/** The family tree's requests: one row that opens them on the tree. */
function FamilyRow({ list }) {
  const first = list[0]
  const name = first.proposer_display_name || first.proposer_username
  const others = list.length - 1
  return (
    <Link to="/family-tree?requests=1" className={cx(s.card, s.familyRow)} data-ui="family-requests-row">
      <Avatar name={name} src={first.proposer_avatar_url} size={48} className={s.face} />
      <span className={s.words}>
        <span className={s.name}>
          {name}
          {others ? ` and ${others} ${others === 1 ? 'other' : 'others'}` : ''}
        </span>
        <span className={s.line}>{others ? 'Say you’re family' : 'Says you’re family'}. Confirm it on your family tree.</span>
      </span>
      <Icon name="chevron-right" size={20} className={s.chevron} />
    </Link>
  )
}

function Group({ id, title, count, children, groupRef }) {
  return (
    <div className={s.group} id={id} ref={groupRef} data-ui={`group-${id}`}>
      <h3 className={s.groupHead}>
        {title}
        {count ? ` · ${count}` : ''}
      </h3>
      {children}
    </div>
  )
}

function SkeletonCards({ n = 2 }) {
  return (
    <Loading label="Loading" className={s.list}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className={s.card}>
          <Skeleton w={48} h={48} r={24} />
          <span className={s.words}>
            <Skeleton w="55%" h={16} />
            <Skeleton w="80%" h={14} />
          </span>
        </div>
      ))}
    </Loading>
  )
}

function Waiting({ req, wantTags }) {
  const tagsRef = useRef(null)
  const scrolled = useRef(false)
  // ?tab=tags (the family tree's "Requests about your tags"): the tags group comes first, and
  // is scrolled to only if it still starts low on the screen, so the way back stays in view
  useEffect(() => {
    if (!wantTags || req.loading || scrolled.current || !tagsRef.current) return
    scrolled.current = true
    if (tagsRef.current.getBoundingClientRect().top > window.innerHeight * 0.6) tagsRef.current.scrollIntoView({ block: 'start' })
  }, [wantTags, req.loading])

  if (req.loading) return <SkeletonCards n={2} />
  const { follow, tags, family } = req
  // nothing came back at all (often the connection): one message, not three
  if (follow.error && tags.error && family.error) return <LoadError title="Your requests did not load." onRetry={req.reload} />
  const nothing = !follow.list.length && !tags.list.length && !family.list.length && !follow.error && !tags.error && !family.error
  const followEl = follow.error ? (
    <Group key="follows" id="follows" title="Follow requests">
      <LoadError as="h4" title="Your follow requests did not load." onRetry={req.reload} />
    </Group>
  ) : follow.list.length ? (
    <Group key="follows" id="follows" title="Follow requests" count={follow.list.filter((r) => !r.muted).length}>
      <div className={s.list}>
        {follow.list.map((r) => <FollowCard key={`f${r.request_id}`} row={r} act={req.act} />)}
      </div>
    </Group>
  ) : null
  const tagsEl = tags.error ? (
    <Group key="tags" id="tags" title="About your tags" groupRef={tagsRef}>
      <LoadError as="h4" title="Requests about your tags did not load." onRetry={req.reload} />
    </Group>
  ) : tags.list.length || wantTags ? (
    <Group key="tags" id="tags" title="About your tags" count={tags.list.length} groupRef={tagsRef}>
      {tags.list.length ? (
        <div className={s.list}>
          {tags.list.map((r) => <RequestCard key={`${r.kind}${r.id}`} kind={r.kind} row={r} act={req.act} />)}
        </div>
      ) : (
        <p className={s.quiet}>No requests about your tags.</p>
      )}
    </Group>
  ) : null
  const familyEl = family.error ? (
    <Group key="family" id="family" title="Family tree">
      <LoadError as="h4" title="Your family tree requests did not load." onRetry={req.reload} />
    </Group>
  ) : family.list.length ? (
    <Group key="family" id="family" title="Family tree" count={family.list.length}>
      <FamilyRow list={family.list} />
    </Group>
  ) : null
  return (
    <div className={s.groups}>
      {nothing && !wantTags ? <p className={s.quiet} data-ui="nothing-waiting">Nothing is waiting for you.</p> : null}
      {/* opened for the tags (from the family tree): they come first */}
      {wantTags ? [tagsEl, followEl, familyEl] : [followEl, tagsEl, familyEl]}
    </div>
  )
}

// ---------------------------------------------------------------- stories
function StoryRow({ e, face, isNew }) {
  return (
    <Link to={storyPath(e)} className={s.story} data-ui="story-row">
      <span className={s.thumb} data-wash={e.cover_image_url ? undefined : 'tide'}>
        {e.cover_image_url ? <img src={imageSrc(e.cover_image_url, 'small')} alt="" loading="lazy" decoding="async" /> : <Icon name="stories" size={22} />}
      </span>
      <span className={s.storyWords}>
        <span className={s.storyTitle}>{e.title}</span>
        <span className={s.storyMeta}>
          <Avatar name={face.name} src={face.avatarUrl} size={20} />
          <span className={s.storyBy}>{face.name}</span>
          <span aria-hidden="true">·</span>
          <span className={s.when}>{postedLabel(postedAt(e))}</span>
        </span>
      </span>
      {isNew ? <span className={s.new}>New</span> : null}
    </Link>
  )
}

function Stories({ feed, people, me, seenAt }) {
  const following = people.following
  const rows = useMemo(() => {
    const follows = new Set(following.map((f) => f.username))
    return feed.events
      .filter((e) => e.author_username !== me && follows.has(e.author_username))
      .sort((a, b) => (postedAt(b) || 0) - (postedAt(a) || 0))
      .slice(0, STORIES_SHOWN)
  }, [feed.events, following, me])
  if (feed.error && !feed.events.length) return <LoadError title="Stories did not load." onRetry={feed.refresh} retrying={feed.loading} />
  if (feed.loading || !people.loaded) {
    return (
      <Loading label="Loading stories" className={s.storyList}>
        {[0, 1].map((i) => (
          <span key={i} className={s.story}>
            <Skeleton w={64} h={64} r={14} />
            <span className={s.storyWords}>
              <Skeleton w="70%" h={16} />
              <Skeleton w="45%" h={14} />
            </span>
          </span>
        ))}
      </Loading>
    )
  }
  if (!rows.length) return <p className={s.quiet}>No stories from people you follow yet.</p>
  const since = seenAt ?? Date.now() - FIRST_LOOK_DAYS * DAY
  return (
    <>
      <div className={s.storyList} data-ui="story-list">
        {rows.map((e) => (
          <StoryRow key={e.id} e={e} face={people.faceFor(e.author_username, e.author_full_name)} isNew={seenAt !== undefined && (postedAt(e) || 0) > since} />
        ))}
      </div>
      <Button variant="quiet" size="sm" to="/feed?order=posted" iconAfter="chevron-right" className={s.more}>
        See every story
      </Button>
    </>
  )
}

// ---------------------------------------------------------------- activity
const ACTIVITY_SHOWN = 5
const ACTIVITY_STEP = 10

/** "Just now", "12 min ago", "3 hours ago" today; then as the stories say it. */
function whenLabel(t, now = Date.now()) {
  const mins = Math.floor((now - t) / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins} min ago`
  if (new Date(t).toDateString() === new Date(now).toDateString()) {
    const h = Math.floor(mins / 60)
    return `${h} ${h === 1 ? 'hour' : 'hours'} ago`
  }
  return postedLabel(t, now)
}

const nameOf = (a) => firstOf(a.full_name || a.username)

/** "Ruth", "Ruth and Tom", "Ruth and 3 others". */
function Who({ actors }) {
  if (actors.length === 1) return <b>{nameOf(actors[0])}</b>
  if (actors.length === 2) {
    return (
      <>
        <b>{nameOf(actors[0])}</b> and <b>{nameOf(actors[1])}</b>
      </>
    )
  }
  return (
    <>
      <b>{nameOf(actors[0])}</b> and {actors.length - 1} others
    </>
  )
}

function ActivityLine({ row }) {
  const by = <Who actors={row.actors} />
  const title = row.event ? <b>{row.event.title}</b> : null
  const photos = row.imageIds.length > 1 ? (row.actors.length > 1 ? 'photos' : `${row.imageIds.length} photos`) : 'a photo'
  switch (row.kind) {
    case 'comment':
      return <>{by} commented on {title}</>
    case 'reply':
      return <>{by} replied to you on {title}</>
    case 'like':
      return <>{by} liked {title}</>
    case 'photo_comment':
      return <>{by} commented on a photo in {title}</>
    case 'photo_like':
      return <>{by} liked {photos} in {title}</>
    default:
      return <>{by} started following you</>
  }
}

/** A comment or reply opens the story at its comments; a follow, the person. */
function activityPath(row) {
  if (row.kind === 'follow') return `/profile/${encodeURIComponent(row.actors[0].username)}`
  const to = storyPath(row.event)
  return row.kind === 'comment' || row.kind === 'reply' ? `${to}#ofsa-comments` : to
}

function ActivityRow({ row, isNew }) {
  const actor = row.actors[0]
  const e = row.event
  return (
    <Link to={activityPath(row)} className={s.act} data-ui="activity-row" data-kind={row.kind} data-count={row.items.length}>
      <Avatar name={actor.full_name || actor.username} src={actor.avatar_url} size={40} className={s.face} />
      <span className={s.actWords}>
        <span className={s.actLine}>
          <ActivityLine row={row} />
        </span>
        {row.comment?.excerpt ? <span className={s.excerpt}>“{row.comment.excerpt}”</span> : null}
        <span className={s.actMeta}>
          <span className={s.when}>{whenLabel(row.at)}</span>
          {isNew ? <span className={s.new}>New</span> : null}
        </span>
      </span>
      {e ? (
        <span className={s.actThumb} data-wash={e.cover_image_url ? undefined : 'tide'}>
          {e.cover_image_url ? <img src={imageSrc(e.cover_image_url, 'small')} alt="" loading="lazy" decoding="async" /> : <Icon name="stories" size={18} />}
        </span>
      ) : null}
    </Link>
  )
}

function Activity({ act, seenAt }) {
  const [shown, setShown] = useState(ACTIVITY_SHOWN)
  const rows = useMemo(() => groupActivity(act.items), [act.items])
  // a server older than this page has no such route: no section, no error
  if (act.missing) return null
  let body
  if (act.loading) {
    body = (
      <Loading label="Loading activity" className={s.storyList}>
        {[0, 1].map((i) => (
          <span key={i} className={s.act}>
            <Skeleton w={40} h={40} r={20} />
            <span className={s.actWords}>
              <Skeleton w="80%" h={16} />
              <Skeleton w="35%" h={14} />
            </span>
          </span>
        ))}
      </Loading>
    )
  } else if (act.error) {
    body = <LoadError as="h3" title="Your activity did not load." onRetry={act.reload} />
  } else if (!rows.length) {
    body = <p className={s.quiet} data-ui="activity-none">When someone comments on or likes a story of yours, it shows here.</p>
  } else {
    const since = seenAt ?? Date.now() - FIRST_LOOK_DAYS * DAY
    const more = () => {
      setShown((n) => n + ACTIVITY_STEP)
      if (shown + ACTIVITY_STEP > rows.length && act.hasMore) act.more()
    }
    body = (
      <>
        <div className={s.storyList} data-ui="activity-list">
          {rows.slice(0, shown).map((r) => (
            <ActivityRow key={r.key} row={r} isNew={seenAt !== undefined && r.at > since} />
          ))}
        </div>
        {act.moreError ? (
          <p className={s.err} role="alert">
            The rest did not load. Try again in a moment.
          </p>
        ) : null}
        {shown < rows.length || act.hasMore ? (
          <Button variant="quiet" size="sm" iconAfter="chevron-down" className={s.more} busy={act.moreBusy} onClick={more} data-ui="activity-more">
            Show more
          </Button>
        ) : null}
      </>
    )
  }
  return (
    <Section title="Activity" note={rows.length ? 'Comments, likes and new followers.' : undefined} bare>
      {body}
    </Section>
  )
}

// ---------------------------------------------------------------- what you sent
const SENT_WORDS = {
  follow: (r) => ({ name: r.full_name || r.username, face: r.avatar_url, line: 'You asked to follow them' }),
  tag: (r) => ({ name: r.tagged_user_display_name || r.tagged_user_username, face: r.tagged_user_avatar_url, line: `You tagged them in ${r.event_title}` }),
  claim: (r) => ({ name: r.tag_profile_name, face: r.tag_profile_photo_url, line: `You said this is you · ${r.profile_creator_display_name || r.profile_creator_username}'s tag` }),
  link: (r) => ({ name: r.tag_profile_name, face: r.tag_profile_photo_url, line: `Your ${word(r.relationship_type)} · ${r.profile_creator_display_name || r.profile_creator_username}'s tag` }),
}

function SentRow({ row, onWithdraw }) {
  const w = SENT_WORDS[row.kind](row)
  return (
    <div className={s.sentRow} data-ui="sent-row">
      <Avatar name={w.name} src={w.face} size={40} />
      <span className={s.words}>
        <span className={s.name}>{w.name}</span>
        <span className={s.line}>{w.line}</span>
      </span>
      {row.kind === 'follow' ? (
        <Button size="sm" variant="ghost" onClick={() => onWithdraw(row)}>
          Withdraw
        </Button>
      ) : (
        <span className={s.waiting}>Waiting</span>
      )}
    </div>
  )
}

function Sent() {
  const [open, setOpen] = useState(false)
  const sent = useSent(open)
  const [asking, setAsking] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const withdraw = async () => {
    setBusy(true)
    setError('')
    try {
      await sent.withdraw(asking)
      setAsking(null)
    } catch {
      setError('That did not go through. Try again in a moment.')
    } finally {
      setBusy(false)
    }
  }
  const first = firstOf(asking?.full_name || asking?.username)
  return (
    <section className={s.sent} data-ui="sent">
      <button type="button" className={s.disclose} aria-expanded={open} aria-controls="sent-list" onClick={() => setOpen((o) => !o)}>
        <span>Requests you sent</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} />
      </button>
      {open ? (
        <div id="sent-list" className={s.sentBody}>
          {sent.error ? (
            <LoadError as="h3" title="Your sent requests did not load." onRetry={sent.reload} retrying={sent.loading} />
          ) : !sent.loaded ? (
            <SkeletonCards n={1} />
          ) : sent.list.length ? (
            <div className={s.sentList}>
              {sent.list.map((r) => <SentRow key={`${r.kind}${r.id ?? r.request_id}`} row={r} onWithdraw={setAsking} />)}
            </div>
          ) : (
            <p className={s.quiet}>Everyone you asked has answered.</p>
          )}
          <Link to="/family-tree?requests=1" className={s.treeLink}>
            Family tree requests you sent <Icon name="chevron-right" size={16} />
          </Link>
        </div>
      ) : null}
      <Dialog
        open={!!asking}
        onClose={() => setAsking(null)}
        title={`Withdraw your request to ${first}?`}
        actions={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              Keep it
            </Button>
            <Button variant="danger" busy={busy} onClick={withdraw} data-ui="withdraw-confirm">
              Withdraw
            </Button>
          </>
        }
      >
        <p className={s.dialogText}>{first} will not see it any more. You can ask again whenever you like.</p>
        {error ? <p className={s.err} role="alert">{error}</p> : null}
      </Dialog>
    </section>
  )
}

// ---------------------------------------------------------------- the page
export default function NotificationsPage() {
  const { user, loading: authLoading } = useAuth() || {}
  const navigate = useNavigate()
  const loc = useLocation()
  const [params] = useSearchParams()
  const fromTree = loc.state?.from === 'family-tree' || params.get('from') === 'tree'
  const wantTags = params.get('tab') === 'tags'

  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { replace: true })
  }, [authLoading, user, navigate])

  // what was new is judged against the last visit; opening the page marks everything seen
  // (once per member: React's development double-run must not read the time it just wrote)
  const [seenAt, setSeenAt] = useState(undefined)
  const seenFor = useRef(null)
  useEffect(() => {
    if (user?.id == null || seenFor.current === user.id) return
    seenFor.current = user.id
    setSeenAt(readSeen(user.id))
    markSeen(user.id)
  }, [user?.id])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  const req = useRequests(user?.id)
  const act = useActivity(user?.id)
  const feed = useFeed({ orderBy: 'upload_date' })
  const people = usePeople()
  // the bell counts new stories from this list too
  useEffect(() => {
    if (people.loaded) noteStories(feed.events, people.following)
  }, [feed.events, people.following, people.loaded])

  const nothingWaiting = !req.loading && !req.follow.list.length && !req.tags.list.length && !req.family.list.length && !req.follow.error && !req.tags.error && !req.family.error
  const noStories = !feed.loading && !feed.error && people.loaded && !feed.events.some((e) => e.author_username !== user?.username && people.following.some((f) => f.username === e.author_username))
  const noActivity = act.missing || (!act.loading && !act.error && !act.items.length)
  const empty = nothingWaiting && noStories && noActivity && !wantTags

  const back = fromTree ? (
    <Button
      variant="quiet"
      size="sm"
      icon="arrow-left"
      className={s.back}
      onClick={() => (loc.state?.from === 'family-tree' && window.history.length > 1 ? navigate(-1) : navigate('/family-tree'))}
      data-ui="back-to-tree"
    >
      Back to your family tree
    </Button>
  ) : null

  return (
    <div className={s.root} data-ui="notifications">
      {back ? <div className={cx('a-wrap', s.backWrap)}>{back}</div> : null}
      <AccountPage title="Notifications" lead="Requests that need you, news about your stories, and new stories from your family." className={cx(fromTree && s.afterBack)}>
        {empty ? (
          <EmptyState
            wash="tide"
            icon="bell"
            before="All quiet"
            mark="for now"
            after="."
            body="When family ask to follow you, tag you, comment on your stories or post something new, it shows up here."
            action={<Button to="/groups">Invite your family</Button>}
          />
        ) : (
          <>
            <Section title="Waiting for you" bare>
              <Waiting req={req} wantTags={wantTags} />
            </Section>
            <Activity act={act} seenAt={seenAt} />
            <Section title="Latest stories" note="From people you follow. New ones are marked." bare>
              <Stories feed={feed} people={people} me={user?.username} seenAt={seenAt} />
            </Section>
          </>
        )}
        <Sent />
      </AccountPage>
    </div>
  )
}
