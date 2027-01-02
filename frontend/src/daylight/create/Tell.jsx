// After the photos: talk about it, type instead, or just use the photos. Then the story is
// written, saved as a draft and opened (owner: CREATE). One thing on screen at a time:
//   ask        the mic, Type instead, Just use the photos
//   recording  listening, and Done. Nothing else
//   typing     a box, and Make my story
//   making     what is happening, step by step
//   stuck      what went wrong and the ways on (a recording is never thrown away)
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { Head } from '../ui/Head.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Spinner } from '../ui/Spinner.jsx'
import { cx } from '../ui/cx.js'
import { dateRange, plural } from '../lib/format.js'
import { useChrome } from '../shell/chrome.js'
import { useMaker } from './maker.js'
import { clock, useRecorder } from './useRecorder.js'
import { useLeaveGuard } from './useLeaveGuard.js'
import s from './Tell.module.css'

const MIC_TROUBLE = {
  denied: 'The microphone is blocked for this site. Allow it in your browser settings, or type instead.',
  nodevice: 'No microphone was found. You can type instead.',
  unsupported: 'This browser cannot record here. You can type instead.',
  error: 'The recording could not start. Try again, or type instead.',
}
const LAST_SECONDS = 30

function Wall({ photos }) {
  const shown = photos.filter((p) => p.url).slice(0, 8)
  const more = photos.length - shown.length
  if (!shown.length) return null
  return (
    <ul className={s.wall} aria-hidden="true">
      {shown.map((p) => <li key={p.id}><img src={p.url} alt="" /></li>)}
      {more > 0 ? <li className={cx(s.more, 'a-mono')}>+{more}</li> : null}
    </ul>
  )
}

function Listening({ rec }) {
  const left = rec.maxSeconds - rec.seconds
  return (
    <section className={s.stage} data-ui="recording" aria-label="Recording">
      <p className={s.listening} role="status"><span className={s.dot} aria-hidden="true" /> Listening</p>
      <span className={s.wave} aria-hidden="true">
        {rec.levels.map((l, i) => <span key={i} style={{ transform: `scaleY(${Math.max(0.06, l)})` }} />)}
      </span>
      <p className={cx(s.clock, 'a-mono')}>{left <= LAST_SECONDS ? `${left} seconds left` : clock(rec.seconds)}</p>
      <Button size="lg" icon="check" onClick={rec.stop} className={s.big} data-ui="mic-done">Done</Button>
    </section>
  )
}

const STEPS = [
  ['listening', 'Listening to what you said'],
  ['uploads', 'Uploading your photos'],
  ['places', 'Finding the places'],
  ['writing', 'Writing your story'],
  ['saving', 'Putting it all together'],
]
function Making({ maker, state, spoke }) {
  const { step } = state.make
  const at = STEPS.findIndex(([k]) => k === step)
  const u = maker.uploadCounts()
  return (
    <section className={s.stage} data-ui="making" aria-busy="true">
      <Head as="h1" size="page" before="Making your" mark="story" after="." />
      <ol className={s.steps} role="status">
        {STEPS.filter(([k]) => (k !== 'listening' || spoke) && (k !== 'writing' || maker.canUseAI)).map(([k, label]) => {
          const i = STEPS.findIndex(([x]) => x === k)
          const status = i < at ? 'done' : i === at ? 'now' : 'next'
          return (
            <li key={k} data-status={status}>
              <span className={s.tick} aria-hidden="true">{status === 'done' ? <Icon name="check" size={16} /> : status === 'now' ? <Spinner size={18} /> : null}</span>
              {label}
              {k === 'uploads' && status === 'now' ? <span className={cx(s.count, 'a-mono')}>{u.done} of {u.total}</span> : null}
            </li>
          )
        })}
      </ol>
      <p className={s.soft}>{step === 'writing' ? 'This is the longest part, often a minute or so. Keep this page open.' : 'Keep this page open.'}</p>
    </section>
  )
}

function Stuck({ maker, state, onType, onLeave }) {
  const { problem, error } = state.make
  const u = maker.uploadCounts()
  const missing = u.total - u.done
  const view = {
    voice: {
      title: 'We could not turn that into words.',
      body: `${error} Your recording is still here.`,
      actions: <><Button size="lg" onClick={() => maker.resume()} data-ui="retry">Try again</Button><Button size="lg" variant="ghost" icon="pen" onClick={onType}>Type instead</Button></>,
    },
    uploads: {
      title: u.done ? `${plural(missing, 'photo')} did not upload.` : 'Your photos did not upload.',
      body: 'Check your connection, then try again.',
      actions: <><Button size="lg" onClick={() => maker.resume()} data-ui="retry">Try again</Button>{u.done ? <Button size="lg" variant="ghost" onClick={() => maker.resume({ skip: true })}>Go on without {missing === 1 ? 'it' : 'them'}</Button> : null}</>,
    },
    save: {
      title: 'Your story did not save.',
      body: error,
      actions: <><Button size="lg" onClick={() => maker.resume()} data-ui="retry">Try again</Button><Button size="lg" variant="ghost" onClick={onLeave}>Leave</Button></>,
    },
  }[problem]
  return (
    <section className={s.stage} role="alert" data-ui="stuck">
      <h1 className={s.stuckT}>{view.title}</h1>
      <p className={s.sub}>{view.body}</p>
      <div className={s.actions}>{view.actions}</div>
    </section>
  )
}

