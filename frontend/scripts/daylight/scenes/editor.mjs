// The classic editor in its frame (owner: the Editor frame batch, round 2, plan B "B9").
// check-overlap.mjs already has create-classic (/create, Write it yourself); these add Edit, the
// trial-ended message on both, and the parts of the form that open in place: a custom group, a
// category of your own and the date picker.
// Run: node scripts/daylight/check-overlap.mjs --base http://127.0.0.1:<port> --vp 393x680,375x560,360x540 --only create-classic,edit-classic,editor-create-ended,editor-edit-ended,editor-create-group,editor-create-own,editor-create-date
const EDIT = '/event/103/edit' // A week on the Maine coast, Maya's own story

// a member whose trial ran out: the editor shows its upgrade message and greys the form
const ended = { subscription_status: 'trial', subscription_tier: 'free', trial_days_remaining: 0, trial_end_date: '2026-11-20T00:00:00', can_access_content: false }
export const ME = {
  'editor-ended': ended,
}

const createUp = (page) => page.waitForSelector('[data-ui="editor-frame"] form #title', { timeout: 15000 })
const editUp = async (page) => {
  await page.waitForSelector('[data-ui="editor-frame"] form #title', { timeout: 15000 })
  await page.waitForFunction(() => document.querySelector('#title')?.value, null, { timeout: 15000 })
  await page.waitForTimeout(400)
}
const choose = async (page, h, label) => {
  const b = page.locator(`[data-ui="editor-frame"] button[aria-pressed]:has-text("${label}")`).first()
  await b.scrollIntoViewIfNeeded()
  await h.tap(b)
  await page.waitForTimeout(300)
}

export default [
  { name: 'edit-classic', path: EDIT, prep: editUp },
  { name: 'editor-create-ended', path: '/create', me: 'editor-ended', prep: createUp },
  { name: 'editor-edit-ended', path: EDIT, me: 'editor-ended', prep: editUp },
  {
    name: 'editor-create-group',
    path: '/create',
    prep: async (page, h) => {
      await createUp(page)
      await choose(page, h, 'Custom Group')
      await page.waitForSelector('[data-ui="editor-frame"] select, [data-ui="editor-frame"] a[href="/groups/new"]', { timeout: 10000 })
    },
  },
  {
    name: 'editor-create-own',
    path: '/create',
    prep: async (page, h) => {
      await createUp(page)
      await choose(page, h, 'Your own')
      await page.waitForSelector('[data-ui="editor-frame"] input[placeholder="Name your own category"]', { timeout: 5000 })
    },
  },
  {
    name: 'editor-create-date',
    path: '/create',
    noSweep: true,
    prep: async (page, h) => {
      await createUp(page)
      const d = page.locator('[data-ui="editor-frame"] input[placeholder="Choose a date"]').first()
      await d.scrollIntoViewIfNeeded()
      await h.tap(d)
      await page.waitForSelector('.react-datepicker', { timeout: 5000 })
      await page.waitForTimeout(300)
    },
  },
]
