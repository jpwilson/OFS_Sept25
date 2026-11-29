// Plan and billing, and My Feedback (round 1, the Billing and My Feedback batch; plan B "B10").
// The plain `billing` and `my-feedback` scenes in check-overlap.mjs show Maya's two payments and
// three messages (account/sample/billing.js, feedback.js). These add the plans a member can be
// on and every load that can fail, which must say so with Try again in place, never "No
// payments yet" or "No feedback yet".
// Run: node scripts/daylight/check-overlap.mjs --base http://127.0.0.1:<port> --vp 393x680,375x560,360x540 --only billing-trial,billing-earlybird,billing-trialend,billing-ending,billing-lapsed,billing-error,billing-payments-error,billing-receipts-error,billing-receipt-save-error,my-feedback-error

// what the member's account says (applied to GET /users/me); the fake clock is 26 November 2026
export const ME = {
  billingEnding: { subscription_status: 'canceled', subscription_tier: 'premium', subscription_ends_at: '2027-01-02T00:00:00' },
  billingLapsed: { subscription_status: 'expired', subscription_tier: 'free', subscription_ends_at: '2026-10-02T00:00:00' },
}

// the receipt switch, tapped once its setting has loaded (it is disabled until then)
const tapReceipts = async (page, h) => {
  const sw = page.locator('[data-ui="billing-receipts"] [role="switch"]')
  await sw.waitFor({ state: 'visible', timeout: 10000 })
  await page.waitForFunction(() => !document.querySelector('[data-ui="billing-receipts"] [role="switch"]')?.disabled, null, { timeout: 10000 })
  await sw.scrollIntoViewIfNeeded()
  await h.tap(sw)
  await page.waitForSelector('[data-ui="billing-receipts"] [role="alert"]', { timeout: 10000 })
  await h.idle(300)
}
const loadError = (page) => page.waitForSelector('[data-ui="load-error"]', { timeout: 10000 })

export default [
  // the plans: in the trial (the prices and the two buttons), the first five days' offer, the
  // trial over, Pro ending on a date, and a plan that ended (payments still shown)
  { name: 'billing-trial', path: '/billing', me: 'trial' },
  { name: 'billing-earlybird', path: '/billing', me: 'earlybird' },
  { name: 'billing-trialend', path: '/billing', me: 'trialend' },
  { name: 'billing-ending', path: '/billing', me: 'billingEnding' },
  { name: 'billing-lapsed', path: '/billing', me: 'billingLapsed' },
  // failed loads: both, the payments alone, the receipt setting alone (its switch disabled),
  // and a receipt change that did not save (said under the switch)
  { name: 'billing-error', path: '/billing', fail: ['/stripe/payment-history', 'GET /stripe/receipt-preference'], prep: async (page) => loadError(page) },
  { name: 'billing-payments-error', path: '/billing', fail: ['/stripe/payment-history'], prep: async (page) => loadError(page) },
  { name: 'billing-receipts-error', path: '/billing', fail: ['GET /stripe/receipt-preference'], prep: async (page) => loadError(page) },
  { name: 'billing-receipt-save-error', path: '/billing', fail: ['PUT /stripe/receipt-preference'], noSweep: true, prep: tapReceipts },
  // My Feedback that did not load
  { name: 'my-feedback-error', path: '/my-feedback', fail: ['/feedback/my-feedback'], prep: async (page) => loadError(page) },
]
