// My Feedback in sample mode (rails; the My Feedback batch owns it from here). The shape is
// backend/app/api/feedback.py's: {feedback: [{id, feedback_type, message, status,
// attachment_url, admin_reply, admin_reply_at, created_at}]}. The sample member has sent none.
export function answer(req, state, { ok, clone }) {
  const { method: m, path: p } = req
  if (!(m === 'GET' && p === '/feedback/my-feedback')) return undefined
  const acc = (state.account ||= {})
  const items = (acc.feedback ||= [])
  return ok({ feedback: clone(items) })
}
