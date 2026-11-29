// The plan notice (owner: the Plan notice batch, plan B "B1"). The Shell mounts it above the top
// bar, where the classic look mounts components/TrialBanner.jsx. It is one quiet row in a tint
// wash: what is going on, "Choose a plan" (to /billing) and, while the trial runs, a close button.
//
// Who sees which notice, the day counts and the dismiss rule are TrialBanner's, kept exactly:
//   - nobody signed out, and no paid subscriber;
//   - trial ended: always shown, cannot be closed;
//   - early bird (trial active, within the first 5 days): days left = max(0, trial days - 25),
//     and 1 is the last day;
//   - trial active otherwise: the trial's days left;
//   - closing hides the early-bird and trial notices for 24 hours, under the same key
//     (`trial_banner_dismissed_<user id>`), so closing it in either look hides it in both.
// The early-bird words say what the server gives (stripe_api.py: 30 free days added on top of
// the trial when you subscribe within the first 5 days) and promise nothing else.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { Icon } from '../ui/Icon.jsx'
import { IconButton } from '../ui/IconButton.jsx'
import s from './PlanNotice.module.css'

const DAY = 24 * 60 * 60 * 1000
const dismissKey = (user) => `trial_banner_dismissed_${user.id}`
const days = (n) => `${n} ${n === 1 ? 'day' : 'days'}`

/** Was the notice closed less than 24 hours ago? A stale close is cleared, as TrialBanner does. */
function closedRecently(user) {
  try {
    const at = parseInt(localStorage.getItem(dismissKey(user)), 10)
    if (!at) return false
    if (Date.now() - at < DAY) return true
    localStorage.removeItem(dismissKey(user))
  } catch {
    // storage blocked: show the notice
  }
  return false
}

/** Which notice this member sees, or null: {kind, icon, text, after, closable}. */
function noticeFor({ user, isTrialActive, trialDaysRemaining, isWithinFirst5Days, isPaidSubscriber, isTrialExpired }) {
  if (!user || isPaidSubscriber) return null
  if (isTrialExpired) {
    return { kind: 'ended', icon: 'info', text: 'Your free trial has ended.', after: ' to keep writing stories.', closable: false }
  }
  if (!isTrialActive) return null
  if (isWithinFirst5Days) {
    const left = Math.max(0, trialDaysRemaining - 25)
    const when = left <= 1 ? 'today' : `within ${days(left)}`
    return { kind: 'earlybird', icon: 'sparkle', text: `Subscribe ${when} for an extra month free.`, closable: true }
  }
  return { kind: 'trial', icon: 'clock', text: `${days(trialDaysRemaining)} left in your free trial.`, closable: true }
}

export function PlanNotice() {
  const auth = useAuth()
  const { user } = auth
  // read at once as well as on a change of member, so a closed notice does not flash on load
  const [closed, setClosed] = useState(() => (user ? closedRecently(user) : false))

  useEffect(() => {
    setClosed(user ? closedRecently(user) : false)
  }, [user])

  const notice = noticeFor(auth)
  if (!notice || (closed && notice.closable)) return null

  const close = () => {
    try {
      localStorage.setItem(dismissKey(user), Date.now().toString())
    } catch {
      // storage blocked: hide it for this visit
    }
    setClosed(true)
  }

  return (
    <div className={s.notice} data-kind={notice.kind} data-ui="plan-notice" role="note" aria-label="Your plan">
      <div className={s.inner}>
        <Icon name={notice.icon} size={20} className={s.icon} />
        <Link to="/billing" className={s.link}>
          <span>
            {notice.text} <span className={s.cta}>Choose a plan</span>
            {notice.after || null}
          </span>
        </Link>
        {notice.closable ? <IconButton icon="close" label="Hide for a day" onClick={close} className={s.close} /> : null}
      </div>
    </div>
  )
}
