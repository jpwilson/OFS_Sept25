// The story share sheet (Share sheet batch, round 1). Maya opens Share on her own stories.
// The sample (src/daylight/account/sample/share.js) seeds each state on its own story, so
// viewports can run side by side without one scene's link showing up in another:
//   103 A week on the Maine coast   no link yet (and the Email and Invite tabs)
//   104 Ivy turns nine              a live link
//   111 Spring break in Maui        the last link ran out
//   112 Kate and James get married  the link check fails (scene fail list)
const openShare = async (page, h, ready) => {
  await page.waitForSelector('[data-ui="story-page"] button[aria-haspopup="dialog"]:has-text("Share")', { timeout: 15000 })
  await h.tap('[data-ui="story-page"] button[aria-haspopup="dialog"]:has-text("Share")')
  await page.waitForSelector('[data-ui="share-sheet"]', { timeout: 10000 })
  await page.waitForSelector(ready, { timeout: 10000 })
  await page.waitForTimeout(500)
}
const tab = async (page, h, label) => {
  await h.tap(`[data-ui="share-sheet"] [role="radio"]:has-text("${label}")`)
  await page.waitForTimeout(300)
}

export default [
  { name: 'share-sheet-none', path: '/event/a-week-on-the-maine-coast', prep: (page, h) => openShare(page, h, '[data-ui="share-none"]') },
  { name: 'share-sheet-live', path: '/event/ivy-turns-nine', prep: (page, h) => openShare(page, h, '[data-ui="share-live"]') },
  { name: 'share-sheet-expired', path: '/event/spring-break-in-maui', prep: (page, h) => openShare(page, h, '[data-ui="share-expired-note"]') },
  {
    name: 'share-sheet-error',
    path: '/event/kate-and-james-get-married',
    fail: ['GET /events/112/share'],
    prep: (page, h) => openShare(page, h, '[data-ui="share-sheet"] [data-ui="load-error"]'),
  },
  {
    name: 'share-sheet-email',
    path: '/event/a-week-on-the-maine-coast',
    prep: async (page, h) => {
      await openShare(page, h, '[data-ui="share-none"]')
      await tab(page, h, 'Email')
      await page.waitForSelector('[data-ui="share-email"]')
    },
  },
  {
    name: 'share-sheet-invite',
    path: '/event/a-week-on-the-maine-coast',
    prep: async (page, h) => {
      await openShare(page, h, '[data-ui="share-none"]')
      await tab(page, h, 'Invite')
      await page.waitForSelector('[data-ui="share-invite"]')
    },
  },
]
