// node --test src/daylight/admin/   (owner: ADMIN). The Tools tab: the sample answers every
// route the tab calls with the server's shapes and refusals, and the words and request
// shapes in tools.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { answer, tools } from './sample.js'
import { readQuery, writeQuery, TOOL_SECTIONS } from './query.js'
import {
  SECTIONS, sectionCount, feedbackQuery, feedbackCountLine, senderName, storiesQuery, storyStatus, storyCounts, usersQuery,
  planLabel, demoPasswordProblem, modelBlocked, audienceLabel, pageOf, DRAFT_PAGES, utc, wallDay,
} from './tools.js'

const SNAP = fileURLToPath(new URL('../../../scripts/daylight/fixtures/sample.json', import.meta.url))
const haveSnap = fs.existsSync(SNAP)
const state = () => ({ db: JSON.parse(fs.readFileSync(SNAP, 'utf8')), viewer: 'maya' })
const ask = (st, method, path, query = {}, body) => answer({ method, path, query, body }, st, {})
const skip = !haveSnap && 'no sample.json (run build-sample.mjs)'

// every route the Tools tab calls (api.js), as it calls them
const ROUTES = [
  ['GET', '/admin/stats'],
  ['GET', '/admin/feedback', feedbackQuery({ status: '', page: 1, pageSize: 20 })],
  ['PATCH', '/admin/feedback/414', {}, { status: 'in_progress' }],
  ['GET', '/admin/events', storiesQuery({ search: '', status: 'all', hidden: false, sort: 'created_at', order: 'desc', page: 1, pageSize: 20 })],
  ['PATCH', '/admin/events/104/visibility'],
  ['GET', '/admin/users', usersQuery({ search: '', sort: 'created_at', order: 'desc', page: 1, pageSize: 20 })],
  ['PATCH', '/admin/users/103/superuser', {}, { is_superuser: true }],
  ['GET', '/admin/demo-account'],
  ['PUT', '/admin/demo-password', {}, { password: 'sample-pass-9' }],
  ['GET', '/admin/settings/ai-model'],
  ['PUT', '/admin/settings/ai-model', {}, { model_id: 'anthropic/claude-sonnet-4-5-20250514' }],
]

test('the sample answers every route the Tools tab calls', { skip }, () => {
  const st = state()
  for (const [m, p, q, b] of ROUTES) {
    const r = ask(st, m, p, q, b)
    assert.ok(r, `${m} ${p} has no sample answer`)
    assert.equal(r.status, 200, `${m} ${p}: ${JSON.stringify(r.json)}`)
  }
  assert.equal(tools({ method: 'GET', path: '/admin/ai/transcribe' }, st), undefined)
})

test('feedback: newest first, filtered, long and empty, and the owner changes stick', { skip }, () => {
  const st = state()
  const all = ask(st, 'GET', '/admin/feedback', { skip: 0, limit: 50 }).json
  assert.equal(all.total, 14)
  assert.deepEqual(Object.keys(all.feedback[0]).sort(), ['admin_notes', 'admin_reply', 'admin_reply_at', 'attachment_url', 'created_at', 'display_name', 'email', 'feedback_type', 'id', 'is_mobile', 'message', 'page_url', 'status', 'user_id', 'username'].sort())
  const times = all.feedback.map((f) => f.created_at)
  assert.deepEqual(times, [...times].sort().reverse())
  assert.ok(all.feedback.some((f) => f.message.length > 800), 'a long message')
  assert.ok(all.feedback.some((f) => f.display_name?.length > 40), 'a long name')
  assert.ok(all.feedback.some((f) => f.user_id == null), 'an anonymous one')
  assert.ok(all.feedback.some((f) => f.attachment_url), 'an attachment')
  assert.equal(ask(st, 'GET', '/admin/feedback', { status_filter: 'closed' }).json.total, 0, 'Closed is the empty list')
  const page2 = ask(st, 'GET', '/admin/feedback', { skip: 10, limit: 10 }).json
  assert.equal(page2.feedback.length, 4)
  const id = all.feedback[0].id
  ask(st, 'PATCH', `/admin/feedback/${id}`, {}, { status: 'resolved' })
  ask(st, 'PATCH', `/admin/feedback/${id}`, {}, { admin_notes: 'Fixed in the next release.' })
  ask(st, 'PATCH', `/admin/feedback/${id}`, {}, { admin_reply: 'Thanks, fixed now.' })
  const f = ask(st, 'GET', '/admin/feedback', {}).json.feedback.find((x) => x.id === id)
  assert.equal(f.status, 'resolved')
  assert.equal(f.admin_notes, 'Fixed in the next release.')
  assert.equal(f.admin_reply, 'Thanks, fixed now.')
  assert.ok(f.admin_reply_at)
  assert.equal(ask(st, 'PATCH', '/admin/feedback/1', {}, { status: 'new' }).status, 404)
  assert.equal(ask(st, 'GET', '/admin/stats').json.new_feedback, 2)
})

