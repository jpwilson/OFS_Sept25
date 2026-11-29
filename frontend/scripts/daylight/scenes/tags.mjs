// Tags and a tag's own page (owner: the Tags batch, round 2). The Tags page itself is
// check-overlap.mjs's own `tags` scene; these add its sheets, its empty, long and failed
// states, and the tag's page (Biscuit, 41) as its creator, from the tree, and as a relative
// who is not linked yet. Nothing here saves: each scene leaves the sample as it found it.
const ready = (p) => p.waitForSelector('[data-ui="tag-list"], [data-ui="empty-state"], [data-ui="load-error"]', { timeout: 20000 })
const sheet = async (p, h, ui) => {
  await p.waitForSelector(`[data-ui="${ui}"]`, { timeout: 20000 })
  await h.idle(600)
}
const tagPage = async (p, h) => {
  await p.waitForSelector('[data-ui="tag-profile"] h1', { timeout: 20000 })
  await p.waitForSelector('[data-ui="tag-stories"], [data-ui="tag-profile"] p', { timeout: 20000 })
  await h.idle(600)
}

export default [
  // the add sheet: TagForm with its Add button pinned in the footer
  { name: 'tags-new', path: '/tags?add=1', prep: (p, h) => sheet(p, h, 'tags-new') },
  // the edit sheet, opened from a row's pen, scrolled to Delete at its end
  {
    name: 'tags-edit',
    path: '/tags',
    prep: async (p, h) => {
      await ready(p)
      await h.tap('[data-ui="tag-edit"]')
      await sheet(p, h, 'tags-edit')
      await p.locator('[data-ui="tags-delete"]').evaluate((el) => el.scrollIntoView({ block: 'end' }))
      await h.idle(400)
    },
  },
  // Delete asks first and says the notes go with it
  {
    name: 'tags-delete',
    path: '/tags?edit=41',
    prep: async (p, h) => {
      await sheet(p, h, 'tags-edit')
      await h.tap('[data-ui="tags-delete"]')
      await sheet(p, h, 'tags-delete-dialog')
    },
  },
  // a delete that fails says so inside the question
  {
    name: 'tags-delete-error',
    path: '/tags?edit=41',
    fail: ['DELETE /tag-profiles/41'],
    prep: async (p, h) => {
      await sheet(p, h, 'tags-edit')
      await h.tap('[data-ui="tags-delete"]')
      await sheet(p, h, 'tags-delete-dialog')
      await h.tap('[data-ui="tags-delete-confirm"]')
      await p.waitForSelector('[data-ui="tags-delete-dialog"] [role="alert"]', { timeout: 10000 })
      await h.idle(300)
    },
  },
  // opened from the family tree: "Back to your family tree"
  { name: 'tags-from-tree', path: '/tags?from=tree', prep: async (p, h) => { await ready(p); await p.waitForSelector('[data-ui="back-to-tree"]'); await h.idle(400) } },
  // the list did not load: Try again
  { name: 'tags-error', path: '/tags', fail: ['/tag-profiles/mine'], prep: async (p, h) => { await p.waitForSelector('[data-ui="load-error"]', { timeout: 20000 }); await h.idle(400) } },
  // nobody yet, and a long list (the family sample's sets)
  { name: 'tags-empty', path: '/tags', family: 'empty', prep: async (p, h) => { await ready(p); await h.idle(400) } },
  { name: 'tags-many', path: '/tags', family: 'large', prep: async (p, h) => { await ready(p); await h.idle(600) } },

  // the tag's own page as its creator: "Maya Hartley's pet", the story title whole
  { name: 'tag-profile', path: '/tag-profile/41', prep: tagPage },
  { name: 'tag-profile-tree', path: '/tag-profile/41?from=tree', prep: async (p, h) => { await tagPage(p, h); await p.waitForSelector('[data-ui="back-to-tree"]') } },
  // Edit on the tag's page opens the same sheet as the Tags page
  {
    name: 'tag-profile-edit',
    path: '/tag-profile/41',
    prep: async (p, h) => {
      await tagPage(p, h)
      await h.tap('[data-ui="tag-profile-edit"]')
      await sheet(p, h, 'tags-edit')
    },
  },
  // Link to a relative
  {
    name: 'tag-profile-link',
    path: '/tag-profile/41',
    prep: async (p, h) => {
      await tagPage(p, h)
      await h.tap('[data-ui="tag-profile-link"]')
      await sheet(p, h, 'tag-link')
    },
  },
  // a relative who is not linked to Biscuit: Add how you're related, and its question
  {
    name: 'tag-profile-request',
    path: '/tag-profile/41',
    as: 'ruth',
    prep: async (p, h) => {
      await tagPage(p, h)
      await h.tap('[data-ui="tag-profile-request"]')
      await sheet(p, h, 'tag-request')
    },
  },
]
