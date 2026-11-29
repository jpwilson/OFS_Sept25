import { useId } from 'react'
import { Head } from '../ui/Head.jsx'
import { cx } from '../ui/cx.js'
import s from './kit.module.css'

/**
 * <Section title="Email" note="Optional line under the heading.">{rows}</Section>
 * A titled group on an account page. Its children sit in one white keyline box, divided by
 * hairlines (put Rows in it). `bare` drops the box, for an empty state, a list of cards or a
 * LoadError.
 */
export function Section({ title, note, bare, children, id, className }) {
  const hid = useId()
  return (
    <section id={id} className={cx(s.section, className)} aria-labelledby={title ? hid : undefined} data-ui="account-section">
      {title || note ? (
        <header className={s.sectionHead}>
          {title ? <Head as="h2" size="section" id={hid} before={title} /> : null}
          {note ? <p className={s.sectionNote}>{note}</p> : null}
        </header>
      ) : null}
      {bare ? children : <div className={s.box}>{children}</div>}
    </section>
  )
}
