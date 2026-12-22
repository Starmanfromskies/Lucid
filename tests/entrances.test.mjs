import test from 'node:test'
import assert from 'node:assert/strict'
import { claimCallClip, claimServerEntrance, entersRoom, leaveRoom } from '../src/entrances.ts'

test('an entrance announced by the server and sent through the call plays once', () => {
  assert.equal(claimServerEntrance('1', 'horn', 0), true)
  assert.equal(claimCallClip('1', 'horn', true, 300), false)
  assert.equal(claimCallClip('2', 'horn', true, 1000), true)
  assert.equal(claimServerEntrance('2', 'horn', 1200), false)
  // Clients before 1.0.47 send the clip without marking it as an entrance.
  assert.equal(claimServerEntrance('3', 'horn', 2000), true)
  assert.equal(claimCallClip('3', 'horn', false, 2300), false)
})

test('soundboard clips pressed quickly all stay audible', () => {
  assert.equal(claimServerEntrance('4', 'horn', 0), true)
  assert.equal(claimCallClip('4', 'horn', true, 100), false)
  for (const at of [200, 400, 600]) assert.equal(claimCallClip('4', 'horn', false, at), true)
  assert.equal(claimCallClip('4', 'drum', false, 700), true)
  // A clip is not an entrance, so the announcement that follows still plays.
  assert.equal(claimCallClip('5', 'horn', false, 0), true)
  assert.equal(claimServerEntrance('5', 'horn', 500), true)
})

test('a reconnect to the same room does not repeat the own entrance', () => {
  assert.equal(entersRoom('channel-11', 0), true)
  leaveRoom('channel-11', 1000)
  assert.equal(entersRoom('channel-11', 4000), false)
  assert.equal(entersRoom('channel-12', 4000), true)
  assert.equal(entersRoom('channel-11', 21000), true)
})
