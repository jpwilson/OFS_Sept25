// Profile, /profile/:username (owner: FEED). PLAN-DAYLIGHT 2.9, ALT 2.7.
// A band in the You wash with the face, name, @username, bio and three readouts, clear
// follow states, then Stories (and, on your own profile, Drafts and Trash) as the same
// cards the feed uses. Endpoints are today's (Profile.jsx). Your own stories come from the
// shared paged feed cache, paged to the cap; someone else's from GET /users/{username}/events,
// which applies only the audience rule (so a muted person's stories still show here).
// ?tab=drafts|trash keeps the tab for Back.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import { useToast } from '../../components/Toast.jsx'
import RelationshipProposalModal from '../../components/RelationshipProposalModal.jsx'
import UpgradeRibbon from '../../components/UpgradeRibbon.jsx'
import { apiFetch } from '../lib/http.js'
import { useDesktop } from '../lib/capability.js'
import { refreshPeople, useFeed, useNotificationCounts, usePeople } from '../lib/data.js'
import { parseBackendDate, plural } from '../lib/format.js'
import { Avatar } from '../ui/Avatar.jsx'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { EmptyState } from '../ui/EmptyState.jsx'
import { Icon } from '../ui/Icon.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import { Menu } from '../ui/Menu.jsx'
import { Segmented } from '../ui/Segmented.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { Spinner } from '../ui/Spinner.jsx'
import { cx } from '../ui/cx.js'
import StoryCard from '../feed/StoryCard.jsx'
import { BlockDialog, UnblockDialog } from '../account/BlockDialog.jsx'
import { block, mute, unblock, unmute } from '../account/blocking.js'
import { W, failLine } from '../account/blockWords.js'
import { followState, followWords } from './followState.js'
import s from './ProfilePage.module.css'

const firstName = (p) => (p?.full_name || p?.username || '').split(' ')[0]
const PAGE = 100

// Each answer is kept with the username it is for, so moving from one profile to another
// never shows the last person's name, face or follow state while the new one loads.
function useProfile(username) {
  const [st, set] = useState({ profile: null, error: null, loading: true, for: username })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    let live = true
    set((x) => ({ ...x, loading: true, error: null }))
    apiFetch(`/users/${encodeURIComponent(username)}`, { auth: true })
      .then((profile) => live && set({ profile, error: null, loading: false, for: username }))
      .catch((error) => live && set({ profile: null, error, loading: false, for: username }))
    return () => {
      live = false
    }
  }, [username, nonce])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return st.for === username ? { ...st, reload } : { profile: null, error: null, loading: true, reload }
}

/**
 * Follow state of the signed-in person towards `username`, and theirs towards us.
 * status: see followState.js ('accepted' | 'pending' | 'declined' | 'ask-again' | 'asked-out'
 * | 'blocked' | null); asksLeft: the asks the server says are left, or null.
 */
function useFollow(username, profileId, enabled) {
  const [st, set] = useState({ status: null, asksLeft: null, theyFollow: false, relationship: null, loading: true, for: null })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    set((x) => ({ ...x, loading: true }))
    Promise.all([
      apiFetch(`/users/${encodeURIComponent(username)}/is-following`).catch(() => ({ is_following: false, status: null })),
      apiFetch(`/users/${encodeURIComponent(username)}/is-following-me`).catch(() => ({ is_following: false })),
    ]).then(async ([mine, theirs]) => {
      const { status, asksLeft } = followState(mine)
      let relationship = null
      if (status === 'accepted' && theirs.is_following && profileId) relationship = await apiFetch(`/relationships/with/${profileId}`).catch(() => null)
      if (live) set({ status, asksLeft, theyFollow: !!theirs.is_following, relationship, loading: false, for: username })
    })
    return () => {
      live = false
    }
  }, [username, profileId, enabled, nonce])
  const now = st.for === username ? st : { status: null, asksLeft: null, theyFollow: false, relationship: null, loading: true }
  return { ...now, setStatus: (status) => set((x) => ({ ...x, status })), reload: () => setNonce((n) => n + 1) }
}

