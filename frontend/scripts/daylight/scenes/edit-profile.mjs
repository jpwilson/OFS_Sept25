// Edit profile scenes (owner: the Edit profile batch, round 2; plan B "B11"). The page itself,
// a save that fails (it says so in the pinned bar and keeps what was typed), the question when
// leaving with unsaved changes, and /relationships, which now opens the family tree's requests.
// None of them changes the sample for the scenes beside it: nothing here is saved.
const page = '[data-ui="edit-profile"]'

export default [
  // the page as Maya opens it: photos, about you, birthday, account; Cancel and Save pinned
  {
    name: 'edit-profile',
    path: '/profile/maya/edit',
    prep: async (p, h) => {
      await p.waitForSelector(page, { timeout: 20000 })
      await h.idle(500)
    },
  },
  // a save that fails: the bar says so, and the new bio is still there
  {
    name: 'edit-profile-save-error',
    path: '/profile/maya/edit',
    fail: ['PUT /users/me/profile'],
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="edit-bio"]', { timeout: 20000 })
      await p.fill('[data-ui="edit-bio"]', 'Mum of two, keeper of the family photos, happiest on a trail.')
      await h.tap('[data-ui="edit-profile-save"]')
      await p.waitForSelector('[data-ui="edit-profile-error"]')
      await h.idle(400)
    },
  },
  // Cancel with a change made: "Leave without saving?"
  {
    name: 'edit-profile-leave',
    path: '/profile/maya/edit',
    prep: async (p, h) => {
      await p.waitForSelector('[data-ui="edit-name"]', { timeout: 20000 })
      await p.fill('[data-ui="edit-name"]', 'Maya R. Hartley')
      await h.tap(p.locator('[data-ui="edit-profile-bar"] button', { hasText: 'Cancel' }))
      await p.waitForSelector('[data-ui="edit-profile-leave"]')
      await h.idle(400)
    },
  },
  // the old Relationships address: the family tree with its requests open
  {
    name: 'relationships-redirect',
    path: '/relationships',
    prep: async (p, h) => {
      await p.waitForURL(/\/family-tree\?requests=1/, { timeout: 20000 })
      await p.waitForSelector('[data-ui="sheet"]', { timeout: 20000 })
      await h.idle(700)
    },
  },
]
