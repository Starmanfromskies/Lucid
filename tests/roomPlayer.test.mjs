import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bestOffset,
  changed,
  clockSample,
  clockText,
  correction,
  follow,
  positionAt,
  roomKey,
  songName,
} from '../src/roomPlayer.ts'

test('the fastest clock answer wins', () => {
  assert.equal(bestOffset([]), undefined)
  // The core is 5000 ahead. The slow answer spent most of its time on one leg.
  assert.equal(bestOffset([clockSample(0, 5900, 1000), clockSample(2000, 7020, 2040)]), 5000)
})

test('positions follow the core clock and stand still while paused', () => {
  assert.equal(positionAt({ startedAt: 1000, position: 0 }, 4500), 3500)
  assert.equal(positionAt({ startedAt: null, position: 777 }, 4500), 777)
  assert.equal(positionAt({ startedAt: 5000, position: 0 }, 4500), -500)
})

test('small gaps close quietly and large ones jump', () => {
  assert.deepEqual(correction(1000, 1020), { seek: false, rate: 1 })
  assert.deepEqual(correction(1000, 3000), { seek: true, rate: 1 })
  assert.equal(correction(1000, 1500).rate, 1.03)
  assert.ok(correction(1000, 1060).rate > 1.005)
  assert.equal(correction(1500, 1000).rate, 0.97)
  // Simulated: a player that starts 850 ms late arrives without a jump.
  let [actual, wanted] = [0, 850]
  for (let s = 0; s < 60; s++) {
    const { seek, rate } = correction(actual, wanted)
    assert.equal(seek, false)
    actual += 1000 * rate
    wanted += 1000
  }
  assert.ok(Math.abs(actual - wanted) < 45)
})

const track = { id: 'a', title: 'A', duration: 200000 }
const base = {
  room: { track, startedAt: 100000, position: 0 },
  own: { track, playing: true, position: 40000, at: 5000000 },
  now: 140000,
  localNow: 5000000,
  applied: 'a playing',
  appliedAt: 4980000,
}
test('a follower plays, pauses and catches up with the leader', () => {
  assert.equal(follow(base), null)
  assert.equal(follow({ ...base, applied: '' }), 'play')
  assert.equal(follow({ ...base, room: { ...base.room, startedAt: null } }), 'pause')
  assert.equal(follow({ ...base, own: { ...base.own, position: 30000 } }), 'seek')
  // The end of the song: wait for the next one.
  assert.equal(follow({ ...base, applied: '', now: 299500 }), null)
  assert.equal(roomKey(base.room), 'a playing')
})

test('a follower who takes over their own Spotify is left alone', () => {
  const other = { id: 'b', title: 'B' }
  assert.equal(follow({ ...base, own: { ...base.own, track: other } }), 'leave')
  assert.equal(follow({ ...base, own: { ...base.own, playing: false } }), 'leave')
  // Not right after a command, because Spotify still reports the old song.
  assert.equal(follow({ ...base, own: { ...base.own, track: other }, appliedAt: 4995000 }), null)
  // The same song under the ID of another country.
  assert.equal(follow({ ...base, own: { ...base.own, track: { id: 'c', title: 'A' } } }), null)
})

test('the leader announces only real changes', () => {
  const now = { id: 'a', playing: true, startedAt: 1000 }
  assert.ok(changed(undefined, now))
  assert.ok(!changed(now, { ...now, startedAt: 2200 }))
  assert.ok(changed(now, { ...now, startedAt: 9000 }))
  assert.ok(changed(now, { ...now, playing: false }))
  assert.ok(!changed({ ...now, playing: false }, { ...now, playing: false, startedAt: 9000 }))
  assert.ok(changed(now, { ...now, id: 'b' }))
})

test('song names and times', () => {
  assert.deepEqual(songName('03 - Ebi - Shab Zade.mp3'), { artist: 'Ebi', title: 'Shab Zade' })
  assert.deepEqual(songName('داریوش - یاور همیشه مومن.m4a'), { artist: 'داریوش', title: 'یاور همیشه مومن' })
  assert.deepEqual(songName('my_song.flac'), { artist: '', title: 'my song' })
  assert.equal(songName('99 Problems.mp3').title, '99 Problems')
  assert.equal(songName('07 Intro.mp3').title, 'Intro')
  assert.equal(songName('12. Outro.mp3').title, 'Outro')
  assert.equal(clockText(65000), '1:05')
  assert.equal(clockText(3605000), '1:00:05')
  assert.equal(clockText(-5), '0:00')
})
