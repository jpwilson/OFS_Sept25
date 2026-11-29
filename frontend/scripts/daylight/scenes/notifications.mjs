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
// Activity (round 3, plan B "B13"): the sample's answer, swapped for this page only. The
// route is set before the reload and taken away after it, so no other scene meets it.
const ACTIVITY = '**/api/v1/users/me/activity*'
const answerActivity = (status, body) => (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const withActivity = (status, body) => async (page, h) => {
  const fake = answerActivity(status, body)
  await page.route(ACTIVITY, fake)
  try {
    await fresh(page, h)
  } finally {
    await page.unroute(ACTIVITY, fake)
  }
}
// seen two days before the sample's clock: the newest activity carries New, the older does not
const seenOn = (iso) => (page) => page.evaluate((v) => localStorage.setItem('ofs.seen.1', v), iso)
const SEEN = '2026-11-24T12:00:00.000Z'
const activityReady = (page) => page.waitForSelector('[data-ui="activity-list"], [data-ui="activity-none"], [data-ui="notifications"] [data-ui="load-error"]', { timeout: 20000 })
const must = async (page, fn, what) => {
  if (!(await page.evaluate(fn))) throw new Error(`scene check failed: ${what}`)
}
const openSent = async (page, h) => {
  await ready(page)
  await h.tap('[data-ui="sent"] button[aria-expanded]')
  await page.waitForSelector('[data-ui="sent-row"], [data-ui="sent"] [data-ui="load-error"]', { timeout: 15000 })
  await h.idle(500)
}

// Asking again, muting and blocking (the follow contract, 29 November 2026), on Jordan's
// request (his third ask). The write each scene makes is answered here, for this page only,
// so the sample keeps Jordan's request for the other viewports run beside it.
const JORDAN = '[data-ui="request-card"][data-kind="follow"]:has(a[href="/profile/jordan"])'
const held = async (page, glob, body, fn) => {
  const fake = (r) => (r.request().method() === 'GET' ? r.fallback() : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }))
  await page.route(glob, fake)
  try {
    await fn()
  } finally {
    await page.unroute(glob, fake)
  }
}
const jordanMore = async (page, h) => {
  await ready(page)
  await page.waitForSelector(JORDAN, { timeout: 15000 })
  await h.idle(400)
  await h.tap(`${JORDAN} [data-ui="request-more"]`)
  await page.waitForSelector('[data-ui="menu"]', { timeout: 10000 })
  await h.idle(400)
}
const after = (page, kind) => page.waitForSelector(`${JORDAN}[data-after="${kind}"]`, { timeout: 10000 })

