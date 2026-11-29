// The story itself (owner: STORY). Used by the story page, the creation flow's preview and
// (through its anchors) the journey map.
//
// <StoryView event images locations extras mode="read|preview|share" parsed? journey? activeStopId? />
//   event:   GET /events/{id} response, or a local draft in the same shape (CREATE's preview)
//   extras:  useStoryExtras(...) result, or null in preview
//   mode:    read (signed in), preview (creation flow: no likes, comments or counts),
//            share (a share link: likes and comments replaced by `social`, the sign-up prompt)
//   parsed, journey: optional; computed when absent
// Optional, for the page that hosts it (all may be left out):
//   bodyRef        ref on the story text (the element useJourneySync and useReading watch)
//   aside          node beside the text on desktop (the journey panel); rail: node left of it
//   afterHeader    node between the header and the text (the phone journey card)
//   onShowStop(id) "Map" on a stop header      onContents() desktop Contents button
//   authorItems    [{label, onClick|to, icon, danger}] for the author's menu;  onShare()
//   hideMedia, me (the signed-in user), onSignIn(), social (node), coverRef, authorFace
// Every stop header and every located photo carries data-stop-id.
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { mediaKey, parseStory } from '../lib/storyBlocks.js'
import { buildJourney } from '../lib/journey.js'
import { useMediaStats } from '../lib/data.js'
import { useToast } from '../../components/Toast.jsx'
import { cx } from '../ui/cx.js'
import StoryHeader from './StoryHeader.jsx'
import StoryBody, { MediaContext } from './StoryBody.jsx'
import Gallery from './Gallery.jsx'
import Likes from './Likes.jsx'
import Comments from './Comments.jsx'
import s from './StoryView.module.css'

const Lightbox = lazy(() => import('./Lightbox.jsx'))

/** Where the cover sits among the story's photos, or -1: the same path, else the same file
 *  name (the two tests parseStory makes to match a photo to its event_images row). */
function coverIndex(cover, media) {
  if (!cover) return -1
  const key = mediaKey(cover)
  const file = key.split('/').pop() || ''
  const byPath = media.findIndex((m) => m.kind === 'image' && mediaKey(m.src) === key)
  if (byPath >= 0 || !file) return byPath
  return media.findIndex((m) => m.kind === 'image' && (mediaKey(m.src).split('/').pop() || '') === file)
}

