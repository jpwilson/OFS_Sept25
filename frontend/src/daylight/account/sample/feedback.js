// My Feedback in sample mode (owner: the Billing and My Feedback batch). The shapes are
// backend/app/api/feedback.py's:
//   GET  /feedback/my-feedback  {feedback: [{id, feedback_type, message, status, attachment_url,
//                                admin_reply, admin_reply_at, created_at}]}, newest first
//   POST /feedback              body {feedback_type, message, ...} -> {id, feedback_type, message,
//                                status: 'new', created_at}; 400 for a type other than bug,
//                                feature or general, or a message under 10 characters
// Maya has sent three (one of each status the page draws, two with a reply); everyone else
// in the cast has sent none. What is sent in the sample is added to the list.
// Failing loads: a scene's `fail` list, or /__fx/fail?path=/feedback/my-feedback.
const SENT = {
  maya: [
    {
      id: 31,
      feedback_type: 'bug',
      message: 'When I add a caption on my phone, the keyboard covers the Save button and I have to close the keyboard first.',
      status: 'new',
      attachment_url: null,
      admin_reply: null,
      admin_reply_at: null,
      created_at: '2026-11-21T19:42:00',
    },
    {
      id: 27,
      feedback_type: 'feature',
      message: 'Could the family tree show whose birthday is coming up this month? I always find out a day late.',
      status: 'in_progress',
      attachment_url: null,
      admin_reply: 'Thank you, Maya. We are looking into this and will write here when we know more.',
      admin_reply_at: '2026-11-12T15:10:00',
      created_at: '2026-11-10T08:05:00',
    },
    {
      id: 18,
      feedback_type: 'general',
      message: 'Just wanted to say my dad loved reading our stories from the summer. Thank you for making this.',
      status: 'resolved',
      attachment_url: null,
      admin_reply: 'That made our day. Thank you for telling us.',
      admin_reply_at: '2026-10-03T11:30:00',
      created_at: '2026-10-02T21:16:00',
    },
  ],
}

const TYPES = ['bug', 'feature', 'general']

export function answer(req, state, { ok, err, clone }) {
  const { method: m, path: p, body } = req
  const isList = m === 'GET' && p === '/feedback/my-feedback'
  const isSend = m === 'POST' && p === '/feedback'
  if (!isList && !isSend) return undefined
  const acc = (state.account ||= {})
  const all = (acc.feedback ||= {})
  const viewer = state.viewer || 'maya'
  const items = (all[viewer] ||= clone(SENT[viewer] || []))
  if (isList) return ok({ feedback: clone(items) })
  if (!TYPES.includes(body?.feedback_type)) return err(400, 'Invalid feedback type. Must be one of: bug, feature, general')
  const message = String(body?.message || '').trim()
  if (message.length < 10) return err(400, 'Please provide a more detailed message (at least 10 characters)')
  const created_at = new Date().toISOString().replace('Z', '')
  const id = Math.max(0, ...Object.values(all).flat().map((f) => f.id), ...Object.values(SENT).flat().map((f) => f.id)) + 1
  const item = { id, feedback_type: body.feedback_type, message, status: 'new', attachment_url: body.attachment_url || null, admin_reply: null, admin_reply_at: null, created_at }
  items.unshift(item)
  return ok({ id, feedback_type: item.feedback_type, message, status: 'new', created_at })
}
