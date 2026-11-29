// An example scene file (rails, round/account-1). check-overlap.mjs and walk.mjs load every
// scripts/daylight/scenes/*.mjs, so each batch keeps its scenes in its own file here
// (settings.mjs, notifications.mjs, ...) and never edits the shared list.
//
// Export a default array of scenes. A scene:
//   name     unique across every file (check-overlap --list prints them all)
//   path     where it opens, signed in as maya unless `as` says otherwise (`as: null` signed out)
//   prep     async (page, h) => {...}: open what a person would open. h.tap(selector|locator),
//            h.idle(ms), h.scrollTo(selector, at), h.desktop, h.index
//   fail     API routes that answer 500 while this scene runs, on this page only:
//            ['/stripe/payment-history'] or ['PUT /users/me/notification-preferences']
//   me       a key of ME (an account override); a file may export its own ME = {key: {...}}
//   settle, noSweep, narrow, wide, maxW: as check-overlap.mjs documents
// Run one: node scripts/daylight/check-overlap.mjs --base http://127.0.0.1:<port> --vp 393x680 --only account-kit
export default [
  // the account kit and the switch (?only=kit), so the parts every account page is built
  // from are swept at every viewport
  { name: 'account-kit', path: '/feed?only=kit', settle: 900 },
]
