import { useEffect } from 'react'
import { Head } from '../ui/Head.jsx'
import { cx } from '../ui/cx.js'
import s from './kit.module.css'

/**
 * <AccountPage title="Settings" lead="One line on what this page is for.">…</AccountPage>
 * The frame of every account page (rails, round/account-1).
 *  - title: the page's label in the You or Family menu, word for word ("Settings",
 *    "Notifications", "Sharing and groups", "Tags", "Plan and billing"). It is the h1 and the
 *    browser tab's title.
 *  - lead: an optional line under the title.
 *  - No back link: the tab bar and the phone's Back do that (plan decision 3).
 *  - Bottom: the Shell's tab spacer already keeps the page clear of the tab bar; the page adds
 *    its own breathing room. Anything fixed to the bottom uses var(--a-bottom-clear).
 */
export function AccountPage({ title, lead, children, className, ...rest }) {
  useEffect(() => {
    if (!title) return undefined
    const before = document.title
    document.title = `${title} · Our Family Socials`
    return () => {
      document.title = before
    }
  }, [title])
  return (
    <div className={cx('a-wrap', s.page, className)} data-ui="account-page" {...rest}>
      <header className={s.head}>
        <Head as="h1" size="page" before={title} />
        {lead ? <p className={s.lead}>{lead}</p> : null}
      </header>
      <div className={s.sections}>{children}</div>
    </div>
  )
}
