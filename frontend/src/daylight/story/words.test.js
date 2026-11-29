// node --test src/daylight/story/words.test.js   (owner: STORY). The comment tree after a delete.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commentTree, threadIds } from './words.js'

// Kate's comment (1) has Tom's reply (2), which has James's reply (3); Ruth (4) and Joe (5) stand alone.
const flat = [
  { id: 1, parent_id: null },
  { id: 2, parent_id: 1 },
  { id: 3, parent_id: 2 },
  { id: 4, parent_id: null },
  { id: 5, parent_id: null },
]

test('threadIds: a comment and every reply under it, at any depth', () => {
  assert.deepEqual([...threadIds(flat, 1)].sort(), [1, 2, 3])
  assert.deepEqual([...threadIds(flat, 2)].sort(), [2, 3])
  assert.deepEqual([...threadIds(flat, 4)], [4])
})

test('threadIds: replies listed before their parent are still found', () => {
  const shuffled = [flat[2], flat[1], flat[0], flat[3]]
  assert.deepEqual([...threadIds(shuffled, 1)].sort(), [1, 2, 3])
})

test('deleting a comment with replies leaves only the other comments, all top level', () => {
  const gone = threadIds(flat, 1)
  const left = flat.filter((c) => !gone.has(c.id))
  assert.equal(left.length, 2)
  assert.deepEqual(commentTree(left).map((c) => c.id), [4, 5])
})

test('commentTree: a reply whose parent is gone is not promoted to the top', () => {
  const left = flat.filter((c) => c.id !== 1) // only the one id removed, as before the fix
  const tree = commentTree(left)
  assert.deepEqual(tree.map((c) => c.id), [4, 5])
})

test('commentTree: replies nest under their parents in the API order', () => {
  const tree = commentTree(flat)
  assert.deepEqual(tree.map((c) => c.id), [1, 4, 5])
  assert.equal(tree[0].replies[0].id, 2)
  assert.equal(tree[0].replies[0].replies[0].id, 3)
})
