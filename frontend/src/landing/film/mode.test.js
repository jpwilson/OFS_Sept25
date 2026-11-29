// node --test src/landing/film/mode.test.js (from frontend/)
import assert from 'node:assert/strict'
import test from 'node:test'
import { MIN_H, MIN_H_PHONE, canPinAt } from './mode.js'
import { FLOOD, HOLD, ORDER, sceneAt } from './timeline.js'

// Phones in Safari: the small viewport (svh, toolbar showing) does not move; innerHeight does.
const SHORT_PHONES = [
  { name: 'iPhone X / XS / 11 Pro', width: 375, svh: 635, shown: 635, hidden: 718 },
  { name: 'iPhone 12 mini', width: 375, svh: 635, shown: 635, hidden: 718 },
  { name: 'iPhone 13 mini', width: 375, svh: 635, shown: 635, hidden: 718 },
  { name: 'iPhone 8 Plus', width: 414, svh: 622, shown: 622, hidden: 696 },
]
const TALL_PHONES = [
  { name: 'iPhone 13 / 14', width: 390, svh: 664, shown: 664, hidden: 750 },
  { name: 'iPhone 15 Pro Max', width: 430, svh: 739, shown: 739, hidden: 832 },
  { name: 'Android 412x915 in Chrome', width: 412, svh: 803, shown: 803, hidden: 859 },
]

for (const p of SHORT_PHONES) {
  test(`${p.name}: posters with the toolbar shown and hidden`, () => {
    // the toolbar changes innerHeight, never the small viewport: both states give the same input
    for (const state of ['shown', 'hidden']) {
      assert.ok(p[state] >= p.svh)
      assert.equal(canPinAt({ width: p.width, height: p.svh }), false, state)
    }
    // the old rule read innerHeight and flipped with the toolbar
    assert.notEqual(p.shown >= MIN_H_PHONE, p.hidden >= MIN_H_PHONE)
  })
}

for (const p of TALL_PHONES) {
  test(`${p.name}: pinned with the toolbar shown and hidden`, () => {
    for (const state of ['shown', 'hidden']) assert.equal(canPinAt({ width: p.width, height: p.svh }), true, state)
  })
}

test('a real change of size is still followed', () => {
  // upright to sideways: a phone's landscape is too short for the film
  assert.equal(canPinAt({ width: 390, height: 664 }), true)
  assert.equal(canPinAt({ width: 844, height: 340 }), false)
  // a tablet turned, a desktop window made shorter
  assert.equal(canPinAt({ width: 820, height: 1106 }), true)
  assert.equal(canPinAt({ width: 1180, height: 750 }), true)
  assert.equal(canPinAt({ width: 1280, height: MIN_H - 1 }), false)
  assert.equal(canPinAt({ width: 1280, height: MIN_H }), true)
  // the phone threshold applies below 700px wide
  assert.equal(canPinAt({ width: 699, height: 600 }), false)
  assert.equal(canPinAt({ width: 700, height: 600 }), true)
  assert.equal(canPinAt({ width: 375, height: MIN_H_PHONE }), true)
})

test('reduced motion and the poster switch leave the posters standing', () => {
  assert.equal(canPinAt({ width: 1440, height: 900, reduced: true }), false)
  assert.equal(canPinAt({ width: 1440, height: 900, poster: true }), false)
})

test('sceneAt: each scene has the stage at its own hold', () => {
  for (const k of ORDER) assert.equal(sceneAt(HOLD[k]), k, k)
  assert.equal(sceneAt(0), 'hero')
  assert.equal(sceneAt(FLOOD.coast[0] + 13), 'hero')
  assert.equal(sceneAt(FLOOD.coast[0] + 14), 'coast')
})
