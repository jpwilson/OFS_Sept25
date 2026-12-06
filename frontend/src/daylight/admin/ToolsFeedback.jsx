// Tools: Feedback (owner: ADMIN). What members sent, newest first, filtered by status; a
// tap opens it in a sheet: the whole message, who sent it and from where, the attachment, its
// status, notes only admins see, and a reply the member sees under My feedback.
// GET /admin/feedback, PATCH /admin/feedback/{id} ({status} | {admin_notes} | {admin_reply}).
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button.jsx'
import { Chip } from '../ui/Chip.jsx'
import { Field } from '../ui/Field.jsx'
import { Sheet } from '../ui/Sheet.jsx'
import { getFeedback, patchFeedback } from './api.js'
import { ago, stamp } from './time.js'
import { FEEDBACK_FILTERS, FEEDBACK_STATUS, feedbackCountLine, feedbackKind, feedbackQuery, feedbackStatus, isVideo, senderName, utc } from './tools.js'
import { CountLine, ListState, Pager, changeError, useLast, useList } from './ToolsParts.jsx'
import t from './Tools.module.css'

const PAGE = 20

export default function Feedback({ onChanged }) {
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [openId, setOpenId] = useState(null)
  const query = feedbackQuery({ status, page, pageSize: PAGE })
  const list = useList(`feedback|${JSON.stringify(query)}`, (signal) => getFeedback(query, signal), (d) => d.feedback)
  const item = list.rows?.find((f) => f.id === openId) || null
  const filter = (v) => {
    setStatus(v)
    setPage(1)
  }
  const changed = (id, fields) => {
    list.patch(id, fields)
    onChanged?.()
  }

  return (
    <div className={t.panel} data-ui="tools-feedback-panel">
      <div className={t.chipRow} role="group" aria-label="Show feedback">
        {FEEDBACK_FILTERS.map((o) => (
          <Chip key={o.value || 'all'} selected={status === o.value} onClick={() => filter(o.value)}>
            {o.label}
          </Chip>
        ))}
      </div>
      <CountLine>{feedbackCountLine(list.total, status)}</CountLine>
      <ListState
        list={list}
        what="Feedback"
        ui="feedback-list"
        empty={{
          icon: 'comment',
          title: status ? `No ${feedbackStatus(status).label.toLowerCase()} feedback.` : 'No feedback yet.',
          body: status ? 'Try another status, or All.' : 'What members send from the feedback button shows up here.',
          action: status ? <Button variant="ghost" onClick={() => filter('')}>Show all</Button> : null,
        }}
      >
        <ul className={t.list}>
          {(list.rows || []).map((f) => (
            <li key={f.id} className={t.item}>
              <FeedbackRow f={f} onOpen={() => setOpenId(f.id)} />
            </li>
          ))}
        </ul>
        <Pager page={page} pageSize={PAGE} total={list.total} onPage={setPage} />
      </ListState>
      <FeedbackSheet item={item} onClose={() => setOpenId(null)} onChanged={changed} />
    </div>
  )
}

function FeedbackRow({ f, onOpen }) {
  const kind = feedbackKind(f.feedback_type)
  const st = feedbackStatus(f.status)
  return (
    <button type="button" className={t.itemBtn} onClick={onOpen} aria-haspopup="dialog" data-ui="feedback-item">
      <span className={t.itemTop}>
        <Chip size="sm" wash={kind.wash}>{kind.label}</Chip>
        <Chip size="sm" wash={st.wash}>{st.label}</Chip>
        {f.admin_reply ? <Chip size="sm" icon="check">Replied</Chip> : null}
        <span className={t.when}>{ago(utc(f.created_at))}</span>
      </span>
      <span className={t.itemTitle}>{senderName(f)}</span>
      <span className={t.preview}>{f.message}</span>
    </button>
  )
}

function FeedbackSheet({ item, onClose, onChanged }) {
  const f = useLast(item)
  return (
    <Sheet open={!!item} onClose={onClose} title={f ? `From ${senderName(f)}` : 'Feedback'}>
      {f ? <FeedbackDetail key={f.id} f={f} onChanged={onChanged} /> : null}
    </Sheet>
  )
}