export default function Tell({ maker, onLeave, leaveLabel = 'Leave' }) {
  const state = useMaker(maker)
  const navigate = useNavigate()
  const { draft, make } = state
  const canTalk = maker.canUseAI
  const [typing, setTyping] = useState(!canTalk)
  const [text, setText] = useState('')
  const [spoke, setSpoke] = useState(false)
  const [leaving, setLeaving] = useState(null) // null | {to}
  const box = useRef(null)
  const rec = useRecorder({ onDone: (recording) => { setSpoke(true); maker.make({ recording }) } })

  // while it listens, Done is the only thing on the page
  const quiet = rec.state === 'recording'
  useChrome(quiet ? { tabBar: false, topBar: false, footer: false } : { tabBar: false, footer: false })

  const ask = (to = null) => setLeaving({ to })
  const leave = useLeaveGuard({ active: make.state !== 'done', onBack: () => ask(), onLink: ask })

  // the story is saved: on to its own page
  useEffect(() => {
    if (make.state !== 'done') return
    const { event, note, ai } = make.result
    leave(() => navigate(`/event/${event.slug || event.id}`, { replace: true, state: { made: { note, ai } } }))
  }, [make.state]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (make.state === 'done') return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [make.state])
  useEffect(() => { if (typing && canTalk) box.current?.focus() }, [typing, canTalk])

  const type = () => { rec.reset(); setTyping(true) }
  const submit = () => {
    setTyping(false)
    if (make.state === 'stuck') maker.resume({ text })
    else maker.make({ text })
  }

  let body
  if (quiet) body = <Listening rec={rec} />
  else if (typing) {
    body = (
      <form className={s.stage} onSubmit={(e) => { e.preventDefault(); submit() }} data-ui="typing">
        <Head as="h1" size="page" before="Tell us about" mark="it" after="." />
        <p className={s.sub} id="tell-hint">Who was there, what happened, the bit you will remember. A few lines is plenty.</p>
        <textarea ref={box} className={s.box} value={text} onChange={(e) => setText(e.target.value)} rows={7} maxLength={10000} aria-label="Your story in your own words" aria-describedby="tell-hint" data-ui="words-input" />
        <Button size="lg" type="submit" className={s.big} data-ui="make-story">{text.trim() ? 'Make my story' : 'Make it from just the photos'}</Button>
        {canTalk && make.state !== 'stuck' ? <Button variant="quiet" icon="mic" onClick={() => setTyping(false)}>Talk about it</Button> : null}
      </form>
    )
  } else if (make.state === 'stuck') body = <Stuck maker={maker} state={state} onType={type} onLeave={() => ask()} />
  else if (make.state !== 'idle') body = <Making maker={maker} state={state} spoke={spoke} />
  else {
    body = (
      <section className={s.stage} data-ui="tell">
        <Head as="h1" size="page" before="Now tell us about" mark="it" after="." />
        <p className={s.sub}>Just talk, as if you were telling a friend. Who was there, what happened, the bit you will remember.</p>
        <button type="button" className={s.mic} onClick={rec.start} disabled={rec.state === 'asking'} data-ui="mic">
          <span className={s.micDisc} aria-hidden="true"><Icon name="mic" size={44} /></span>
          <span>{rec.state === 'asking' ? 'Allow the microphone' : 'Talk about it'}</span>
        </button>
        {MIC_TROUBLE[rec.state] ? <p className={s.trouble} role="alert" data-ui="mic-trouble">{MIC_TROUBLE[rec.state]}</p> : null}
        <div className={s.actions}>
          <Button size="lg" variant="ghost" icon="pen" onClick={type} data-ui="type-instead">Type instead</Button>
          <Button variant="quiet" onClick={() => maker.make()} data-ui="just-photos">Just use the photos</Button>
        </div>
      </section>
    )
  }

  const facts = [plural(draft.photos.length, 'photo'), draft.start ? dateRange(draft.start, draft.end, { short: true }) : null, draft.place].filter(Boolean).join(' · ')
  return (
    <div className={s.page} data-ui="create-tell">
      <div className={s.in}>
        {quiet ? null : (
          <header className={s.top}>
            <p className={cx(s.facts, 'a-mono')} data-ui="photo-facts">{facts}</p>
            {make.state === 'idle' ? <Button variant="quiet" size="sm" onClick={() => ask()}>{leaveLabel}</Button> : null}
          </header>
        )}
        {body}
        {quiet ? null : <Wall photos={draft.photos} />}
      </div>
      <Dialog
        open={!!leaving}
        onClose={() => setLeaving(null)}
        title="Leave this story?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setLeaving(null)}>Stay</Button>
            <Button variant="danger" onClick={() => { const { to } = leaving; rec.cancel(); setLeaving(null); leave(to ? () => navigate(to) : onLeave) }} data-ui="leave-discard">Leave</Button>
          </>
        }
      >
        <p>It is not saved yet. Your photos stay on this device.</p>
      </Dialog>
    </div>
  )
}
