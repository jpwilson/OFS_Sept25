// Notifications (round 1, plan B "B2"): src/daylight/notifications/. See scenes/example.mjs
// for the shape. Signed in as Maya (user id 1).
//
// The requests come from the family sample's "requests" set (notifications/sample.js follows
// it), so those scenes run in check-overlap's family phase, one set at a time.
//
// The first three load the page afresh (page.reload) so their fail list or seen time is what
// the page meets, not a list an earlier scene left in memory; the last one loads it afresh
// again with nothing failing, so the scenes after these start clean.
const PAGE = '/notifications'
const ready = (page) => page.waitForSelector('[data-ui="notifications"] [data-ui="story-list"], [data-ui="notifications"] [data-ui="empty-state"], [data-ui="notifications"] [data-ui="load-error"]', { timeout: 20000 })
const fresh = async (page, h) => {
  await page.reload({ waitUntil: 'domcontentloaded' })
  await ready(page)
  await h.idle(700)
}
const openSent = async (page, h) => {
  await ready(page)
  await h.tap('[data-ui="sent"] button[aria-expanded]')
  await page.waitForSelector('[data-ui="sent-row"], [data-ui="sent"] [data-ui="load-error"]', { timeout: 15000 })
  await h.idle(500)
}

export default [
  // nobody to follow and nothing waiting: "All quiet for now" and Invite your family
  { name: 'notifications-empty', path: PAGE, fail: ['/users/me/following'], prep: fresh },
  // every group failed: each says so with Try again
  { name: 'notifications-error', path: PAGE, fail: ['/users/me/notification-counts', '/relationships/pending', '/me/tag-profile-relationship-requests', '/events'], prep: fresh },
  // last opened in June: the stories since then carry New
  {
    name: 'notifications-new', path: PAGE,
    prep: async (page, h) => {
      await page.evaluate(() => localStorage.setItem('ofs.seen.1', '2026-06-01T00:00:00.000Z'))
      await fresh(page, h)
    },
  },
  // the sample as it is (check-overlap's own "notifications" scene opens it too), loaded afresh
  { name: 'notifications-latest', path: PAGE, prep: fresh },

  // the requests set: follow requests, a tag, a claim, the tree's request
  { name: 'notifications-requests', path: PAGE, family: 'requests', prep: async (page, h) => { await ready(page); await h.idle(500) } },
  // from the family tree's "Requests about your tags": scrolled to the tags group, with the way back
  { name: 'notifications-tags', path: `${PAGE}?tab=tags&from=tree`, family: 'requests', noSweep: true, prep: async (page, h) => { await ready(page); await h.idle(600) } },
  // Requests you sent, opened
  { name: 'notifications-sent', path: PAGE, family: 'requests', prep: openSent },
  // Withdraw asks first
  {
    name: 'notifications-withdraw', path: PAGE, family: 'requests', noSweep: true,
    prep: async (page, h) => {
      await openSent(page, h)
      await h.tap('[data-ui="sent-row"] button:has-text("Withdraw")')
      await page.waitForSelector('[data-ui="withdraw-confirm"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
]
