// The Tools tab (owner: ADMIN), loaded only when the tab opens. One page of sections, each
// closed until it is opened: Feedback, Stories, Admins, Demo account, AI model and Design
// drafts. tools.js lists everything the classic admin pages did and where it is now.
// At rest the tab asks one thing, GET /admin/stats, for the counts on the closed sections;
// a section loads its own list (or setting) only when it opens, and loads it again when it
// is opened again. ?section=feedback opens and scrolls to a section; the classic addresses
// /admin/users, /admin/events and /admin/feedback land on Admins, Stories and Feedback.
import { useEffect, useId, useRef, useState } from 'react'
import { useToast } from '../../components/Toast.jsx'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Field } from '../ui/Field.jsx'
import { Icon } from '../ui/Icon.jsx'
import { Loading, Skeleton } from '../ui/Skeleton.jsx'
import { cx } from '../ui/cx.js'
import { LoadError } from '../account/LoadError.jsx'
import { Row } from '../account/Row.jsx'
import { getAiModel, getDemo, getStats, putAiModel, putDemoPassword, useResource } from './api.js'
import { ago, stamp } from './time.js'
import { DRAFT_PAGES, SECTIONS, demoPasswordProblem, modelBlocked, providerLabel, sectionCount } from './tools.js'
import { changeError } from './ToolsParts.jsx'
import Feedback from './ToolsFeedback.jsx'
import Stories from './ToolsStories.jsx'
import Admins from './ToolsAdmins.jsx'
import t from './Tools.module.css'

// the server writes naive UTC times (datetime.utcnow().isoformat())
const utc = (x) => (x && !/Z|[+-]\d\d:\d\d$/.test(x) ? `${x}Z` : x)

export default function Tools({ section, onSection }) {
  const [statsNonce, setStatsNonce] = useState(0)
  const stats = useResource(`stats|${statsNonce}`, (signal) => getStats(signal))
  const [open, setOpen] = useState(() => new Set(section ? [section] : []))
  const refreshCounts = () => setStatsNonce((n) => n + 1)

  // ?section= on arrival (a classic address, or a link): it is open already; bring it into
  // view once. Opening a section here later changes the URL but never scrolls.
  const arrivedAt = useRef(section)
  useEffect(() => {
    const key = arrivedAt.current
    if (!key) return undefined
    const raf = requestAnimationFrame(() => document.getElementById(`tools-${key}`)?.scrollIntoView({ block: 'start' }))
    return () => cancelAnimationFrame(raf)
  }, [])

  const toggle = (key) => {
    const opening = !open.has(key)
    setOpen((o) => {
      const n = new Set(o)
      if (opening) n.add(key)
      else n.delete(key)
      return n
    })
    if (opening) onSection?.(key)
    else if (section === key) onSection?.(null)
  }

  const body = {
    feedback: <Feedback onChanged={refreshCounts} />,
    stories: <Stories onChanged={refreshCounts} />,
    admins: <Admins onChanged={refreshCounts} />,
    demo: <Demo />,
    ai: <AiModel />,
    drafts: <Drafts />,
  }
  return (
    <div className={t.tools} data-ui="admin-tools">
      {SECTIONS.map((x) => (
        <ToolSection key={x.key} id={x.key} title={x.title} note={x.note} count={sectionCount(x.key, stats.data)} open={open.has(x.key)} onToggle={() => toggle(x.key)}>
          {body[x.key]}
        </ToolSection>
      ))}
    </div>
  )
}

/** One section: a header that opens and closes it, and what it holds once open. */
function ToolSection({ id, title, note, count, open, onToggle, children }) {
  const bodyId = useId()
  return (
    <section id={`tools-${id}`} className={cx(t.section, open && t.open)} data-ui={`tools-${id}`} data-open={open || undefined}>
      <h2 className={t.h2}>
        <button type="button" className={t.toggle} aria-expanded={open} aria-controls={bodyId} onClick={onToggle} data-ui="tools-toggle">
          <span className={t.toggleWords}>
            <span className={t.title}>{title}</span>
            <span className={t.note}>{note}</span>
          </span>
          {count ? (
            <Chip size="sm" wash={count.wash} className={t.count}>
              {count.text}
            </Chip>
          ) : null}
          <Icon name="chevron-down" size={22} className={t.chev} />
        </button>
      </h2>
      {open ? (
        <div id={bodyId} className={t.body}>
          {children}
        </div>
      ) : null}
    </section>
  )
}

function PanelLoading({ rows = 2 }) {
  return (
    <Loading label="Loading" className={t.skeletons}>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} h={64} r={14} />)}
    </Loading>
  )
}

// ---------------------------------------------------------------- Demo account
/** The demo sign-in's account, and a new password for it. The password is never shown back,
 * kept, logged or put in a URL; the field empties once it is saved. */
