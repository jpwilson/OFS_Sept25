// node --test src/daylight/map/route.test.js   (owner: MAP). Routes and fits across the 180 degree meridian.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bboxOf, lngRange, unwrapLng } from '../lib/geo.js'
import { legLine, unwrapJourney } from './route.js'

const SFO = { id: 's1', lat: 37.62, lng: -122.38 }
const TOKYO = { id: 's2', lat: 35.55, lng: 139.78 }
const NADI = { id: 'f1', lat: -17.76, lng: 177.44 }
const TAVEUNI = { id: 'f2', lat: -16.84, lng: -179.88 }
const SUVA = { id: 'f3', lat: -18.14, lng: 178.44 }

const journeyOf = (stops, photos = {}) => ({
  stops,
  legs: stops.slice(1).map((b, i) => ({ id: `leg-${i + 1}`, from: stops[i].id, to: b.id, seq: i + 1, dayIndex: 0, arc: false })),
  days: [{ index: 0, stopIds: stops.map((s) => s.id) }],
  photos,
})
const biggestStep = (line) => Math.max(...line.slice(1).map((p, i) => Math.abs(p[0] - line[i][0])))

test('unwrapLng and lngRange', () => {
  assert.equal(unwrapLng(-179.88, 177.44), 180.12)
  assert.equal(unwrapLng(139.78, -122.38), 139.78 - 360)
  assert.equal(unwrapLng(10, 0), 10)
  // Auckland and Tonga: one short run across 180, not the 350 degrees between them
  assert.deepEqual(lngRange([174.76, -175.2]), [174.76, -175.2 + 360])
  // a group on one side keeps plain bounds
  assert.deepEqual(lngRange([-122.33, -118.24, -122.68]), [-122.68, -118.24])
  // spread round the world: the widest gap (the Pacific) is left out
  assert.deepEqual(lngRange([139.78, 0, -74]), [-74, 139.78])
  assert.equal(lngRange([]), null)
})

test('a great-circle leg from San Francisco to Tokyo goes west over the Pacific', () => {
  const j = journeyOf([SFO, TOKYO])
  j.legs[0].arc = true
  const line = legLine(j, j.legs[0])
  assert.ok(biggestStep(line) < 10, `a step of ${biggestStep(line)} degrees`)
  assert.equal(line[0][0], SFO.lng)
  assert.ok(Math.abs(line.at(-1)[0] - (TOKYO.lng - 360)) < 1e-9)
  // over the North Pacific, never Eurasia: every point is between the two, west of San Francisco
  assert.ok(line.every(([lng]) => lng <= SFO.lng + 1e-9 && lng >= TOKYO.lng - 360 - 1e-9))
})

test('a short Fiji hop stays short', () => {
  const j = journeyOf([NADI, TAVEUNI])
  const line = legLine(j, j.legs[0])
  assert.ok(biggestStep(line) < 1, `a step of ${biggestStep(line)} degrees`)
  assert.ok(line.every(([lng]) => lng > 177 && lng < 181))
})

test('unwrapJourney: the stops, the fits and the extent go the short way', () => {
  const j = journeyOf([NADI, TAVEUNI, SUVA], { p1: { lat: -16.8, lng: -179.9, stopId: 'f2' }, p2: { lat: -17.7, lng: 177.4, stopId: 'f1' } })
  const u = unwrapJourney(j)
  assert.deepEqual(u.stops.map((s) => s.lng), [177.44, 180.12, 178.44])
  const [w, , e] = bboxOf(u.stops)
  assert.ok(e - w < 3, `the stops span ${e - w} degrees`)
  const [bw, , be] = u.bbox
  assert.ok(be - bw < 3 && bw <= 177.4 && be >= 180.1)
  // every leg of the unwrapped journey is a short line
  for (const leg of u.legs) assert.ok(biggestStep(legLine(u, leg)) < 1)
  // the original is not changed
  assert.equal(j.stops[1].lng, -179.88)
})

test('unwrapJourney leaves a journey that does not cross 180 alone', () => {
  const j = journeyOf([{ id: 'a', lat: 43.66, lng: -110.67 }, { id: 'b', lat: 43.75, lng: -110.62 }])
  assert.equal(unwrapJourney(j), j)
})

test('bboxOf still drops points that are not places', () => {
  assert.deepEqual(bboxOf([{ lat: 10, lng: 20 }, { lat: 0, lng: 0 }, { lat: 95, lng: 1 }, null]), [20, 10, 20, 10])
  assert.deepEqual(bboxOf([{ lat: -16.84, lng: 180.12 }, { lat: -17.76, lng: 177.44 }]), [177.44, -17.76, 180.12, -16.84])
})
