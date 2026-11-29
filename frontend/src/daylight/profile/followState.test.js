// node --test src/daylight/profile/followState.test.js   The asker's view of a profile (the
// follow contract, 29 November 2026, "Profile" 1-4), including a server that sends none of the
// new fields.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { followState, followWords } from './followState.js'

const st = (a) => followState(a).status

test('an older server (no asks_left, no blocked) gets exactly today\'s states', () => {
  assert.equal(st({ is_following: true, status: 'accepted' }), 'accepted')
  assert.equal(st({ is_following: false, status: 'pending' }), 'pending')
  assert.equal(st({ is_following: false, status: 'rejected' }), 'declined')
  assert.equal(st({ is_following: false, status: null }), null)
  assert.equal(st(undefined), null)
  assert.equal(st({ is_following: false, status: 'rejected', asks_left: null, blocked: false }), 'declined')
})

test('declined with asks left: Ask again, with how many', () => {
  const s = followState({ is_following: false, status: 'rejected', asks_left: 3, blocked: false })
  assert.deepEqual(s, { status: 'ask-again', asksLeft: 3 })
  assert.deepEqual(followWords(s.status, 'Susie', s.asksLeft), {
    button: 'Ask again',
    body: "Susie hasn't accepted your last request. You can ask 3 more times.",
    action: 'Ask again',
  })
  assert.equal(followWords('ask-again', 'Susie', 1).body, "Susie hasn't accepted your last request. You can ask 1 more time.")
})

test('at the limit: no button and no action, whether declined or withdrawn', () => {
  assert.equal(st({ is_following: false, status: 'rejected', asks_left: 0, blocked: false }), 'asked-out')
  assert.equal(st({ is_following: false, status: null, asks_left: 0, blocked: false }), 'asked-out')
  assert.deepEqual(followWords('asked-out', 'Grace', 0), { button: null, body: "You've asked to follow Grace as many times as you can.", action: null })
})

test('pending and accepted win over the count', () => {
  assert.equal(st({ is_following: false, status: 'pending', asks_left: 0, blocked: false }), 'pending')
  assert.equal(st({ is_following: true, status: 'accepted', asks_left: null, blocked: false }), 'accepted')
})

test('you blocked them: Blocked, and Unblock', () => {
  assert.equal(st({ is_following: false, status: null, asks_left: 5, blocked: true }), 'blocked')
  assert.deepEqual(followWords('blocked', 'Rex', 5), { button: 'Blocked', body: 'You blocked Rex.', action: 'Unblock' })
})

test('today\'s words stay today\'s', () => {
  assert.deepEqual(followWords('declined', 'Tom'), { button: 'Requested', body: 'You have already asked to follow Tom.', action: null })
  assert.deepEqual(followWords(null, 'Tom'), { button: 'Request to follow', body: 'Ask to follow and Tom decides. Each story still opens only for the audience Tom picks.', action: 'Request to follow' })
  assert.equal(followWords('pending', 'Tom').body, 'Your request is with Tom. When they accept, their stories for followers open for you.')
})
