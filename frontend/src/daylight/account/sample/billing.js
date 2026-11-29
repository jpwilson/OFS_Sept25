// Plan and billing in sample mode (owner: the Billing and My Feedback batch). The shapes are
// backend/app/api/stripe_api.py's:
//   GET  /stripe/payment-history        {payments: [{date, description, amount, status, invoice_pdf_url}], total_spent}
//   GET  /stripe/receipt-preference     {notify_payment_receipts}
//   PUT  /stripe/receipt-preference     body {enabled} -> {message, notify_payment_receipts}
//   POST /stripe/email-billing-history  {message}; 400 when there are no payments
// Maya has been on Pro (annual) since 2 November 2025 (her /users/me), so she has paid twice;
// the server formats dates "%b %d, %Y", newest first, and the description is Stripe's line
// item. Everyone else in the cast has paid nothing, as production answers a member with no
// Stripe customer. Failing loads: a scene's `fail` list, or /__fx/fail?path=/stripe/*.
const PAID = {
  maya: {
    payments: [
      { date: 'Nov 02, 2026', description: '1 × Our Family Socials Pro (at $108.00 / year)', amount: '$108.00', status: 'Paid', invoice_pdf_url: null },
      { date: 'Nov 02, 2025', description: '1 × Our Family Socials Pro (at $108.00 / year)', amount: '$108.00', status: 'Paid', invoice_pdf_url: null },
    ],
    total_spent: '$216.00',
  },
}

const seed = (viewer) => ({ ...(PAID[viewer] || { payments: [], total_spent: '$0.00' }), notify_payment_receipts: false })

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, body } = req
  if (!p.startsWith('/stripe/')) return undefined
  const acc = (state.account ||= {})
  const all = (acc.billing ||= {})
  const viewer = state.viewer || 'maya'
  const b = (all[viewer] ||= seed(viewer))
  if (m === 'GET' && p === '/stripe/payment-history') return ok({ payments: clone(b.payments), total_spent: b.total_spent })
  if (m === 'GET' && p === '/stripe/receipt-preference') return ok({ notify_payment_receipts: b.notify_payment_receipts })
  if (m === 'PUT' && p === '/stripe/receipt-preference') {
    b.notify_payment_receipts = !!body?.enabled
    return ok({ message: 'Receipt preference updated', notify_payment_receipts: b.notify_payment_receipts })
  }
  if (m === 'POST' && p === '/stripe/email-billing-history') {
    if (!b.payments.length) return err(400, 'No payments to include in history')
    return ok({ message: 'Billing history sent to your email' })
  }
  return undefined
}
