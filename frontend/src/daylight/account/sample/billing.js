// Plan and billing in sample mode (rails; the Billing batch owns it from here). The shapes
// are backend/app/api/stripe_api.py's. The sample member has never paid, so the history is
// empty, as production answers a member with no Stripe customer.
//   GET /stripe/payment-history      {payments: [], total_spent: '$0.00'}
//   GET /stripe/receipt-preference   {notify_payment_receipts}
//   PUT /stripe/receipt-preference   body {enabled} -> {message, notify_payment_receipts}
const seed = () => ({ payments: [], total_spent: '$0.00', notify_payment_receipts: false })

export function answer(req, state, { ok, clone }) {
  const { method: m, path: p, body } = req
  if (!p.startsWith('/stripe/')) return undefined
  const acc = (state.account ||= {})
  const b = (acc.billing ||= seed())
  if (m === 'GET' && p === '/stripe/payment-history') return ok({ payments: clone(b.payments), total_spent: b.total_spent })
  if (m === 'GET' && p === '/stripe/receipt-preference') return ok({ notify_payment_receipts: b.notify_payment_receipts })
  if (m === 'PUT' && p === '/stripe/receipt-preference') {
    b.notify_payment_receipts = !!body?.enabled
    return ok({ message: 'Receipt preference updated', notify_payment_receipts: b.notify_payment_receipts })
  }
  return undefined
}
