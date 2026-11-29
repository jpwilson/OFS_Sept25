// The film (owner: film): the hero and the pinned, scroll-driven opening sequence.
//
// Poster-first. The server and the first client render draw a column of finished posters,
// one <section> per scene (mode 'poster'). Once mounted, if motion is allowed, the film
// switches to 'pinned': the wrapper becomes STAGE_SVH tall with one sticky viewport, the
// scenes stack inside it, and engine.js plays the arrivals around each poster. Reduced
// motion, no script, a very short screen or an engine error all leave the posters standing.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FILM_IDS, HUD, SR, TETONS as TC, YEAR } from '../content/film.js'
import { TETONS as TETONS_SAMPLE, YEARS, ageLabel } from '../content/film.sample.js'
import { onFrame, prefersReducedMotion, refreshScroll, scrollToId, scrollToY, stageProgress } from '../lib/scroll.js'
import { Icon } from '../ui/index.js'
import { showTetonsDay } from './beats.js'
import { FilmEngine } from './engine.js'
import { fit } from './fit.js'
import { canPinAt } from './mode.js'
import { App, End, Ours } from './scenes/Finale.jsx'
import { Hero } from './scenes/Hero.jsx'
import { Kitchen } from './scenes/Kitchen.jsx'
import { Race } from './scenes/Race.jsx'
import { Coast, Tetons, World } from './scenes/Trips.jsx'
import { Wedding } from './scenes/Wedding.jsx'
import { Year } from './scenes/Year.jsx'
import s from './stage.module.css'
import { ANCHOR, CHAPTER_COUNT, STAGE_SVH, sceneAt, tetonsDayAt } from './timeline.js'

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect
const two = (n) => String(n).padStart(2, '0')

/**
 * The small viewport's height (100svh): the screen with the browser's toolbar showing, which the
 * pinned stage is sized by (--sh). Unlike innerHeight it stays put when a phone's toolbar slides
 * away or comes back, so the film does not change mode as the visitor scrolls (mode.js).
 * Read from #ofsl-svh, a hidden 100svh box (100vh where svh is not known).
 */
function smallViewportHeight() {
  let el = document.getElementById('ofsl-svh')
  if (!el) {
    el = document.createElement('div')
    el.id = 'ofsl-svh'
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100vh;visibility:hidden;pointer-events:none'
    el.style.height = '100svh'
    document.body.appendChild(el)
  }
  return el.offsetHeight || window.innerHeight
}

function canPin() {
  return canPinAt({
    width: window.innerWidth,
    height: smallViewportHeight(),
    reduced: prefersReducedMotion(),
    poster: import.meta.env.DEV && /[?&]film=poster\b/.test(window.location.search),
  })
}

/**
 * Where the visitor is against the film, to keep them there when its layout changes (a phone
 * turned): above it (null: nothing above the film moves), on one of its scenes, or on a section
 * after it (that section, and how far into it as a share of its height: it reflows too).
 */
function placeOf(el, e) {
  const r = el.getBoundingClientRect()
  const vh = window.innerHeight
  if (r.top > 0) return null
  if (r.bottom < vh / 2) {
    for (let n = el.nextElementSibling; n; n = n.nextElementSibling) {
      const b = n.getBoundingClientRect()
      if (b.bottom > 0 && b.height > 0) return { next: n, at: -b.top / b.height }
    }
    return null
  }
  if (e) return { scene: sceneAt(e.S) }
  for (const sc of el.querySelectorAll('[data-scene]')) {
    const b = sc.getBoundingClientRect()
    if (b.top <= vh / 2 && b.bottom > vh / 2) return { scene: sc.getAttribute('data-scene') }
  }
  return null
}

/** Put the visitor back at the place placeOf() recorded, in the film's new layout. */
function land(was, toScene) {
  if (!was) return
  if (was.next && was.next.isConnected) {
    const b = was.next.getBoundingClientRect()
    scrollToY(b.top + window.scrollY + was.at * b.height, { immediate: true })
  } else if (was.scene) toScene(was.scene)
}

