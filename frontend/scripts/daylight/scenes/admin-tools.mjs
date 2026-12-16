// The admin Tools tab's scenes (owner: ADMIN). The tab at rest is check-overlap.mjs's own
// `admin-tools` scene, and `admin-users` is the classic /admin/users, which now opens the
// Admins section. These open each section, the feedback sheet, the two confirmations, an
// empty list and a failed load. None of them changes the sample: the dialogs are only opened.
// The sweep's member is a superuser (check-overlap.mjs answers /users/me with is_superuser).
const tools = (section) => `/admin?tab=tools&section=${section}`
const ready = (sel) => async (p, h) => {
  await p.waitForSelector(sel, { timeout: 20000 })
  await h.idle(500)
}

export default [
  { name: 'admin-tools-feedback', path: tools('feedback'), prep: ready('[data-ui="feedback-item"]') },
  // a long message from a member with a long name, in the sheet
  {
    name: 'admin-tools-feedback-sheet',
    path: tools('feedback'),
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="feedback-item"]', { timeout: 20000 })
      await h.tap(p.locator('[data-ui="feedback-item"]').nth(1))
      await p.waitForSelector('[data-ui="feedback-detail"]')
      await h.idle(600)
    },
  },
  { name: 'admin-tools-stories', path: tools('stories'), prep: ready('[data-ui="story-row"]') },
  { name: 'admin-tools-admins', path: tools('admins'), prep: ready('[data-ui="admin-row"]') },
  { name: 'admin-tools-demo', path: tools('demo'), prep: ready('[data-ui="demo-form"]') },
  { name: 'admin-tools-ai', path: tools('ai'), prep: ready('[data-ui="ai-option"]') },
  { name: 'admin-tools-drafts', path: tools('drafts'), prep: ready('[data-ui="tools-drafts-panel"]') },
  // asking before hiding a story, and before giving admin rights
  {
    name: 'admin-tools-hide-story',
    path: tools('stories'),
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="story-hide"]', { timeout: 20000 })
      await h.tap('[data-ui="story-hide"]')
      await p.waitForSelector('[data-ui="tools-confirm"]')
      await h.idle(500)
    },
  },
  {
    name: 'admin-tools-make-admin',
    path: tools('admins'),
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="admin-make"]', { timeout: 20000 })
      await h.tap('[data-ui="admin-make"]')
      await p.waitForSelector('[data-ui="tools-confirm"]')
      await h.idle(500)
    },
  },
  // an empty list: no feedback is closed in the sample
  {
    name: 'admin-tools-empty',
    path: tools('feedback'),
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="feedback-item"]', { timeout: 20000 })
      await h.tap(p.locator('[data-ui="tools-feedback-panel"] [data-ui="chip"]', { hasText: 'Closed' }))
      await p.waitForSelector('[data-ui="tools-feedback-panel"] [data-ui="empty-state"]')
      await h.idle(400)
    },
  },
  // a failed load: Stories did not load, with Try again
  { name: 'admin-tools-failed', path: tools('stories'), fail: ['GET /admin/events'], prep: ready('[data-ui="tools-stories-panel"] [data-ui="load-error"]') },
]