/** Someone else's stories that the viewer may open (GET /users/{username}/events), every page. */
function useAuthorStories(username, enabled) {
  const [st, set] = useState({ events: [], loading: true, error: null, for: null })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    set({ events: [], loading: true, error: null, for: username })
    ;(async () => {
      const seen = new Set()
      let events = []
      for (let skip = 0; skip < 50 * PAGE; skip += PAGE) {
        const page = await apiFetch(`/users/${encodeURIComponent(username)}/events`, { query: { skip, limit: PAGE } })
        if (!live) return
        const list = Array.isArray(page) ? page : []
        events = [...events, ...list.filter((e) => !seen.has(e.id) && seen.add(e.id))]
        const more = list.length === PAGE
        set({ events, loading: more, error: null, for: username })
        if (!more) return
      }
      set((x) => ({ ...x, loading: false }))
    })().catch((error) => live && set((x) => ({ ...x, loading: false, error })))
    return () => {
      live = false
    }
  }, [username, enabled, nonce])
  const reload = useCallback(() => setNonce((n) => n + 1), [])
  return st.for === username ? { ...st, reload } : { events: [], loading: true, error: null, reload }
}

function useOwnLists(enabled) {
  const [st, set] = useState({ drafts: [], trash: [], loading: true, error: null })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let live = true
    Promise.all([apiFetch('/events/drafts'), apiFetch('/events/trash')])
      .then(([drafts, trash]) => live && set({ drafts: drafts || [], trash: trash || [], loading: false, error: null }))
      .catch((error) => live && set((x) => ({ ...x, loading: false, error })))
    return () => {
      live = false
    }
  }, [enabled, nonce])
  return { ...st, reload: useCallback(() => setNonce((n) => n + 1), []) }
}