function Hud({ onJump }) {
  return (
    <div className={s.hud}>
      <p className={s.counter} data-f="hud:counter" aria-hidden="true">
        <b data-f="hud:num">{two(1)}</b>
        <span>/ {two(CHAPTER_COUNT)}</span>
      </p>
      <div className={s.railSlot}>
        <nav className={s.rail} data-f="hud:rail" aria-label={HUD.railLabel}>
          {HUD.rail.map((r, i) => (
            <a key={r.key} className={s.chip} href={r.href} data-f={`rail:${r.key}`} onClick={(e) => onJump(e, r.key)}>
              <span className={s.chipDot} data-wash={r.wash}>
                {r.key === 'app' ? <Icon name="play" size={14} /> : <b>{two(i + 1)}</b>}
              </span>
              <span>{r.label}</span>
            </a>
          ))}
        </nav>
      </div>
    </div>
  )
}

export function Film() {
  const [mode, setMode] = useState('poster')
  const section = useRef(null)
  const pin = useRef(null)
  const engine = useRef(null)
  const failed = useRef(false)
  const before = useRef(null)
  const place = useRef(null)
  // settled: the script has decided to leave the posters standing (see stage.module.css, hero.module.css)
  const [settled, setSettled] = useState(false)

  // Decide the mode once mounted, and again when the motion preference or the screen changes.
  useIso(() => {
    let first = true
    // Where the visitor is, noted at every scroll: by the time a resize is reported the page has
    // already reflowed at the new size, so the place must be the one from before it.
    const note = () => {
      if (section.current) place.current = placeOf(section.current, engine.current)
    }
    const decide = () => {
      const next = !failed.current && canPin() ? 'pinned' : 'poster'
      const el = section.current
      if (first) note()
      // Keep the visitor's place for the other layout. The address's film link counts only on the
      // first decision: later it is stale (the visitor has scrolled on since).
      if (el && el.dataset.mode !== next) before.current = { ...place.current, from: el.dataset.mode, hash: first }
      first = false
      setMode(next)
      setSettled(next === 'poster')
    }
    decide()
    const mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null
    if (mq && mq.addEventListener) mq.addEventListener('change', decide)
    window.addEventListener('resize', decide)
    window.addEventListener('scroll', note, { passive: true })
    return () => {
      if (mq && mq.removeEventListener) mq.removeEventListener('change', decide)
      window.removeEventListener('resize', decide)
      window.removeEventListener('scroll', note)
      const probe = document.getElementById('ofsl-svh')
      if (probe) probe.remove()
    }
  }, [])

  // The poster column fits its chapters to a short screen too (pinned, the engine does it).
  useIso(() => {
    if (mode !== 'poster' || !pin.current) return undefined
    const el = pin.current
    const refit = () => {
      try {
        fit(el)
      } catch (err) {
        console.warn('[film] fit failed', err)
      }
    }
    refit()
    // Back from the film: land on the poster of the scene that was on stage.
    const was = before.current && before.current.from === 'pinned' ? before.current : null
    if (was) {
      before.current = null
      refreshScroll() // the page just shrank
      land(was, (k) => {
        const sc = el.querySelector(`[data-scene="${k}"]`)
        if (sc) scrollToY(sc.getBoundingClientRect().top + window.scrollY, { immediate: true })
      })
    }
    window.addEventListener('resize', refit)
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit)
    return () => window.removeEventListener('resize', refit)
  }, [mode])

  useIso(() => {
    if (mode !== 'pinned' || !section.current || !pin.current) return undefined
    const fail = (err) => {
      console.error('[film] engine failed; showing the posters instead', err)
      failed.current = true
      setMode('poster')
      setSettled(true)
    }
    let e
    try {
      e = new FilmEngine(section.current, pin.current, {
        rail: HUD.rail,
        tetonsDays: TETONS_SAMPLE.days.map((d) => d.place),
        // chapter 07: the label and the lit categories for each of the five ages
        years: { labels: YEARS.map(ageLabel), chips: YEARS.map((y) => y.photos.map((p) => YEAR.categories.indexOf(p.category))) },
      })
    } catch (err) {
      fail(err)
      return undefined
    }
    engine.current = e
    // The posters were a column; the film is one tall stage. Keep the visitor on the same scene.
    const was = before.current && before.current.from === 'poster' ? before.current : null
    if (was) before.current = null
    const hash = window.location.hash.slice(1)
    refreshScroll() // the page just grew: let the scroller measure it before any jump
    if (was && was.hash && hash && Object.values(FILM_IDS).includes(hash)) scrollToId(hash, { immediate: true })
    else land(was, (k) => k !== 'hero' && e.jump(k, true))
    const run = (frame) => {
      const el = section.current
      if (!el || failed.current) return
      const r = el.getBoundingClientRect()
      if (r.bottom < -frame.vh || r.top > frame.vh * 2) return
      try {
        e.frame(stageProgress(el, e.H), frame)
      } catch (err) {
        fail(err)
      }
    }
    // one frame now, before the browser paints the stacked scenes
    run({ scrollY: window.scrollY, vh: window.innerHeight, vw: window.innerWidth, time: performance.now() })
    const off = onFrame(run)
    refreshScroll()
    return () => {
      off()
      e.destroy()
      engine.current = null
      refreshScroll()
    }
  }, [mode])

  // A tap on a Tetons day chip or stop: the film glides to that day; as posters, the poster shows it.
  useEffect(() => {
    const el = section.current
    if (!el) return undefined
    const onTap = (ev) => {
      const t = ev.target && ev.target.closest ? ev.target.closest('[data-tetons-day]') : null
      if (!t) return
      const d = Number(t.getAttribute('data-tetons-day'))
      if (engine.current) engine.current.glide(tetonsDayAt(d))
      else showTetonsDay(t.closest('[data-scene]'), d, TC.day, TETONS_SAMPLE.days.map((x) => x.place))
    }
    el.addEventListener('click', onTap)
    return () => el.removeEventListener('click', onTap)
  }, [])

  const pinned = mode === 'pinned'
  const ids = pinned ? {} : FILM_IDS
  const onJump = (ev, key) => {
    if (!engine.current) return
    ev.preventDefault()
    engine.current.jump(key)
  }

  return (
    <section
      ref={section}
      id="lp-film"
      className={s.film}
      data-mode={mode}
      data-settled={settled && !pinned ? '' : undefined}
      aria-label={HUD.filmLabel}
      style={pinned ? { height: `calc(var(--sh) * ${STAGE_SVH / 100})` } : undefined}
    >
      {pinned
        ? Object.keys(ANCHOR).map((k) => <i key={k} id={FILM_IDS[k]} className={s.anchor} style={{ top: `calc(var(--sh) * ${ANCHOR[k] / 100})` }} aria-hidden="true" />)
        : null}
      <div ref={pin} className={s.pin}>
        <Hero />
        <Coast id={ids.trips} />
        <Tetons id={ids.tetons} />
        <World />
        <Wedding id={ids.wedding} />
        <Kitchen id={ids.home} />
        <Race id={ids.race} />
        <Year id={ids.year} />
        <Ours id={ids.finale} />
        <App id={ids.app} />
        <End />
        <div className={s.rim} data-f="rim" aria-hidden="true" />
        {/* Off-stage scenes are hidden while the film is pinned, so their words are listed once here. */}
        {pinned ? (
          <div className="l-sr">
            <p>{SR.intro}</p>
            <ol>
              {SR.chapters.map((c) => (
                <li key={c.head}>
                  {c.head} {c.body}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        <Hud onJump={onJump} />
      </div>
    </section>
  )
}

