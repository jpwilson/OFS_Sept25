// Settings scenes (owner: the Settings batch, round 1). The page itself is check-overlap.mjs's
// own `settings` scene; these add the people sheet, a failed save and a failed load. None of
// them changes the sample for the scenes beside it: the save that is tried here fails on purpose.
const page = '[data-ui="account-page"] [role="switch"]'

export default [
  // "Choose people" under New stories: the sheet of the people you follow, each with a switch
  {
    name: 'settings-people',
    path: '/settings',
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="settings-choose"]', { timeout: 20000 })
      await h.tap('[data-ui="settings-choose"]')
      await p.waitForSelector('[data-ui="settings-people"]')
      await h.idle(600)
    },
  },
  // a switch whose save fails: it goes back, and its row says so
  {
    name: 'settings-save-error',
    path: '/settings',
    fail: ['PUT /users/me/notification-preferences'],
    prep: async (p, h) => {
      await p.waitForSelector(page, { timeout: 20000 })
      await h.tap(p.getByRole('switch', { name: 'Follow requests' }))
      await p.waitForSelector('[data-ui="account-row"] [role="alert"]')
      await h.idle(400)
    },
  },
  // the email settings did not load: Try again, and the Account links still work
  {
    name: 'settings-load-error',
    path: '/settings',
    fail: ['GET /users/me/notification-preferences'],
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="load-error"]', { timeout: 20000 })
      await h.idle(400)
    },
  },
  // Muted and blocked, opened from a request card's "Settings" (/settings#muted): Rex blocked,
  // Rory muted (account/sample/blocking.js), the section scrolled clear of the top bar
  {
    name: 'settings-muted-blocked',
    path: '/settings#muted',
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="muted-blocked"][data-state="ready"]', { timeout: 20000 })
      await h.idle(600)
      const ok = await p.evaluate(() => {
        const top = document.getElementById('muted').getBoundingClientRect().top
        const bar = document.querySelector('header, [data-ui="topbar"]')?.getBoundingClientRect().bottom || 0
        return top >= bar && top < window.innerHeight / 2
      })
      if (!ok) throw new Error('scene check failed: /settings#muted lands on Muted and blocked, clear of the top bar')
    },
  },
]
