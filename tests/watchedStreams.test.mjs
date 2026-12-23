import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forgetWatchedStreams, rememberWatchedStreams, restoreWatchedStreams } from '../src/watchedStreams.ts'

test('watched streams are restored only for the same call within the memory window', () => {
  forgetWatchedStreams()
  rememberWatchedStreams('a|General', ['7', '9'], 1000)
  assert.deepEqual(restoreWatchedStreams('a|General', 2000), ['7', '9'])
  assert.deepEqual(restoreWatchedStreams('a|Other', 2000), [])
  assert.deepEqual(restoreWatchedStreams('a|General', 1000 + 16 * 60 * 1000), [])
  rememberWatchedStreams('a|General', [], 3000)
  assert.deepEqual(restoreWatchedStreams('a|General', 3000), [])
  rememberWatchedStreams('a|General', ['7'], 4000)
  forgetWatchedStreams()
  assert.deepEqual(restoreWatchedStreams('a|General', 4000), [])
})
