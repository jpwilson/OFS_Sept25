// node --test src/daylight/account/blockWords.test.js   The words for asking again, muting and
// blocking, against the follow contract (29 November 2026), and Settings' one list.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { W, failLine, mutedAndBlocked, requestLine } from './blockWords.js'

test('the request card says the contract words', () => {
  assert.equal(W.moreFor('Susie'), "More for Susie's request")
  assert.equal(W.mute('Susie'), 'Mute Susie')
  assert.equal(W.unmute('Susie'), 'Unmute Susie')
  assert.equal(W.block('Susie'), 'Block Susie')
  assert.equal(W.muteNote, 'No bell or email for their requests. Their stories leave your feed.')
  assert.equal(W.blockNote, "They can't follow you or ask again. They aren't told.")
  assert.equal(W.declined('Rory'), 'You said not now. If Rory asks again, it shows here.')
  assert.equal(W.muted('Rory'), "Muted. No bell or email for Rory's requests, and their stories leave your feed.")
  const b = W.blocked('Rory')
  assert.equal(`${b.before}${b.link}${b.after}`, "Blocked. Rory can't ask to follow you now. You can undo this in Settings.")
  assert.equal(W.settingsLink, '/settings#muted')
})

test('the dialogs say the contract words', () => {
  assert.equal(W.blockTitle('Rex'), 'Block Rex?')
  assert.equal(W.blockBody('Rex'), "Rex won't be able to follow you or ask again, and you'll stop following each other. We won't tell them. You can unblock in Settings.")
  assert.equal(W.unblockTitle('Rex'), 'Unblock Rex?')
  assert.equal(W.unblockBody('Rex'), "Rex can ask to follow you again. Nothing else comes back: you'd each need to follow again.")
  assert.equal(W.unblocked('Rex'), "Unblocked Rex. They're still muted.")
  assert.deepEqual([W.notNow, W.blockYes, W.unblockYes], ['Not now', 'Block', 'Unblock'])
})

test('the profile counts the asks left, one and many', () => {
  assert.equal(W.askAgainBody('Susie', 3), "Susie hasn't accepted your last request. You can ask 3 more times.")
  assert.equal(W.askAgainBody('Susie', 1), "Susie hasn't accepted your last request. You can ask 1 more time.")
  assert.equal(W.askedOutBody('Grace'), "You've asked to follow Grace as many times as you can.")
  assert.equal(W.blockedBody('Rex'), 'You blocked Rex.')
})

test('no line tells anyone they were muted or blocked, and none says events', () => {
  const all = JSON.stringify(Object.values(W).map((v) => (typeof v === 'function' ? v('Sam', 2) : v)))
  assert.doesNotMatch(all, /\bevents?\b/i)
  assert.doesNotMatch(all, /\byou were (muted|blocked)\b/i)
})

test('requestLine: today\'s line for a first ask or an older server, "Asked again" from the second', () => {
  assert.equal(requestLine({}), null)
  assert.equal(requestLine({ ask_number: null }), null)
  assert.equal(requestLine({ ask_number: 1 }), null)
  assert.equal(requestLine({ ask_number: 2 }), 'Asked again to follow you')
  assert.equal(requestLine({ ask_number: 5 }), 'Asked again to follow you')
})

test('failLine: the server\'s detail (a 503 from block), else the card\'s own line', () => {
  assert.equal(failLine({ status: 503, message: "Blocking isn't ready yet. Try again later." }), "Blocking isn't ready yet. Try again later.")
  assert.equal(failLine({ status: 500, message: 'Request failed (500)' }), 'That did not go through. Try again in a moment.')
  assert.equal(failLine(null, 'x'), 'x')
})

test('mutedAndBlocked: blocked first, each person once, muted after', () => {
  const muted = [
    { id: 142, username: 'rex', full_name: 'Rex Dawson', avatar_url: null },
    { id: 143, username: 'rory', full_name: 'Rory Quinn', avatar_url: null },
  ]
  const blocked = [{ id: 142, username: 'rex', full_name: 'Rex Dawson', avatar_url: null, blocked_at: '2026-11-20T10:00:00' }]
  assert.deepEqual(
    mutedAndBlocked(muted, blocked).map((r) => [r.id, r.blocked]),
    [[142, true], [143, false]],
  )
  assert.deepEqual(mutedAndBlocked(undefined, undefined), [])
  assert.equal(mutedAndBlocked([{ id: 9, username: 'sam', full_name: '' }], [])[0].name, 'sam')
})
