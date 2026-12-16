// The Tools tab's words and request shapes (owner: ADMIN). Pure, so tools.test.js and the
// sample can use them. The tab itself is Tools.jsx.
//
// Everything the four classic admin pages could do, and where it lives now:
//   AdminDashboard.jsx
//     counts (GET /admin/stats)                      each section's count badge; members and paid
//                                                    members are on Overview and Members (Plan: Paid)
//     links to Users, Events, Feedback               the Admins, Stories and Feedback sections
//     demo account name and last change (GET /admin/demo-account)          Demo account
//     set the demo password (PUT /admin/demo-password)                     Demo account
//     AI model: the current one, the choice, OpenRouter models off without a key
//       (GET and PUT /admin/settings/ai-model)                             AI model
//     projects: landing drafts 1-9, /admin/design, /admin/cloudflare-test  Design drafts
//   AdminUsers.jsx (GET /admin/users, PATCH /admin/users/{id}/superuser)
//     search by name, username or email; sort by joined, last sign-in, username, email or plan;
//     each member's email, plan, joined, last sign-in, stories and the dates of the first and
//     latest; give or remove admin rights; pages                           Admins
//   AdminEvents.jsx (GET /admin/events, PATCH /admin/events/{id}/visibility)
//     search titles; published or drafts; hidden ones too; sort by added, story date, title or
//     status; author, story date, photos, videos, reactions, comments, status; hide or
//     restore; pages                                                        Stories
//   AdminFeedback.jsx (GET /admin/feedback, PATCH /admin/feedback/{id})
//     newest first, filtered by status; kind, date, who (or anonymous), the message, page,
//     email, attachment; change the status; notes only admins see; a reply the member sees;
//     pages                                                                 Feedback

/** The classic routes send naive UTC times (datetime.utcnow, no zone): read them as UTC. */
export const utc = (x) => (x && !/(Z|[+-]\d\d:?\d\d)$/.test(x) ? `${x}Z` : x)
/** A story's own date and time are the wall clock where it happened: its day, as written. */
export const wallDay = (x) => (x && /^\d{4}-\d\d-\d\d/.test(x) ? `${x.slice(0, 10)}T12:00:00Z` : x)

/** The sections, in order. `key` is ?section= (query.js TOOL_SECTIONS). */
export const SECTIONS = [
  { key: 'feedback', title: 'Feedback', note: 'What members sent, newest first.' },
  { key: 'stories', title: 'Stories', note: 'Find a story, and hide one that should not be seen.' },
  { key: 'admins', title: 'Admins', note: 'Who can open this page.' },
  { key: 'demo', title: 'Demo account', note: 'The account behind the demo sign-in.' },
  { key: 'ai', title: 'AI model', note: 'The model that helps members write stories.' },
  { key: 'drafts', title: 'Design drafts', note: 'Older designs, kept to look back at.' },
]

/** The count on a closed section's header, from GET /admin/stats (null: none). */
export function sectionCount(key, stats) {
  if (!stats) return null
  const n = (x) => Number(x || 0).toLocaleString('en-US')
  if (key === 'feedback') return stats.new_feedback ? { text: `${n(stats.new_feedback)} new`, wash: 'sun' } : { text: `${n(stats.total_feedback)} in all` }
  if (key === 'stories') return { text: `${n(stats.total_events)} ${stats.total_events === 1 ? 'story' : 'stories'}` }
  if (key === 'admins') return { text: `${n(stats.superusers)} ${stats.superusers === 1 ? 'admin' : 'admins'}` }
  return null
}

// ---------------------------------------------------------------- feedback
export const FEEDBACK_STATUS = [
  { value: 'new', label: 'New', wash: 'sun' },
  { value: 'in_progress', label: 'In progress', wash: 'azure' },
  { value: 'resolved', label: 'Resolved', wash: 'lime' },
  { value: 'closed', label: 'Closed' },
]
export const FEEDBACK_FILTERS = [{ value: '', label: 'All' }, ...FEEDBACK_STATUS]
const KIND = { bug: { label: 'Problem', wash: 'zest' }, feature: { label: 'Idea', wash: 'violet' }, general: { label: 'Comment' } }
export const feedbackKind = (type) => KIND[type] || { label: type ? `${type[0].toUpperCase()}${type.slice(1)}` : 'Comment' }
export const feedbackStatus = (v) => FEEDBACK_STATUS.find((x) => x.value === v) || { value: v, label: v || 'New' }
/** Who sent it: "Ava Adams", "@ava", or Anonymous. */
export const senderName = (f) => f.display_name || (f.username ? `@${f.username}` : 'Anonymous')
export const feedbackQuery = ({ status, page, pageSize }) => ({ status_filter: status || null, skip: (page - 1) * pageSize, limit: pageSize })
/** "3 new", "14 in all", or for a filter: "2 in progress". */
export function feedbackCountLine(total, status) {
  if (total == null) return ''
  if (!status) return `${total.toLocaleString('en-US')} in all`
  return `${total.toLocaleString('en-US')} ${feedbackStatus(status).label.toLowerCase()}`
}
export const isVideo = (url) => /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url || '') || /\/video\//.test(url || '')

