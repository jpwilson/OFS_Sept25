import { forwardRef } from 'react'
import { cx } from './cx.js'
import s from './Switch.module.css'

/**
 * <Switch checked onChange={(next) => …} label disabled />
 * An on/off control: role="switch", a 44px hit area around a 48x28 track. Give it a name:
 * `label` (aria-label), or put it in an account Row, which labels it with the row's label.
 * onChange gets the new value; the caller decides (save, then undo on failure).
 */
export const Switch = forwardRef(function Switch({ checked, onChange, label, disabled, className, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      className={cx(s.switch, className)}
      onClick={() => onChange?.(!checked)}
      data-ui="switch"
      {...rest}
    >
      <span className={s.track} aria-hidden="true">
        <span className={s.knob} />
      </span>
    </button>
  )
})
