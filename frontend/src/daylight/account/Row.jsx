import { cloneElement, isValidElement, useId } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from '../ui/Icon.jsx'
import { Switch } from '../ui/Switch.jsx'
import { cx } from '../ui/cx.js'
import s from './kit.module.css'

// controls the row's label names (a <label for>): the switch and form fields. A button or a
// link keeps its own words as its name.
const labelled = (el) => isValidElement(el) && (el.type === Switch || ['input', 'select', 'textarea'].includes(el.type))

/**
 * <Row label="New-story emails" note="When someone you follow posts." control={<Switch …/>} />
 * <Row label="Edit profile" note="Name, photo and bio" to="/profile/maya/edit" />
 * One line of an account Section: the label and an optional note on the left, the control on
 * the right. On a narrow phone a wide control wraps under the words, still on the right.
 *  - control: a Switch, a field or a Button. A Switch or field is named by the label and
 *    described by the note, so it needs no label of its own.
 *  - to: the whole row is a link, with a chevron (and no control).
 *  - error: one line under the row, announced (a save that failed: undo the change, say so here).
 */
export function Row({ label, note, control, to, error, className }) {
  const id = useId()
  const noteId = note ? `${id}-note` : undefined
  const errorId = error ? `${id}-error` : undefined
  const words = (Tag, props) => (
    <span className={s.rowText}>
      <Tag className={s.rowLabel} {...props}>
        {label}
      </Tag>
      {note ? (
        <span id={noteId} className={s.rowNote}>
          {note}
        </span>
      ) : null}
    </span>
  )
  if (to) {
    return (
      <Link to={to} className={cx(s.row, s.rowLink, className)} data-ui="account-row">
        {words('span')}
        <Icon name="chevron-right" size={20} className={s.chevron} />
      </Link>
    )
  }
  let ctl = control
  let labelProps = {}
  if (labelled(control)) {
    const ctlId = control.props.id || `${id}-control`
    const described = [control.props['aria-describedby'], noteId, errorId].filter(Boolean).join(' ') || undefined
    ctl = cloneElement(control, { id: ctlId, 'aria-describedby': described })
    labelProps = { htmlFor: ctlId }
  }
  return (
    <div className={cx(s.row, className)} data-ui="account-row">
      {labelled(control) ? words('label', labelProps) : words('span')}
      {ctl ? <span className={s.rowControl}>{ctl}</span> : null}
      {error ? (
        <p id={errorId} className={s.rowError} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