function PeopleSheet({ open, onClose, username, kind, me, title }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)
  const load = useCallback(() => {
    setError(null)
    apiFetch(`/users/${encodeURIComponent(username)}/${kind}`)
      .then((r) => setRows(r || []))
      .catch((e) => setError(e))
  }, [username, kind])
  useEffect(() => {
    if (open) {
      setRows(null)
      load()
    }
  }, [open, load])
  const toggle = async (u) => {
    setBusy(u.username)
    try {
      await apiFetch(`/users/${encodeURIComponent(u.username)}/follow`, { method: u.is_following ? 'DELETE' : 'POST' })
      setRows((rs) => rs.map((x) => (x.username === u.username ? { ...x, is_following: false, requested: !u.is_following } : x)))
      refreshPeople() // the Following filter and the faces on Stories
    } catch (e) {
      setError(e)
    } finally {
      setBusy(null)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={title} placement="auto">
      {error ? (
        <div className={s.sheetError} role="alert">
          <span>That list did not load.</span>
          <Button size="sm" variant="ghost" onClick={load}>
            Retry
          </Button>
        </div>
      ) : rows == null ? (
        <div className={s.sheetLoading}>
          <Spinner size={22} />
        </div>
      ) : !rows.length ? (
        <p className={s.sheetEmpty}>Nobody yet.</p>
      ) : (
        <ul className={s.peopleList} data-ui="people-list">
          {rows.map((u) => (
            <li key={u.id || u.username} className={s.personRow}>
              <a className={s.personLink} href={`/profile/${u.username}`} onClick={(e) => (e.preventDefault(), onClose(u.username))}>
                <Avatar name={u.full_name || u.username} src={u.avatar_url} size={44} />
                <span className={s.personText}>
                  <span className={s.personName}>{u.full_name || u.username}</span>
                  <span className={s.personSub}>
                    @{u.username}
                    {u.follows_you ? <span className={s.followsYou}>Follows you</span> : null}
                  </span>
                </span>
              </a>
              {u.username !== me ? (
                u.is_following ? (
                  <Button size="sm" variant="ghost" icon="check" busy={busy === u.username} onClick={() => toggle(u)}>
                    Following
                  </Button>
                ) : u.requested ? (
                  <span className={s.requested}><Icon name="clock" size={16} />Requested</span>
                ) : (
                  <Button size="sm" busy={busy === u.username} onClick={() => toggle(u)}>
                    Follow
                  </Button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  )
}

function ProfileSkeleton() {
  return (
    <Loading label="Loading profile" className={s.skeleton}>
      <span className={s.bandSk} />
      <div className="a-wrap">
        <div className={s.skHead}>
          <Skeleton w={96} h={96} r={48} />
          <Skeleton w="50%" h={32} r={10} />
          <Skeleton w="30%" h={14} r={7} />
        </div>
      </div>
    </Loading>
  )
}

export default function ProfilePage() {
  const { username } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [sp, setSp] = useSearchParams()
  const auth = useAuth() || {}
  const { user, loading: authLoading, logout, isTrialActive, isPaidSubscriber } = auth
  const { showToast } = useToast() || { showToast: () => {} }
  const own = !!user && user.username === username
  const desktop = useDesktop()
  const { profile, error, loading, reload } = useProfile(username)
  const follow = useFollow(username, profile?.id, !!user && !own && !!profile)
  const lists = useOwnLists(own)
  const counts = useNotificationCounts()
  const { faceFor, muted } = usePeople()
  const { events, loading: feedLoading, error: feedError, hasMore, loadAll, refresh } = useFeed({ orderBy: 'event_date' })
  const author = useAuthorStories(username, !!user && !own && follow.status === 'accepted')
  const [sheet, setSheet] = useState(null) // 'followers' | 'following'
  const [confirm, setConfirm] = useState(null) // {kind, event?}
  const [busy, setBusy] = useState(false)
  const [relOpen, setRelOpen] = useState(false)
  const [unblocking, setUnblocking] = useState(false)
  const [blocking, setBlocking] = useState(false)

  const tabParam = sp.get('tab') || location.state?.activeTab
  const tab = own && ['drafts', 'trash'].includes(tabParam) ? tabParam : 'stories'
  const setTab = (t) => setSp((cur) => {
    const n = new URLSearchParams(cur)
    if (t === 'stories') n.delete('tab')
    else n.set('tab', t)
    return n
  }, { replace: true })

  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { state: { from: `/profile/${username}`, message: 'Please sign in to view profiles' } })
  }, [authLoading, user, navigate, username])

  // Your own profile pages the shared list to the cap, so it is not limited to the newest 100 overall.
  useEffect(() => {
    if (own && events.length && hasMore) loadAll()
  }, [own, events.length > 0, hasMore, loadAll])

  // Someone else's stories come from their own list; a story also in the feed cache uses the
  // feed's copy, which carries the category and the link name.
  const stories = useMemo(() => {
    const byId = new Map(events.map((e) => [e.id, e]))
    const list = own ? events.filter((e) => e.author_username === username) : author.events.map((e) => byId.get(e.id) || e)
    return list.sort((a, b) => (parseBackendDate(b.start_date) || 0) - (parseBackendDate(a.start_date) || 0))
  }, [own, events, author.events, username])
  const storiesError = own ? feedError && !events.length : author.error
  const storiesLoading = own ? feedLoading : author.loading

  const name = profile?.full_name || username
  const first = firstName(profile) || username
  const canSee = own || follow.status === 'accepted'

  const doFollow = async () => {
    setBusy(true)
    try {
      const res = await apiFetch(`/users/${encodeURIComponent(username)}/follow`, { method: 'POST' })
      if (res?.status === 'pending') {
        follow.setStatus('pending')
        showToast(`Follow request sent to ${name}`, 'success')
        reload()
      } else {
        // No new request was made (asked before, or already following): show where it stands
        follow.reload()
      }
      refreshPeople()
    } catch (e) {
      // at the limit (or blocked): show where it stands, without an error
      if (e?.status === 409) follow.reload()
      else showToast(e.message || 'The request did not go through. Try again.', 'error')
    }
    setBusy(false)
  }
  // the More menu on someone else's profile: mute or unmute, block (asks first) or unblock
  const isMuted = !!profile && muted.some((m) => m.id === profile.id)
  const doMute = async (on) => {
    try {
      await (on ? mute : unmute)(profile.id)
      showToast(on ? W.muted(first) : W.unmuted(first), 'success')
    } catch (e) {
      showToast(failLine(e, 'That did not work. Try again.'), 'error')
    }
  }
  const doBlock = async () => {
    setBusy(true)
    try {
      await block(profile.id)
      const b = W.blocked(first)
      showToast(`${b.before}${b.link}${b.after}`, 'success')
      follow.reload()
      reload()
    } catch (e) {
      showToast(failLine(e, 'That did not work. Try again.'), 'error')
    }
    setBusy(false)
    setBlocking(false)
  }
  const doUnblock = async () => {
    setBusy(true)
    try {
      await unblock(profile.id)
      showToast(W.unblocked(first), 'success')
      follow.reload()
      reload()
    } catch (e) {
      showToast(failLine(e, 'That did not work. Try again.'), 'error')
    }
    setBusy(false)
    setUnblocking(false)
  }
  const doUnfollow = async () => {
    setBusy(true)
    try {
      await apiFetch(`/users/${encodeURIComponent(username)}/follow`, { method: 'DELETE' })
      const was = follow.status
      follow.setStatus(null)
      showToast(was === 'pending' ? 'Request cancelled' : `Unfollowed ${name}`, 'success')
      reload()
      refreshPeople()
    } catch (e) {
      showToast(e.message || 'That did not work. Try again.', 'error')
    }
    setBusy(false)
    setConfirm(null)
  }
  const act = async (kind, e) => {
    setBusy(true)
    try {
      if (kind === 'publish') await apiFetch(`/events/${e.id}/publish`, { method: 'POST' })
      if (kind === 'restore') await apiFetch(`/events/${e.id}/restore`, { method: 'POST' })
      if (kind === 'delete') await apiFetch(`/events/${e.id}/permanent`, { method: 'DELETE' })
      showToast({ publish: `Published "${e.title}"`, restore: `Restored "${e.title}"`, delete: `Deleted "${e.title}" for good` }[kind], 'success')
      lists.reload()
      window.dispatchEvent(new Event('ofs:stories-changed')) // every cached story list reloads
      reload()
    } catch (err) {
      showToast(err.message || 'That did not work. Try again.', 'error')
    }
    setBusy(false)
    setConfirm(null)
  }

  if (loading && !profile) return <ProfileSkeleton />
  if (error) {
    const missing = error.status === 404
    return (
      <div className={cx('a-wrap', s.page)}>
        <EmptyState
          tone={missing ? undefined : 'error'}
          icon={missing ? 'user' : 'warning'}
          title={missing ? `There is nobody called @${username} here.` : 'This profile did not load.'}
          body={missing ? 'Check the spelling, or find them with people search.' : error.status === 0 ? 'We could not reach Our Family Socials. Check your connection.' : 'Something went wrong on our side. Try again.'}
          action={missing ? <Button to="/feed">Back to stories</Button> : <Button onClick={reload}>Retry</Button>}
        />
      </div>
    )
  }
  if (!profile) return null

  const rel = follow.relationship
  const words = followWords(follow.status, first, follow.asksLeft)
  const followControl = own ? null : follow.loading ? (
    <Button variant="ghost" busy>
      Checking
    </Button>
  ) : follow.status === 'accepted' ? (
    <Button variant="ghost" icon="check" onClick={() => setConfirm({ kind: 'unfollow' })} data-ui="follow-state" data-state="following">
      Following
    </Button>
  ) : follow.status === 'pending' ? (
    <Button variant="ghost" icon="clock" onClick={() => setConfirm({ kind: 'cancel' })} data-ui="follow-state" data-state="pending">
      Requested
    </Button>
  ) : follow.status === 'declined' ? (
    <Button variant="ghost" icon="clock" disabled data-ui="follow-state" data-state="declined">
      Requested
    </Button>
  ) : follow.status === 'ask-again' ? (
    <Button icon="plus" busy={busy} onClick={doFollow} data-ui="follow-state" data-state="ask-again">
      {words.button}
    </Button>
  ) : follow.status === 'asked-out' ? null : follow.status === 'blocked' ? (
    <Button variant="ghost" onClick={() => setUnblocking(true)} data-ui="follow-state" data-state="blocked">
      {words.button}
    </Button>
  ) : (
    <Button icon="plus" busy={busy} onClick={doFollow} data-ui="follow-state" data-state="none">
      Request to follow
    </Button>
  )

  const statLabel = (n, one, many) => (
    <>
      <span className={s.statN}>{n ?? 0}</span>
      <span className={s.statL}>{(n ?? 0) === 1 ? one : many}</span>
    </>
  )

  return (
    <div className={s.page} data-wash="zest" data-ui="profile-page">
      <div className={cx(s.band, profile.banner_url && s.hasBanner)} aria-hidden="true">
        {profile.banner_url ? <img src={profile.banner_url} alt="" className={s.banner} /> : <span className={s.bandArt} />}
      </div>

      <div className="a-wrap">
        <header className={s.head}>
          <div className={s.faceRow}>
            <Avatar name={name} src={profile.avatar_url} size={96} className={s.face} />
            <div className={s.actions} data-ui="follow-actions" data-state={own || follow.loading ? undefined : follow.status || 'none'}>
              {own ? (
                <>
                  <IconButton icon="bell" label="Notifications" variant="keyline" to="/notifications" badge={counts.total || undefined} />
                  {desktop ? (
                    <Button variant="ghost" icon="edit" to={`/profile/${username}/edit`}>
                      Edit profile
                    </Button>
                  ) : (
                    <IconButton icon="edit" label="Edit profile" variant="keyline" to={`/profile/${username}/edit`} />
                  )}
                  <Menu
                    align="end"
                    label="More for your profile"
                    trigger={(props) => <IconButton {...props} icon="more" label="More" variant="keyline" />}
                    items={[
                      { label: 'Settings', to: '/settings', icon: 'settings' },
                      { label: 'Your plan', to: '/billing', icon: 'sparkle' },
                      { label: 'Family relationships', to: '/relationships', icon: 'family' },
                      { label: 'Tags', to: '/tags', icon: 'user' },
                      { label: 'Your feedback', to: '/my-feedback', icon: 'comment' },
                      { divider: true },
                      { label: 'Log out', icon: 'logout', onClick: async () => { await logout?.(); navigate('/login') } },
                    ]}
                  />
                </>
              ) : (
                <>
                  {followControl}
                  <Menu
                    align="end"
                    width={300}
                    label={W.moreProfile(first)}
                    trigger={(props) => <IconButton {...props} icon="more" label={W.moreProfile(first)} variant="keyline" data-ui="profile-more" />}
                    items={[
                      isMuted
                        ? { label: W.unmute(first), icon: 'eye', onClick: () => doMute(false) }
                        : { label: W.mute(first), note: W.muteNote, icon: 'eye-off', onClick: () => doMute(true) },
                      follow.status === 'blocked'
                        ? { label: W.unblockMenu(first), icon: 'close', onClick: () => setUnblocking(true) }
                        : { label: W.block(first), note: W.blockNote, icon: 'close', danger: true, onClick: () => setBlocking(true) },
                    ]}
                  />
                </>
              )}
            </div>
          </div>

          <div className={s.idBlock}>
            <h1 className={s.name}>{name}</h1>
            <p className={s.handle}>
              <span>@{profile.username}</span>
              {own && profile.subscription_tier ? <span className={s.tier}>{{ free: 'Free plan', premium: 'Pro', family: 'Family' }[profile.subscription_tier] || profile.subscription_tier}</span> : null}
            </p>
          </div>

          {!own && !follow.loading ? (
            <div className={s.tags}>
              {follow.theyFollow ? <Chip size="sm" icon="check">Follows you</Chip> : null}
              {follow.status === 'pending' ? <span className={s.pendingNote}>Waiting for {first} to accept your request.</span> : null}
              {rel?.status === 'accepted' && rel.my_relationship_to_them ? (
                <Chip size="sm" wash="lime" icon="family">
                  Your {rel.my_relationship_to_them}
                </Chip>
              ) : rel?.status === 'pending' ? (
                <Chip size="sm" icon="family">Relationship pending</Chip>
              ) : follow.status === 'accepted' && follow.theyFollow && (!rel || rel.status === 'rejected') ? (
                <button type="button" className={s.addRel} onClick={() => setRelOpen(true)}>
                  <Icon name="plus" size={16} /> Add how you are related
                </button>
              ) : null}
            </div>
          ) : null}

          {profile.bio ? <p className={s.bio}>{profile.bio}</p> : null}

          <div className={s.stats}>
            <div className={s.stat} data-ui="readout">
              {statLabel(profile.event_count ?? stories.length, 'story', 'stories')}
            </div>
            <button type="button" className={cx(s.stat, s.statBtn)} onClick={() => setSheet('followers')}>
              {statLabel(profile.follower_count, 'follower', 'followers')}
            </button>
            <button type="button" className={cx(s.stat, s.statBtn)} onClick={() => setSheet('following')}>
              {statLabel(profile.following_count, 'following', 'following')}
            </button>
          </div>

          {!own && profile.is_active_member === false ? (
            <p className={s.inactive} role="note">
              <Icon name="info" size={18} />
              {first}'s plan is not active right now, so their stories do not open in the app.
            </p>
          ) : null}
        </header>

        {own && isTrialActive && !isPaidSubscriber && user?.subscription_tier === 'free' && stories.length >= 5 ? (
          <div className={s.ribbon}>
            <UpgradeRibbon eventCount={stories.length} limit={5} />
          </div>
        ) : null}

        <section className={s.stories} aria-label={own ? 'Your stories' : `Stories by ${name}`}>
          <div className={s.tabsRow}>
            {own ? (
              <Segmented
                label="Show"
                value={tab}
                onChange={setTab}
                options={[
                  { value: 'stories', label: `Stories${stories.length ? ` ${stories.length}` : ''}` },
                  { value: 'drafts', label: `Drafts${lists.drafts.length ? ` ${lists.drafts.length}` : ''}` },
                  { value: 'trash', label: `Trash${lists.trash.length ? ` ${lists.trash.length}` : ''}` },
                ]}
                className={s.tabs}
              />
            ) : (
              <h2 className={s.sectionTitle}>Stories</h2>
            )}
            {own && tab === 'stories' ? (
              <Button size="sm" icon="plus" to="/create?from=photos" className={s.newBtn}>
                New story
              </Button>
            ) : null}
          </div>

          {tab === 'stories' ? (
            !canSee && follow.loading ? (
              <Loading label="Loading stories" className={s.grid}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} h={300} r={20} />
                ))}
              </Loading>
            ) : !canSee ? (
              <EmptyState
                wash="zest"
                icon="lock"
                before={`${first}'s stories show here once you`}
                mark="follow"
                after="them."
                body={words.body}
                action={
                  !words.action ? null : follow.status === 'blocked' ? (
                    <Button variant="ghost" busy={busy} onClick={() => setUnblocking(true)}>
                      {words.action}
                    </Button>
                  ) : (
                    <Button icon="plus" busy={busy} onClick={doFollow}>
                      {words.action}
                    </Button>
                  )
                }
              />
            ) : storiesError ? (
              <EmptyState tone="error" icon="warning" title="The stories did not load." body="Something went wrong on our side. Try again." action={<Button onClick={own ? refresh : author.reload}>Retry</Button>} />
            ) : storiesLoading && !stories.length ? (
              <Loading label="Loading stories" className={s.grid}>
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} h={300} r={20} />
                ))}
              </Loading>
            ) : !stories.length ? (
              own ? (
                <EmptyState
                  wash="zest"
                  icon="stories"
                  before="Your first story is a few"
                  mark="photos"
                  after="away."
                  body="Pick the photos from a trip, a birthday or a Saturday, and we lay out the first draft."
                  action={<Button to="/create?from=photos" icon="photos">Make one from photos</Button>}
                />
              ) : (
                <EmptyState wash="paper" icon="stories" title={`${first} has no stories you can see yet.`} />
              )
            ) : (
              <ul className={s.grid} data-ui="profile-stories">
                {stories.map((e) => (
                  <li key={e.id}>
                    <StoryCard event={e} variant="card" face={faceFor(e.author_username, e.author_full_name)} />
                  </li>
                ))}
              </ul>
            )
          ) : lists.error ? (
            <EmptyState tone="error" icon="warning" title={`Your ${tab} did not load.`} body="Try again." action={<Button onClick={lists.reload}>Retry</Button>} />
          ) : lists.loading ? (
            <Loading label={`Loading ${tab}`} className={s.grid}>
              {[0, 1].map((i) => (
                <Skeleton key={i} h={300} r={20} />
              ))}
            </Loading>
          ) : tab === 'drafts' ? (
            lists.drafts.length ? (
              <ul className={s.grid} data-ui="profile-drafts">
                {lists.drafts.map((e) => (
                  <li key={e.id}>
                    <StoryCard
                      event={e}
                      variant="card"
                      face={faceFor(e.author_username, e.author_full_name)}
                      tags={['Draft']}
                      footer={
                        <>
                          <Button size="sm" icon="check" onClick={() => setConfirm({ kind: 'publish', event: e })}>
                            Publish
                          </Button>
                          <Button size="sm" variant="ghost" icon="edit" to={`/event/${e.slug || e.id}/edit`}>
                            Edit
                          </Button>
                        </>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState wash="paper" icon="pen" before="No" mark="drafts" after="right now." body="Save a story as a draft and finish it later." />
            )
          ) : lists.trash.length ? (
            <>
              <p className={s.trashNote}>Stories you move to the trash stay here until you restore them or delete them for good.</p>
              <ul className={s.grid} data-ui="profile-trash">
                {lists.trash.map((e) => (
                  <li key={e.id}>
                    <StoryCard
                      event={e}
                      variant="card"
                      to={false}
                      className={s.trashed}
                      face={faceFor(e.author_username, e.author_full_name)}
                      tags={['In the trash']}
                      footer={
                        <>
                          <Button size="sm" variant="ghost" icon="swap" onClick={() => setConfirm({ kind: 'restore', event: e })}>
                            Restore
                          </Button>
                          <Button size="sm" variant="danger" icon="trash" onClick={() => setConfirm({ kind: 'delete', event: e })}>
                            Delete forever
                          </Button>
                        </>
                      }
                    />
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <EmptyState wash="paper" icon="trash" before="The trash is" mark="empty" after="." body="Stories you move to the trash wait here until you restore them or delete them for good." />
          )}
        </section>

        {own ? (
          <div className={s.footer}>
            <Button variant="quiet" icon="logout" onClick={async () => { await logout?.(); navigate('/login') }}>
              Log out
            </Button>
          </div>
        ) : null}
      </div>

      <PeopleSheet
        open={!!sheet}
        onClose={(go) => {
          setSheet(null)
          if (typeof go === 'string') navigate(`/profile/${go}`)
        }}
        username={username}
        kind={sheet || 'followers'}
        me={user?.username}
        title={sheet === 'following' ? (own ? 'You follow' : `${first} follows`) : own ? 'Your followers' : `${first}'s followers`}
      />

      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={
          confirm
            ? {
                unfollow: `Unfollow ${first}?`,
                cancel: 'Cancel your request?',
                publish: `Publish "${confirm.event?.title}"?`,
                restore: `Restore "${confirm.event?.title}"?`,
                delete: `Delete "${confirm.event?.title}" for good?`,
              }[confirm.kind]
            : ''
        }
        actions={
          confirm ? (
            <>
              <Button variant="ghost" onClick={() => setConfirm(null)}>
                {confirm.kind === 'cancel' ? 'Keep it' : 'Not now'}
              </Button>
              {confirm.kind === 'unfollow' || confirm.kind === 'cancel' ? (
                <Button variant={confirm.kind === 'unfollow' ? 'danger' : 'solid'} busy={busy} onClick={doUnfollow}>
                  {confirm.kind === 'unfollow' ? 'Unfollow' : 'Cancel request'}
                </Button>
              ) : (
                <Button variant={confirm.kind === 'delete' ? 'danger' : 'solid'} busy={busy} onClick={() => act(confirm.kind, confirm.event)}>
                  {{ publish: 'Publish', restore: 'Restore', delete: 'Delete forever' }[confirm.kind]}
                </Button>
              )}
            </>
          ) : null
        }
      >
        <p className={s.confirmText}>
          {confirm?.kind === 'unfollow'
            ? `${first}'s stories for followers will stop opening for you. You can ask to follow again later.`
            : confirm?.kind === 'cancel'
              ? `${first} will no longer see your request to follow.`
              : confirm?.kind === 'publish'
                ? 'It opens for the audience you picked for it.'
                : confirm?.kind === 'restore'
                  ? 'It goes back to where it was before you moved it to the trash.'
                  : confirm?.kind === 'delete'
                    ? 'It is gone for good. This cannot be undone.'
                    : ''}
        </p>
      </Dialog>

      <BlockDialog open={blocking} first={first} busy={busy} onCancel={() => setBlocking(false)} onConfirm={doBlock} />
      <UnblockDialog open={unblocking} first={first} busy={busy} onCancel={() => setUnblocking(false)} onConfirm={doUnblock} />

      {relOpen ? (
        <RelationshipProposalModal
          isOpen={relOpen}
          onClose={() => setRelOpen(false)}
          otherUser={profile}
          onSuccess={() => {
            setRelOpen(false)
            follow.reload()
          }}
        />
      ) : null}
    </div>
  )
}