export default [
  // nobody to follow and nothing waiting: "All quiet for now" and Invite your family
  { name: 'notifications-empty', path: PAGE, fail: ['/users/me/following'], prep: withActivity(200, { items: [], has_more: false }) },
  // every group failed: each says so with Try again
  { name: 'notifications-error', path: PAGE, fail: ['/users/me/notification-counts', '/relationships/pending', '/me/tag-profile-relationship-requests', '/events', '/users/me/activity'], prep: fresh },
  // last opened in June: the stories since then carry New
  {
    name: 'notifications-new', path: PAGE,
    prep: async (page, h) => {
      await page.evaluate(() => localStorage.setItem('ofs.seen.1', '2026-06-01T00:00:00.000Z'))
      await fresh(page, h)
    },
  },
  // Activity: comments, a reply, likes on one story on one day as one row, photo items,
  // followers; the newest carry New
  {
    name: 'notifications-activity', path: PAGE,
    prep: async (page, h) => {
      await seenOn(SEEN)(page)
      await fresh(page, h)
      await activityReady(page)
    },
  },
  // the grouped like, "Ruth and 3 others liked Ivy turns nine", at the top of the screen
  {
    name: 'notifications-activity-grouped', path: PAGE, noSweep: true,
    prep: async (page, h) => {
      await seenOn(SEEN)(page)
      await fresh(page, h)
      await activityReady(page)
      await must(page, () => [...document.querySelectorAll('[data-ui="activity-row"][data-kind="like"]')].some((a) => a.dataset.count === '4' && /and 3 others liked/.test(a.textContent)), 'four likes on one story on one day are one row')
      await page.evaluate(() => {
        const row = [...document.querySelectorAll('[data-ui="activity-row"][data-kind="like"]')].find((a) => a.dataset.count === '4')
        window.scrollTo(0, row.getBoundingClientRect().top + window.scrollY - 120)
      })
      await h.idle(400)
    },
  },
  // Show more: every row the sample has
  {
    name: 'notifications-activity-more', path: PAGE,
    prep: async (page, h) => {
      await seenOn(SEEN)(page)
      await fresh(page, h)
      await activityReady(page)
      await h.tap('[data-ui="activity-more"]')
      await page.waitForFunction(() => document.querySelectorAll('[data-ui="activity-row"]').length > 5, null, { timeout: 10000 })
      await h.idle(400)
    },
  },
  // nothing yet: one quiet line, and the rest of the page as it is
  {
    name: 'notifications-activity-empty', path: PAGE,
    prep: async (page, h) => {
      await withActivity(200, { items: [], has_more: false })(page, h)
      await activityReady(page)
    },
  },
  // the route failing: the section's own error with Try again
  {
    name: 'notifications-activity-error', path: PAGE, fail: ['/users/me/activity'],
    prep: async (page, h) => {
      await fresh(page, h)
      await activityReady(page)
      await must(page, () => [...document.querySelectorAll('[data-ui="account-section"]')].some((x) => /Activity/.test(x.querySelector('h2')?.textContent) && x.querySelector('[data-ui="load-error"]')), 'the Activity section shows its error')
    },
  },
  // an older server (404): no section and no error
  {
    name: 'notifications-activity-missing', path: PAGE,
    prep: async (page, h) => {
      await withActivity(404, { detail: 'Not Found' })(page, h)
      await must(page, () => ![...document.querySelectorAll('[data-ui="account-section"] h2')].some((x) => /Activity/.test(x.textContent)) && !document.querySelector('[data-ui="notifications"] [data-ui="load-error"]'), 'no Activity section and no error on a 404')
    },
  },

  // the sample as it is (check-overlap's own "notifications" scene opens it too), loaded afresh
  { name: 'notifications-latest', path: PAGE, prep: fresh },

  // the requests set: follow requests, a tag, a claim, the tree's request
  { name: 'notifications-requests', path: PAGE, family: 'requests', prep: async (page, h) => { await ready(page); await h.idle(500) } },
  // requests and activity together: Waiting for you stays first, on the first screen
  {
    name: 'notifications-activity-requests', path: PAGE, family: 'requests', noSweep: true,
    prep: async (page, h) => {
      await ready(page)
      await activityReady(page)
      await h.idle(500)
      await must(page, () => {
        const heads = [...document.querySelectorAll('[data-ui="account-section"] h2')].map((x) => x.textContent)
        const card = document.querySelector('[data-ui="request-card"]')
        return heads.indexOf('Waiting for you') === 0 && heads.indexOf('Activity') === 1 && card && card.getBoundingClientRect().top < window.innerHeight
      }, 'Waiting for you comes first and its first request is on the first screen')
    },
  },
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

  // the More menu on a follow request: Mute and Block, each with its note. Looked at where it
  // opens: the menu follows its button, so a sweep that scrolls the page carries it off the top
  { name: 'notifications-request-menu', path: PAGE, family: 'requests', noSweep: true, prep: jordanMore },
  // Not now: the line, then Mute and Block
  {
    name: 'notifications-request-declined', path: PAGE, family: 'requests',
    prep: async (page, h) => {
      await ready(page)
      await page.waitForSelector(JORDAN, { timeout: 15000 })
      await held(page, '**/api/v1/users/me/follow-requests/8101/reject', { message: 'Follow request rejected', status: 'rejected' }, async () => {
        await h.tap(`${JORDAN} button:has-text("Not now")`)
        await after(page, 'declined')
      })
      await h.idle(400)
    },
  },
  // Block asks first
  {
    name: 'notifications-block-confirm', path: PAGE, family: 'requests',
    prep: async (page, h) => {
      await jordanMore(page, h)
      await h.tap('[data-ui="menu"] [role="menuitem"]:has-text("Block Jordan")')
      await page.waitForSelector('[data-ui="block-confirm"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
  // blocked: the line, with Settings to undo it
  {
    name: 'notifications-request-blocked', path: PAGE, family: 'requests',
    prep: async (page, h) => {
      await jordanMore(page, h)
      await h.tap('[data-ui="menu"] [role="menuitem"]:has-text("Block Jordan")')
      await page.waitForSelector('[data-ui="block-confirm"]', { timeout: 10000 })
      await held(page, '**/api/v1/users/130/block', { blocked: true, muted: true, message: 'Blocked jordan' }, async () => {
        await h.tap('[data-ui="block-confirm"]')
        await after(page, 'blocked')
      })
      await page.waitForSelector('[data-ui="block-confirm"]', { state: 'detached', timeout: 10000 })
      await h.idle(400)
    },
  },
  // muted from the menu: the line and Undo (Rory's request, muted before, carries its chip)
  {
    name: 'notifications-request-muted', path: PAGE, family: 'requests',
    prep: async (page, h) => {
      await jordanMore(page, h)
      await held(page, '**/api/v1/users/130/mute', { message: 'Muted jordan' }, async () => {
        await h.tap('[data-ui="menu"] [role="menuitem"]:has-text("Mute Jordan")')
        await after(page, 'muted')
      })
      await must(page, () => !!document.querySelector('[data-ui="request-card"]:has(a[href="/profile/rory"]) [data-ui="muted-chip"]'), "Rory's muted request carries the Muted chip")
      await h.idle(400)
    },
  },
]
