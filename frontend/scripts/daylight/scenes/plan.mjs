// The plan notice's scenes (owner: the Plan notice batch, plan B "B1"). check-overlap.mjs already
// has banner-earlybird, banner-trial, banner-trial-ended and banner-demo on the feed; these add
// the cases around them: the early bird's last day, a trial with one day left, the notice under
// the demo note, on a phone story (under its floating back button), and after it is closed.
// Run: node scripts/daylight/check-overlap.mjs --base http://127.0.0.1:<port> --vp 393x680,375x560,360x540 --only plan-earlybird-last,plan-trial-1day,plan-demo-trial,plan-demo-ended,plan-story-trial,plan-story-ended,plan-closed
// Add --notch for an iPhone added to the home screen.
const TETONS = '/event/seven-days-in-the-tetons'
const trial = { subscription_status: 'trial', subscription_tier: 'free' }

export const ME = {
  'plan-earlybird-last': { ...trial, trial_days_remaining: 26, is_within_first_5_days: true, trial_end_date: '2026-12-22T00:00:00' },
  'plan-trial-1day': { ...trial, trial_days_remaining: 1, is_within_first_5_days: false, trial_end_date: '2026-11-27T00:00:00' },
  'plan-demo-trial': { ...trial, is_demo_account: true, trial_days_remaining: 12, is_within_first_5_days: false, trial_end_date: '2026-12-08T00:00:00' },
  'plan-demo-ended': { ...trial, is_demo_account: true, trial_days_remaining: 0, trial_end_date: '2026-11-20T00:00:00' },
  'plan-trial': { ...trial, trial_days_remaining: 12, is_within_first_5_days: false, trial_end_date: '2026-12-08T00:00:00' },
  'plan-ended': { ...trial, trial_days_remaining: 0, trial_end_date: '2026-11-20T00:00:00' },
}

const noticeUp = (page) => page.waitForSelector('[data-ui="plan-notice"]', { timeout: 10000 })

export default [
  { name: 'plan-earlybird-last', path: '/feed', me: 'plan-earlybird-last', prep: noticeUp },
  { name: 'plan-trial-1day', path: '/feed', me: 'plan-trial-1day', prep: noticeUp },
  { name: 'plan-demo-trial', path: '/feed', me: 'plan-demo-trial', prep: noticeUp },
  { name: 'plan-demo-ended', path: '/feed', me: 'plan-demo-ended', prep: noticeUp },
  { name: 'plan-story-trial', path: TETONS, me: 'plan-trial', narrow: true, prep: noticeUp },
  { name: 'plan-story-ended', path: TETONS, me: 'plan-ended', narrow: true, prep: noticeUp },
  // closed: the row goes and the top bar is the first thing again
  {
    name: 'plan-closed',
    path: '/feed',
    me: 'plan-trial',
    prep: async (page, h) => {
      await noticeUp(page)
      await h.tap('[data-ui="plan-notice"] button[aria-label="Hide for a day"]')
      await page.waitForSelector('[data-ui="plan-notice"]', { state: 'detached', timeout: 5000 })
    },
  },
]