function FeedbackDetail({ f, onChanged }) {
  const kind = feedbackKind(f.feedback_type)
  const [busy, setBusy] = useState(null) // 'status' | 'notes' | 'reply'
  const [errors, setErrors] = useState({})
  const [notes, setNotes] = useState(f.admin_notes || '')
  const [reply, setReply] = useState(f.admin_reply || '')
  const [saved, setSaved] = useState({})

  const save = async (what, patch, local = patch) => {
    setBusy(what)
    setErrors((e) => ({ ...e, [what]: null }))
    setSaved((x) => ({ ...x, [what]: false }))
    try {
      await patchFeedback(f.id, patch)
      onChanged(f.id, local)
      setSaved((x) => ({ ...x, [what]: true }))
    } catch (e) {
      setErrors((x) => ({ ...x, [what]: changeError(e) }))
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className={t.detail} data-ui="feedback-detail">
      <div className={t.itemTop}>
        <Chip size="sm" wash={kind.wash}>{kind.label}</Chip>
        <span className={t.when}>{stamp(utc(f.created_at))}</span>
      </div>
      <p className={t.message}>{f.message}</p>

      <dl className={t.facts}>
        <div>
          <dt>From</dt>
          <dd>
            {f.username ? (
              <>
                {f.display_name ? `${f.display_name} · ` : null}
                <Link to={`/profile/${f.username}`} className={t.link}>@{f.username}</Link>
              </>
            ) : (
              'Anonymous: sent without signing in'
            )}
          </dd>
        </div>
        {f.email ? (
          <div>
            <dt>Email</dt>
            <dd><a href={`mailto:${f.email}`} className={t.link}>{f.email}</a></dd>
          </div>
        ) : null}
        {f.page_url ? (
          <div>
            <dt>Page</dt>
            <dd className={t.mono}>{f.page_url}</dd>
          </div>
        ) : null}
        <div>
          <dt>Sent from</dt>
          <dd>{f.is_mobile ? 'A phone' : 'A computer'}</dd>
        </div>
      </dl>

      {f.attachment_url ? (
        <figure className={t.attachment}>
          {isVideo(f.attachment_url) ? (
            <video src={f.attachment_url} controls preload="metadata" className={t.media} />
          ) : (
            <a href={f.attachment_url} target="_blank" rel="noreferrer" aria-label="Open the attachment full size">
              <img src={f.attachment_url} alt="What they attached" className={t.media} loading="lazy" />
            </a>
          )}
        </figure>
      ) : null}

      <fieldset className={t.group}>
        <legend className={t.groupLabel}>Status</legend>
        <div className={t.chipRow}>
          {FEEDBACK_STATUS.map((o) => (
            <Chip key={o.value} selected={f.status === o.value} onClick={() => f.status !== o.value && busy !== 'status' && save('status', { status: o.value })} data-ui={`feedback-status-${o.value}`}>
              {o.label}
            </Chip>
          ))}
        </div>
        {errors.status ? <p className={t.errorLine} role="alert">{errors.status}</p> : saved.status ? <p className={t.savedNote} role="status">Saved</p> : null}
      </fieldset>

      <form
        className={t.form}
        onSubmit={(e) => {
          e.preventDefault()
          save('notes', { admin_notes: notes })
        }}
      >
        <Field label="Notes" hint="Only admins see these." error={errors.notes}>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What you found, what you did" maxLength={5000} data-ui="feedback-notes" />
        </Field>
        <div className={t.formFoot}>
          {saved.notes && notes === (f.admin_notes || '') ? <span className={t.savedNote} role="status">Saved</span> : null}
          <Button type="submit" variant="ghost" size="sm" busy={busy === 'notes'} disabled={notes === (f.admin_notes || '')}>Save notes</Button>
        </div>
      </form>

      {f.user_id ? (
        <form
          className={t.form}
          onSubmit={(e) => {
            e.preventDefault()
            save('reply', { admin_reply: reply.trim() }, { admin_reply: reply.trim(), admin_reply_at: new Date().toISOString() })
          }}
        >
          <Field label={`Reply to ${f.display_name || `@${f.username}`}`} hint={f.admin_reply_at ? `Sent ${stamp(utc(f.admin_reply_at))}. They see it under My feedback.` : 'They see it under My feedback.'} error={errors.reply}>
            <textarea value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Thank them, or say what happens next" maxLength={5000} data-ui="feedback-reply" />
          </Field>
          <div className={t.formFoot}>
            {saved.reply && reply.trim() === (f.admin_reply || '') ? <span className={t.savedNote} role="status">Sent</span> : null}
            <Button type="submit" size="sm" busy={busy === 'reply'} disabled={!reply.trim() || reply.trim() === (f.admin_reply || '')}>
              {f.admin_reply ? 'Send the new reply' : 'Send reply'}
            </Button>
          </div>
        </form>
      ) : (
        <p className={t.quiet}>Nobody to reply to: it was sent without an account.</p>
      )}
    </div>
  )
}
