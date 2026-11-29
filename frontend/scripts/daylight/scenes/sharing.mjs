// Sharing and groups scenes (owner: the Sharing and groups batch, round 2; plan B "B6").
// /groups as Maya. The sample (src/daylight/account/sample/sharing.js) seeds an invite link,
// three email invitations (sent, no resends left, joined), eight followers, two groups and two
// story links (live, ran out). No scene here saves anything, so viewports run side by side.
// (The name `sharing` is check-overlap's own scene for /relationships, so these are sharing-*.)
const PAGE = '[data-page="sharing"]'
const ready = async (page, h) => {
  await page.waitForSelector(`${PAGE} [data-ui="invite-link"]`, { timeout: 20000 })
  await page.waitForSelector(`${PAGE} [data-ui="followers"], ${PAGE} [data-ui="followers-empty"]`, { timeout: 20000 })
  await page.waitForSelector(`${PAGE} [data-ui="groups"]`, { timeout: 20000 })
  await h.idle(500)
}
// the server's own answer when the day's 25 invitation emails are used up (invitations.py)
const LIMIT = 'You can send up to 25 invitation emails a day. Please try again tomorrow.'
const tooMany = (page, method, re) =>
  page.route(re, (route) =>
    route.request().method() === method
      ? route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ detail: LIMIT }) })
      : route.fallback(),
  )

export default [
  // the page: invite link, invitations, followers with Close family, groups, story links
  { name: 'sharing-groups', path: '/groups', prep: ready },
  // the followers, brought into view
  {
    name: 'sharing-followers',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await h.scrollTo('[data-ui="followers"]', 0.2)
      await h.idle(300)
    },
  },
  // Invite by email: the sheet, Send invitation pinned in its footer
  {
    name: 'sharing-invite',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await h.tap('[data-ui="invite-email"]')
      await page.waitForSelector('[data-ui="invite-sheet"]')
      await h.idle(400)
    },
  },
  // the day's 25 invitation emails used up: the server's words under the form
  {
    name: 'sharing-invite-limit',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await tooMany(page, 'POST', /\/api\/v1\/invitations$/)
      await h.tap('[data-ui="invite-email"]')
      await page.waitForSelector('[data-ui="invite-sheet"]')
      await page.fill('[data-ui="invite-sheet"] input[type="email"]', 'grandpa.walt@example.test')
      await page.fill('[data-ui="invite-sheet"] input[type="text"]', 'Grandpa')
      await h.tap('[data-ui="invite-send"]')
      await page.waitForSelector('[data-ui="invite-problem"]')
      await h.idle(300)
    },
  },
  // Resend when the day's emails are used up: the row says so
  {
    name: 'sharing-resend-limit',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await tooMany(page, 'POST', /\/api\/v1\/invitations\/\d+\/resend$/)
      await h.tap('[data-ui="invitations"] [data-ui="invite-resend"]')
      await page.waitForSelector('[data-ui="invitations"] [role="alert"]')
      await h.idle(300)
    },
  },
  // a new group: name, what it's for, the people you follow to tick; Make group pinned
  {
    name: 'sharing-group-new',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await h.tap('[data-ui="group-new"]')
      await page.waitForSelector('[data-ui="group-sheet"] [data-ui="group-person"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
  // an existing group: its members ticked; Delete and Save pinned
  {
    name: 'sharing-group-edit',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await h.tap('[data-ui="group-row"]')
      await page.waitForSelector('[data-ui="group-sheet"] [data-ui="group-person"][aria-checked="true"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
  // Manage on a live story link: the story's own share sheet
  {
    name: 'sharing-manage-link',
    path: '/groups',
    prep: async (page, h) => {
      await ready(page, h)
      await page.waitForSelector('[data-ui="story-links"]')
      await h.tap('[data-ui="link-manage"]')
      await page.waitForSelector('[data-ui="share-live"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
  // nothing loaded: each part says so with Try again; the invite rows still work
  {
    name: 'sharing-error',
    path: '/groups',
    fail: ['POST /invitations/link', 'GET /invitations', 'GET /users/me/followers', 'GET /custom-groups/', 'GET /share-links'],
    prep: async (page, h) => {
      await page.waitForSelector(`${PAGE} [data-ui="load-error"]`, { timeout: 20000 })
      await page.waitForFunction((q) => document.querySelectorAll(`${q} [data-ui="load-error"]`).length >= 4, PAGE, { timeout: 20000 })
      await h.idle(400)
    },
  },
  // follow requests waiting (the family sample's "requests" set): Accept and Not now
  {
    name: 'sharing-requests',
    path: '/groups',
    family: 'requests',
    prep: async (page, h) => {
      await ready(page, h)
      await page.waitForSelector('#requests', { timeout: 10000 })
      await h.idle(300)
    },
  },
]