export default function StoryView({
  event, images, mode = 'read', extras, parsed: parsedIn, journey: journeyIn, activeStopId,
  bodyRef: bodyRefIn, aside, rail, afterHeader, onShowStop, onContents, authorItems, onShare, hideMedia, me, onSignIn, social, coverRef, authorFace, isAuthor, shareToken,
}) {
  const parsed = useMemo(() => parsedIn || parseStory(event?.description || '', images || event?.event_images || []), [parsedIn, event, images])
  const journey = useMemo(() => (journeyIn !== undefined ? journeyIn : buildJourney(event, parsed)), [journeyIn, event, parsed])
  const ownBody = useRef(null)
  const bodyRef = bodyRefIn || ownBody
  let toast = {}
  try {
    toast = useToast() // the app's toasts; absent only outside the app's providers
  } catch {
    /* no provider */
  }
  const read = mode === 'read'
  const social_ = mode !== 'preview'

  // photo reactions: fetched when the text comes near the screen, not on load (PLAN 2.5)
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!read || near) return
    const el = bodyRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return setNear(true)
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [read, near, bodyRef])
  const mediaIds = useMemo(() => (near ? parsed.media.map((m) => m.imageId).filter((x) => x != null) : []), [near, parsed])
  const ms = useMediaStats(mediaIds, shareToken)
  // a photo's comment count, once its thread has been opened, is the thread's own length
  const [talkN, setTalkN] = useState({})
  const onCommentCount = useCallback((imageId, n) => setTalkN((x) => (x[imageId] === n ? x : { ...x, [imageId]: n })), [])
  const stats = useMemo(() => {
    const ids = Object.keys(talkN)
    if (!ids.length) return ms.stats
    const m = { ...ms.stats }
    for (const k of ids) m[k] = { ...(m[k] || {}), comment_count: talkN[k] }
    return m
  }, [ms.stats, talkN])
  const react = useCallback(
    async (imageId, type) => {
      try {
        if (type) await ms.react(imageId, type)
        else await ms.unreact(imageId)
      } catch {
        toast.showToast?.('That reaction did not save. Try again.', 'error')
      }
    },
    [ms.react, ms.unreact],
  )

  // the lightbox shows every photo and clip, in story order
  // (withCover: opened from the cover, which is not placed in the text, so it leads the set as
  // photo 1: either a photo only in the gallery, which parseStory lists last, or not one of
  // the story's photos at all. A cover placed in the text opens where it stands.)
  const [lb, setLb] = useState({ open: false, index: 0, loaded: false, withCover: false })
  const openAt = useCallback((i) => setLb({ open: true, index: i, loaded: true, withCover: false }), [])
  const openId = useCallback((id) => openAt(Math.max(0, parsed.media.findIndex((m) => m.id === id))), [parsed, openAt])
  const coverUrl = event?.cover_image_url
  const coverAt = useMemo(() => coverIndex(coverUrl, parsed.media), [coverUrl, parsed])
  const coverInText = coverAt >= 0 && parsed.media[coverAt]?.inBody !== false
  const openCover = useCallback(
    () => (coverInText ? openAt(coverAt) : setLb({ open: true, index: 0, loaded: true, withCover: true })),
    [coverInText, coverAt, openAt],
  )
  const lbMedia = useMemo(() => {
    if (!lb.withCover || !coverUrl) return parsed.media
    if (coverAt >= 0) return [parsed.media[coverAt], ...parsed.media.filter((_, i) => i !== coverAt)]
    return [{ id: 'cover', imageId: null, kind: 'image', src: coverUrl, poster: null, caption: '', alt: event?.title || '', w: null, h: null, lat: null, lng: null, ts: null }, ...parsed.media]
  }, [lb.withCover, coverUrl, coverAt, parsed, event?.title])

  const ctx = useMemo(
    () => ({ stats, react: social_ ? react : null, canReact: read && !!me, open: openId, journey, onSignIn }),
    [stats, react, social_, read, me, openId, journey, onSignIn],
  )

  const onLike = useCallback(async () => {
    if (!read) return onSignIn?.()
    if (!me) return onSignIn?.()
    try {
      await extras.actions.toggleLike()
    } catch {
      toast.showToast?.('That like did not save. Try again.', 'error')
    }
  }, [read, me, extras, onSignIn])

  const scrollToComments = () => document.getElementById('ofsa-comments')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

  if (!event) return null
  const layout = aside ? 'split' : rail ? 'rail' : 'single'
  const commentActions = extras
    ? {
        comment: extras.actions.comment,
        // the server deletes the comment's replies with it: reload so the list and every count match
        deleteComment: async (id) => {
          await extras.actions.deleteComment(id)
          extras.actions.reload()
        },
        react: extras.actions.reactToComment,
        unreact: extras.actions.unreactComment,
      }
    : null
  const photos = parsed.media.length

  return (
    <MediaContext.Provider value={ctx}>
      <article className={s.story} data-ui="story-view" data-mode={mode} data-layout={layout}>
        <StoryHeader
          event={event}
          mode={mode}
          extras={extras ? { ...extras, onLike } : null}
          isAuthor={isAuthor}
          authorItems={authorItems}
          onShare={onShare}
          onComments={scrollToComments}
          onContents={layout === 'split' ? onContents : null}
          onSignIn={onSignIn}
          coverRef={coverRef}
          authorFace={authorFace}
          onOpenCover={openCover}
        />
        {afterHeader}
        <div className={s.layout} data-layout={layout}>
          {rail ? <aside className={s.rail}>{rail}</aside> : null}
          <StoryBody parsed={parsed} journey={journey} activeStopId={activeStopId} onShowStop={onShowStop} hideMedia={hideMedia} bodyRef={bodyRef} />
          {aside ? <aside className={s.aside} aria-label="The journey">{aside}</aside> : null}
        </div>

        {social_ && photos > 1 ? (
          <section className={s.photos} id="ofsa-photos" aria-labelledby="ofsa-photos-h">
            <div className={s.sectionHead}>
              <h2 id="ofsa-photos-h" className={s.h}>All photos</h2>
              <span className={cx(s.count, 'a-mono')}>{photos}</span>
            </div>
            <Gallery media={parsed.media} onOpen={openAt} stats={stats} />
          </section>
        ) : null}

        {social_ ? (
          social || (extras ? (
            <section className={s.social} id="ofsa-comments">
              <div className={s.commentsCol}>
                <div className={s.sectionHead}>
                  <h2 className={s.h}>Comments</h2>
                  {extras.comments.length ? <span className={cx(s.count, 'a-mono')}>{extras.comments.length}</span> : null}
                </div>
                {extras.error && !extras.comments.length ? (
                  <p className={s.err} role="alert">
                    The comments did not load. <button type="button" onClick={extras.actions.reload}>Try again</button>
                  </p>
                ) : (
                  <Comments
                    comments={extras.comments}
                    me={me}
                    authorId={event.author_id}
                    canWrite={read && !!me}
                    onSignIn={onSignIn}
                    actions={commentActions}
                    placeholder={`Say something to ${(event.author_full_name || event.author_username || '').split(' ')[0] || 'the author'}`}
                    empty="No comments yet. Say something kind."
                  />
                )}
              </div>
              <div className={s.likesCol}>
                <Likes likes={extras.likes} onToggle={onLike} />
              </div>
            </section>
          ) : null)
        ) : null}
      </article>
      {lb.loaded ? (
        <Suspense fallback={null}>
          <Lightbox
            open={lb.open}
            index={lb.index}
            media={lbMedia}
            onClose={() => setLb((x) => ({ ...x, open: false }))}
            onIndex={(i) => setLb((x) => ({ ...x, index: i }))}
            stats={stats}
            onCommentCount={onCommentCount}
            react={social_ && mode === 'read' ? react : null}
            canReact={read && !!me}
            onSignIn={onSignIn}
            journey={journey}
            me={me}
            canComment={read && !!me}
            shareToken={shareToken}
          />
        </Suspense>
      ) : null}
    </MediaContext.Provider>
  )
}