// ---------------------------------------------------------------- stories
export const STORY_FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
]
export const STORY_SORTS = [
  { value: 'created_at', label: 'Added' },
  { value: 'start_date', label: 'Story date' },
  { value: 'title', label: 'Title' },
  { value: 'is_published', label: 'Status' },
]
// who can open a story: the words of create/maker.js AUDIENCES, kept here so the admin
// chunk does not load the story maker
const AUDIENCE = {
  private: 'Only the author',
  close_family: 'Close family',
  followers: 'Followers',
  custom_group: 'A custom group',
  public: 'Anyone with the link',
}
export const audienceLabel = (level) => AUDIENCE[level || 'public'] || level
export function storyStatus(e) {
  if (e.is_deleted) return { label: 'Hidden', wash: 'zest' }
  if (e.is_published) return { label: 'Published', wash: 'lime' }
  return { label: 'Draft', wash: 'sun' }
}
export const storiesQuery = ({ search, status, hidden, sort, order, page, pageSize }) => ({
  search: search?.trim() || null,
  include_deleted: !!hidden,
  status_filter: status || 'all',
  sort_by: sort,
  sort_order: order,
  skip: (page - 1) * pageSize,
  limit: pageSize,
})
const plural = (n, one, many = `${one}s`) => `${Number(n || 0).toLocaleString('en-US')} ${n === 1 ? one : many}`
/** "12 photos · 1 video · 8 reactions · 3 comments" (the zeros left out, but never empty). */
export function storyCounts(e) {
  const parts = [
    e.photo_count ? plural(e.photo_count, 'photo') : null,
    e.video_count ? plural(e.video_count, 'video') : null,
    e.reaction_count ? plural(e.reaction_count, 'reaction') : null,
    e.comment_count ? plural(e.comment_count, 'comment') : null,
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'No photos, reactions or comments yet'
}

// ---------------------------------------------------------------- admins (members)
export const MEMBER_SORTS = [
  { value: 'created_at', label: 'Joined' },
  { value: 'last_login', label: 'Last signed in' },
  { value: 'username', label: 'Username' },
  { value: 'email', label: 'Email' },
  { value: 'subscription_tier', label: 'Plan' },
]
export const usersQuery = ({ search, sort, order, page, pageSize }) => ({
  search: search?.trim() || null,
  sort_by: sort,
  sort_order: order,
  skip: (page - 1) * pageSize,
  limit: pageSize,
})
export const memberName = (u) => u.display_name || u.full_name || u.username
const TIER = { free: 'Free', premium: 'Premium', family: 'Family' }
export function planLabel(u) {
  const tier = TIER[u.subscription_tier] || u.subscription_tier || 'Free'
  const st = u.subscription_status
  if (st === 'trial') return `${tier} · trial`
  if (st && st !== 'active') return `${tier} · ${st.replace(/_/g, ' ')}`
  return tier
}
/** One page of 1-based `page` from a skip/limit answer. */
export const pageOf = (skip, limit) => Math.floor((skip || 0) / (limit || 1)) + 1

// ---------------------------------------------------------------- demo account
/** What is wrong with a new demo password, or null. The server asks for 4 characters. */
export function demoPasswordProblem(pw) {
  if (!pw || !pw.trim()) return 'Type the new password.'
  if (pw.length < 4) return 'Use at least 4 characters.'
  return null
}

// ---------------------------------------------------------------- AI model
const PROVIDER = { anthropic: 'Anthropic', openrouter: 'OpenRouter' }
export const providerLabel = (p) => PROVIDER[p] || p
/** A model the server would refuse: an OpenRouter one with no OpenRouter key. */
export const modelBlocked = (m, data) => m.provider === 'openrouter' && !data?.has_openrouter_key

// ---------------------------------------------------------------- design drafts
export const DRAFT_PAGES = [
  { to: '/admin/design', label: 'Feed card hover effects', note: 'Four glass overlays for the feed cards.' },
  { to: '/admin/cloudflare-test', label: 'Cloudinary to Cloudflare', note: 'Costs, and HEIC and video trimming in the browser.' },
  ...[
    ['Refined current', 'Stronger motion and type.'],
    ['Emotional narrative', 'A story told in chapters as you scroll.'],
    ['Visual gallery', 'Photos first, in a masonry grid.'],
    ['Apple minimal', 'Very clean, lots of space.'],
    ['Bento grid', 'Tiles, in a modern product style.'],
    ['Dark premium', 'Glass and glow on dark.'],
    ['Split screen', 'Words on one side, pictures on the other.'],
    ['Social proof', 'Built around families who use it.'],
    ['Emotional convert', 'Heart first, against social media.'],
  ].map(([label, note], i) => ({ to: `/admin/landing-${i + 1}`, label: `Landing draft ${i + 1}: ${label}`, note })),
]