test('stories: search, status, hidden, sort, and hide and restore', { skip }, () => {
  const st = state()
  const q = (x = {}) => ask(st, 'GET', '/admin/events', storiesQuery({ search: '', status: 'all', hidden: false, sort: 'created_at', order: 'desc', page: 1, pageSize: 50, ...x })).json
  const visible = q()
  assert.equal(visible.total, 13)
  assert.ok(visible.events.every((e) => !e.is_deleted))
  assert.equal(q({ hidden: true }).total, 14)
  assert.ok(q({ status: 'draft' }).events.every((e) => !e.is_published))
  assert.equal(q({ search: 'TETONS' }).total, 1)
  assert.equal(q({ search: 'nothing like this' }).total, 0)
  const titles = q({ sort: 'title', order: 'asc' }).events.map((e) => e.title.toLowerCase())
  assert.deepEqual(titles, [...titles].sort())
  const dates = q({ sort: 'start_date', order: 'desc' }).events.map((e) => e.event_date)
  assert.deepEqual(dates, [...dates].sort().reverse())
  const r = ask(st, 'PATCH', '/admin/events/104/visibility')
  assert.equal(r.json.is_deleted, true)
  assert.equal(q().total, 12)
  assert.equal(ask(st, 'PATCH', '/admin/events/104/visibility').json.is_deleted, false)
  assert.equal(ask(st, 'PATCH', '/admin/events/9999/visibility').status, 404)
  assert.deepEqual(Object.keys(visible.events[0]).sort(), ['author_id', 'comment_count', 'created_at', 'creator_username', 'event_date', 'id', 'is_deleted', 'is_published', 'photo_count', 'privacy_level', 'reaction_count', 'slug', 'title', 'video_count', 'view_count'].sort())
})

test('admins: search, sort, never your own rights, and the counts follow', { skip }, () => {
  const st = state()
  const q = (x = {}) => ask(st, 'GET', '/admin/users', usersQuery({ search: '', sort: 'created_at', order: 'desc', page: 1, pageSize: 25, ...x })).json
  const first = q()
  assert.ok(first.total > 100)
  assert.equal(first.users.length, 25)
  assert.equal(q({ search: 'fitzgerald' }).total, 1)
  assert.equal(q({ search: 'maya@example' }).users[0].username, 'maya')
  const emails = q({ sort: 'email', order: 'asc', pageSize: 100 }).users.map((u) => u.email.toLowerCase())
  assert.deepEqual(emails, [...emails].sort())
  // Postgres puts never-signed-in members first when the newest sign-in is asked for
  const legacyFirst = q({ sort: 'last_login', order: 'desc', pageSize: 100 }).users
  assert.ok(legacyFirst.findIndex((u) => u.last_login) >= 0)
  const maya = q({ search: 'maya@example' }).users[0]
  assert.equal(maya.is_superuser, true, 'the signed-in sample member is an admin')
  assert.equal(ask(st, 'PATCH', `/admin/users/${maya.id}/superuser`, {}, { is_superuser: false }).status, 400)
  const before = ask(st, 'GET', '/admin/stats').json.superusers
  const tom = q({ search: 'tom@example' }).users[0]
  assert.equal(ask(st, 'PATCH', `/admin/users/${tom.id}/superuser`, {}, { is_superuser: true }).status, 200)
  assert.equal(ask(st, 'GET', '/admin/stats').json.superusers, before + 1)
  assert.equal(q({ search: 'tom@example' }).users[0].is_superuser, true)
  assert.equal(ask(st, 'PATCH', '/admin/users/99999/superuser', {}, { is_superuser: true }).status, 404)
  const withStories = first.users.find((u) => u.event_count > 0)
  if (withStories) assert.ok(withStories.earliest_event && withStories.latest_event && withStories.earliest_event <= withStories.latest_event)
})

test('demo password and AI model: the server’s refusals', { skip }, () => {
  const st = state()
  assert.equal(ask(st, 'PUT', '/admin/demo-password', {}, { password: 'abc' }).status, 400)
  assert.equal(ask(st, 'PUT', '/admin/demo-password', {}, { password: 'sample-pass-9' }).status, 200)
  assert.doesNotMatch(JSON.stringify(st), /sample-pass-9/, 'the sample never keeps the password')
  assert.equal(ask(st, 'GET', '/admin/demo-account').json.updated_at.slice(0, 10), '2026-11-26')
  const ai = ask(st, 'GET', '/admin/settings/ai-model').json
  assert.equal(ai.available_models.length, 7)
  assert.equal(ask(st, 'PUT', '/admin/settings/ai-model', {}, { model_id: 'openrouter/openai/gpt-4o' }).status, 400)
  assert.equal(ask(st, 'PUT', '/admin/settings/ai-model', {}, { model_id: 'nope' }).status, 400)
  ask(st, 'PUT', '/admin/settings/ai-model', {}, { model_id: 'anthropic/claude-sonnet-4-5-20250514' })
  assert.equal(ask(st, 'GET', '/admin/settings/ai-model').json.current_model, 'anthropic/claude-sonnet-4-5-20250514')
})

