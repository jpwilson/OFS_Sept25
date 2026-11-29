// Profiles, as the person who asked to follow (the follow contract, 29 November 2026,
// "Profile"). Signed in as Maya; the people are account/sample/blocking.js's. check-overlap's
// own profile-you and profile-other scenes show the rest.
// attached, not visible: at the limit the state wrapper holds no button
const state = (page, sel) => page.waitForSelector(sel, { state: 'attached', timeout: 20000 })
const settle = async (page, h, sel) => {
  await state(page, sel)
  await page.waitForSelector('[data-ui="profile-page"] [data-ui="empty-state"]', { timeout: 20000 })
  await h.idle(500)
}

export default [
  // Susie declined; three asks left: Ask again, and how many
  { name: 'profile-ask-again', path: '/profile/susie', prep: (page, h) => settle(page, h, '[data-ui="follow-state"][data-state="ask-again"]') },
  // Grace: no asks left, no button
  { name: 'profile-ask-limit', path: '/profile/grace', prep: (page, h) => settle(page, h, '[data-ui="follow-actions"][data-state="asked-out"]') },
  // Rex, blocked by Maya: Blocked, and Unblock
  { name: 'profile-blocked', path: '/profile/rex', prep: (page, h) => settle(page, h, '[data-ui="follow-state"][data-state="blocked"]') },
  // the More menu on someone else's profile (Tom, whom Maya follows): Mute and Block. Looked at
  // where it opens: the menu follows its button, so a sweep that scrolls the page carries it off the top
  {
    name: 'profile-menu', path: '/profile/tom', noSweep: true,
    prep: async (page, h) => {
      await page.waitForSelector('[data-ui="follow-state"][data-state="following"]', { timeout: 20000 })
      await h.idle(400)
      await h.tap('[data-ui="profile-more"]')
      await page.waitForSelector('[data-ui="menu"]', { timeout: 10000 })
      await h.idle(400)
    },
  },
]