function Demo() {
  const { showToast } = useToast() || { showToast: () => {} }
  const [nonce, setNonce] = useState(0)
  const r = useResource(`demo|${nonce}`, (signal) => getDemo(signal))
  const [pw, setPw] = useState('')
  const [problem, setProblem] = useState(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const d = r.data

  const submit = async (e) => {
    e.preventDefault()
    const p = demoPasswordProblem(pw)
    setProblem(p)
    setDone(false)
    if (p) return
    setBusy(true)
    try {
      await putDemoPassword(pw)
      setPw('')
      setDone(true)
      showToast('Demo password changed', 'success')
      setNonce((n) => n + 1)
    } catch (err) {
      setProblem(changeError(err))
    } finally {
      setBusy(false)
    }
  }

  if (r.error && !d) return <LoadError title="The demo account did not load." onRetry={() => setNonce((n) => n + 1)} retrying={r.loading} as="h3" className={t.state} />
  if (!d) return <PanelLoading />
  if (!d.configured) {
    return (
      <p className={t.inlineNote} data-ui="demo-none">
        <Icon name="info" size={18} /> No demo account is set up: no member is marked as the demo account on the server.
      </p>
    )
  }
  return (
    <div className={t.panel} data-ui="tools-demo-panel">
      <dl className={t.facts}>
        <div>
          <dt>Username</dt>
          <dd>@{d.username}</dd>
        </div>
        {d.email ? (
          <div>
            <dt>Email</dt>
            <dd>{d.email}</dd>
          </div>
        ) : null}
        <div>
          <dt>Last changed</dt>
          <dd>{d.updated_at ? `${ago(utc(d.updated_at))} (${stamp(utc(d.updated_at))})` : 'Not known'}</dd>
        </div>
      </dl>
      <form className={t.form} method="post" onSubmit={submit} noValidate data-ui="demo-form">
        <Field label="New password" hint="At least 4 characters. Anyone using the demo sign-in needs it, so tell them the new one." error={problem}>
          <input
            type="password"
            name="demo-new-password"
            value={pw}
            onChange={(e) => {
              setPw(e.target.value)
              setDone(false)
              if (problem) setProblem(null)
            }}
            autoComplete="new-password"
            spellCheck={false}
            autoCapitalize="off"
            maxLength={200}
            data-ui="demo-password"
          />
        </Field>
        <div className={t.formFoot}>
          {done ? <span className={t.savedNote} role="status">Changed</span> : null}
          <Button type="submit" size="sm" busy={busy} data-ui="demo-save">Change password</Button>
        </div>
      </form>
    </div>
  )
}

// ---------------------------------------------------------------- AI model
/** The model that helps write stories. A choice saves at once; if the server says no, the
 * old one comes back and the line under the list says why. */
function AiModel() {
  const { showToast } = useToast() || { showToast: () => {} }
  const [nonce, setNonce] = useState(0)
  const r = useResource(`ai|${nonce}`, (signal) => getAiModel(signal))
  const [current, setCurrent] = useState(null)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const d = r.data
  const value = current ?? d?.current_model
  const legend = useId()

  const choose = async (m) => {
    if (m.id === value || busy) return
    const before = value
    setCurrent(m.id)
    setBusy(m.id)
    setError(null)
    try {
      await putAiModel(m.id)
      showToast(`Stories now use ${m.name}`, 'success')
    } catch (e) {
      setCurrent(before)
      setError(changeError(e))
    } finally {
      setBusy(null)
    }
  }

  if (r.error && !d) return <LoadError title="The AI model did not load." onRetry={() => setNonce((n) => n + 1)} retrying={r.loading} as="h3" className={t.state} />
  if (!d) return <PanelLoading rows={3} />
  return (
    <div className={t.panel} data-ui="tools-ai-panel">
      <fieldset className={t.group} aria-describedby={!d.has_openrouter_key ? legend : undefined}>
        <legend className="a-sr">The model that helps write stories</legend>
        <div className={t.options}>
          {d.available_models.map((m) => {
            const blocked = modelBlocked(m, d)
            return (
              <label key={m.id} className={cx(t.option, blocked && t.optionOff)} data-ui="ai-option">
                <input type="radio" name="ai-model" value={m.id} checked={value === m.id} disabled={blocked || (busy != null && busy !== m.id)} onChange={() => choose(m)} />
                <span className={t.optionWords}>
                  <span className={t.optionName}>{m.name}</span>
                  <span className={t.optionNote}>{providerLabel(m.provider)}{blocked ? ' · needs the OpenRouter key' : ''}</span>
                </span>
                {busy === m.id ? <span className={t.savedNote}>Saving…</span> : null}
              </label>
            )
          })}
        </div>
      </fieldset>
      {error ? <p className={t.errorLine} role="alert">{error}</p> : null}
      {!d.has_openrouter_key ? (
        <p id={legend} className={t.quiet}>
          OpenRouter models need <code className={t.mono}>OPENROUTER_API_KEY</code> in the server’s settings on Vercel.
        </p>
      ) : null}
    </div>
  )
}

// ---------------------------------------------------------------- Design drafts
/** The old dashboard's projects: earlier designs, still at their addresses. */
function Drafts() {
  return (
    <div className={t.rows} data-ui="tools-drafts-panel">
      {DRAFT_PAGES.map((p) => (
        <Row key={p.to} label={p.label} note={p.note} to={p.to} />
      ))}
    </div>
  )
}