test('the empty sample empties every list', { skip }, () => {
  const st = state()
  const e = { __overview: 'empty' }
  assert.equal(ask(st, 'GET', '/admin/feedback', e).json.total, 0)
  assert.equal(ask(st, 'GET', '/admin/events', e).json.total, 0)
  assert.equal(ask(st, 'GET', '/admin/users', e).json.total, 0)
  assert.deepEqual(ask(st, 'GET', '/admin/stats', e).json.total_users, 0)
})

test('?section= opens a Tools section, and only on the Tools tab', () => {
  assert.deepEqual(TOOL_SECTIONS, SECTIONS.map((x) => x.key))
  assert.equal(readQuery('?tab=tools&section=stories').section, 'stories')
  assert.equal(readQuery('?tab=tools&section=nope').section, null)
  assert.equal(writeQuery({ ...readQuery(''), tab: 'tools', section: 'admins' }), '?range=7d&tab=tools&section=admins')
  assert.equal(writeQuery({ ...readQuery(''), tab: 'members', section: 'admins' }, 'section=admins'), '?range=7d&tab=members')
})

test('tools.js: words and request shapes', () => {
  assert.deepEqual(feedbackQuery({ status: '', page: 3, pageSize: 20 }), { status_filter: null, skip: 40, limit: 20 })
  assert.equal(feedbackCountLine(14, ''), '14 in all')
  assert.equal(feedbackCountLine(2, 'in_progress'), '2 in progress')
  assert.equal(senderName({ username: null }), 'Anonymous')
  assert.equal(senderName({ username: 'ava' }), '@ava')
  assert.deepEqual(storiesQuery({ search: '  maui ', status: 'draft', hidden: true, sort: 'title', order: 'asc', page: 2, pageSize: 20 }), { search: 'maui', include_deleted: true, status_filter: 'draft', sort_by: 'title', sort_order: 'asc', skip: 20, limit: 20 })
  assert.equal(storiesQuery({ search: '   ', page: 1, pageSize: 20 }).search, null)
  assert.equal(storyStatus({ is_deleted: true, is_published: true }).label, 'Hidden')
  assert.equal(storyStatus({ is_published: false }).label, 'Draft')
  assert.equal(storyCounts({ photo_count: 1, video_count: 0, reaction_count: 2, comment_count: 0 }), '1 photo · 2 reactions')
  assert.match(storyCounts({}), /^No /)
  assert.equal(audienceLabel(null), 'Anyone with the link')
  assert.equal(planLabel({ subscription_tier: 'family', subscription_status: 'active' }), 'Family')
  assert.equal(planLabel({ subscription_tier: 'free', subscription_status: 'trial' }), 'Free · trial')
  assert.equal(demoPasswordProblem(''), 'Type the new password.')
  assert.equal(demoPasswordProblem('   '), 'Type the new password.')
  assert.equal(demoPasswordProblem('abc'), 'Use at least 4 characters.')
  assert.equal(demoPasswordProblem('abcd'), null)
  assert.equal(modelBlocked({ provider: 'openrouter' }, { has_openrouter_key: false }), true)
  assert.equal(modelBlocked({ provider: 'anthropic' }, { has_openrouter_key: false }), false)
  assert.equal(pageOf(40, 20), 3)
  assert.equal(utc('2026-11-02T15:00:00'), '2026-11-02T15:00:00Z')
  assert.equal(utc('2026-11-02T15:00:00.123456'), '2026-11-02T15:00:00.123456Z')
  assert.equal(utc('2026-11-02T15:00:00Z'), '2026-11-02T15:00:00Z')
  assert.equal(utc('2026-11-02T15:00:00-06:00'), '2026-11-02T15:00:00-06:00')
  assert.equal(utc(null), null)
  assert.equal(wallDay('2026-11-14T23:30:00'), '2026-11-14T12:00:00Z')
  assert.deepEqual(sectionCount('feedback', { new_feedback: 3, total_feedback: 14 }), { text: '3 new', wash: 'sun' })
  assert.deepEqual(sectionCount('feedback', { new_feedback: 0, total_feedback: 14 }), { text: '14 in all' })
  assert.equal(sectionCount('admins', { superusers: 1 }).text, '1 admin')
  assert.equal(sectionCount('demo', {}), null)
  assert.equal(new Set(DRAFT_PAGES.map((d) => d.to)).size, 11)
})
