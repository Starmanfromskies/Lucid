import test from 'node:test'
import assert from 'node:assert/strict'
import { TrackSource } from 'livekit-server-sdk'
import { callGuard, exceeds, grantFor, tokenFits, tokenSources } from './callGuard.mts'
import { resolveFeatures } from './features.mjs'

const features = (states = {}) => resolveFeatures(undefined, states)
const { MICROPHONE, CAMERA, SCREEN_SHARE, SCREEN_SHARE_AUDIO } = TrackSource
const screen = (width, height, mbps = 4) => ({
  sid: 'TR_screen',
  type: 1,
  source: SCREEN_SHARE,
  muted: false,
  width,
  height,
  layers: [{ bitrate: mbps * 1e6 }],
})

test('locks decide the sources and limits. Without locks nothing is limited', () => {
  const open = grantFor(features())
  assert.deepEqual(open, {
    sources: [MICROPHONE, CAMERA, SCREEN_SHARE, SCREEN_SHARE_AUDIO],
    height: 0,
    mbps: 0,
  })
  assert.deepEqual(tokenSources(open), {})
  assert.equal(tokenFits({ roomJoin: true }, open), true)

  const muted = grantFor(features({ 'stream.screenShare': 'locked' }))
  assert.deepEqual(muted.sources, [MICROPHONE, CAMERA])
  assert.deepEqual(tokenSources(muted), { canPublishSources: [MICROPHONE, CAMERA] })
  // Tokens carry names. One without a list, or with more sources, is from before the lock.
  assert.equal(tokenFits({ canPublishSources: ['microphone', 'camera'] }, muted), true)
  assert.equal(tokenFits({ canPublishSources: ['microphone'] }, muted), true)
  assert.equal(tokenFits({ canPublishSources: ['microphone', 'screen_share'] }, muted), false)
  assert.equal(tokenFits({ canPublishSources: ['anything'] }, muted), false)
  assert.equal(tokenFits({}, muted), false)

  assert.equal(grantFor(features({ 'stream.uhd4k': 'locked' })).height, 1440)
  assert.equal(grantFor(features({ 'stream.uhd4k': 'locked', 'stream.qhd1440': 'hidden' })).height, 1080)
  assert.equal(
    grantFor(features({ 'stream.uhd4k': 'locked', 'stream.qhd1440': 'locked', 'stream.hd1080': 'disabled' }))
      .height,
    720,
  )
  assert.equal(grantFor(features({ 'stream.highBitrate': 'locked' })).mbps, 8)
})

test('a limit allows its own preset on every screen shape and refuses the next one', () => {
  const limit = (height, mbps = 0) => ({ sources: [], height, mbps })
  for (const [height, inside, outside] of [
    [720, [1280, 720], [1920, 1080]],
    [1080, [1920, 1200], [2560, 1440]],
    [1080, [1080, 1920], [1440, 2560]],
    [1440, [3440, 1440], [3840, 2160]],
  ]) {
    assert.equal(exceeds(screen(...inside), limit(height)), false, height + ' allows ' + inside)
    assert.equal(exceeds(screen(...outside), limit(height)), true, height + ' refuses ' + outside)
  }
  assert.equal(exceeds(screen(3840, 2160, 64), limit(0)), false)
  assert.equal(exceeds(screen(1920, 1080, 8), limit(0, 8)), false)
  assert.equal(exceeds(screen(1920, 1080, 12), limit(0, 8)), true)
  assert.equal(exceeds({ ...screen(3840, 2160), muted: true }, limit(720)), false)
  assert.equal(exceeds({ ...screen(3840, 2160), type: 0 }, limit(720)), false)
})

test('a second layer or a second codec does not hide the size of a screen share', () => {
  const limit = { sources: [], height: 720, mbps: 0 }
  const layer = (width, height, ssrc = 0) => ({ width, height, ssrc, bitrate: 1e6 })
  const share = (layers, ...codecs) => ({
    ...screen(1280, 720),
    layers,
    codecs: [{ layers }, ...codecs.map((c) => ({ layers: c }))],
  })
  assert.equal(exceeds(share([layer(1280, 720, 5)]), limit), false)
  // The small layer never arrives, so LiveKit keeps the announced size of the other one.
  assert.equal(exceeds(share([layer(640, 360), layer(1280, 720, 5)]), limit), true)
  assert.equal(exceeds(share([layer(640, 360, 4), layer(1280, 720, 5)]), { ...limit, height: 0 }), false)
  assert.equal(exceeds(share([layer(960, 540, 5)], [layer(1920, 1080, 6)]), limit), true)
  // A spare codec that nobody receives is only announced.
  assert.equal(exceeds(share([layer(1280, 720, 5)], [layer(2560, 1440)]), limit), false)
  // A camera has several layers.
  const camera = { ...share([layer(320, 180, 4), layer(1280, 720, 5)]), source: CAMERA }
  assert.equal(exceeds(camera, limit), false)
})

// Like LiveKit 1.14, the list keeps the announced size and only an update answers with the real one.
function room() {
  const state = { tracks: [], announced: null, updates: [], missing: false }
  const rooms = {
    async listParticipants(name) {
      assert.equal(name, 'channel-9')
      return [{ identity: '7', tracks: state.announced ?? state.tracks }]
    },
    async updateParticipant(name, identity, { permission, ...rest }) {
      assert.deepEqual(rest, {})
      if (state.missing) throw Object.assign(Error('gone'), { code: 'not_found' })
      if (permission) state.updates.push({ name, identity, ...permission })
      return { identity, tracks: state.tracks }
    },
  }
  return { state, rooms }
}

test('a stream above the limit stops at the second reading, stays paused and returns', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const { state, rooms } = room()
  const grant = grantFor(features({ 'stream.uhd4k': 'locked' }))
  const stopped = []
  const guard = callGuard({
    rooms,
    access: () => ({ grant }),
    onStopped: (...args) => stopped.push(args),
    pauseMs: 60000,
  })
  t.after(guard.stop)
  const leave = guard.enter(7, 9, grant, {})
  state.tracks = [screen(3840, 2160)]
  await guard.refresh()
  assert.equal(stopped.length, 0)
  // Shrinking in time clears the first reading.
  state.tracks = [screen(2560, 1440)]
  await guard.refresh()
  state.tracks = [screen(3840, 2160)]
  await guard.refresh()
  assert.equal(stopped.length, 0)
  await guard.refresh()
  assert.deepEqual(stopped, [[7, 9, grant]])
  assert.deepEqual(state.updates.at(-1), {
    name: 'channel-9',
    identity: '7',
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canPublishSources: [MICROPHONE, CAMERA],
  })
  // Joining again during the pause does not lift it.
  state.tracks = []
  leave()
  guard.enter(7, 9, grant, {})
  await guard.refresh()
  assert.equal(state.updates.length, 2)
  assert.deepEqual(state.updates.at(-1).canPublishSources, [MICROPHONE, CAMERA])
  t.mock.timers.tick(60001)
  await guard.refresh()
  assert.deepEqual(state.updates.at(-1).canPublishSources, [])
})

test('the size in the video counts and not the announced one', async (t) => {
  const { state, rooms } = room()
  const grant = grantFor(
    features({ 'stream.uhd4k': 'locked', 'stream.qhd1440': 'locked', 'stream.hd1080': 'locked' }),
  )
  const stopped = []
  const guard = callGuard({ rooms, access: () => ({ grant }), onStopped: (uid) => stopped.push(uid) })
  t.after(guard.stop)
  guard.enter(7, 9, grant, {})
  // A large monitor that is sent as 720p is within the limit.
  state.announced = [screen(2560, 1440)]
  state.tracks = [screen(1280, 720)]
  for (let i = 0; i < 3; i++) await guard.refresh()
  assert.deepEqual(stopped, [])
  assert.equal(state.updates.length, 0)
  // Someone who leaves between the two questions is not stopped either.
  state.tracks = [screen(1920, 1080)]
  state.missing = true
  for (let i = 0; i < 3; i++) await guard.refresh()
  assert.deepEqual(stopped, [])
  state.missing = false
  state.announced = [screen(1280, 720)]
  for (let i = 0; i < 2; i++) await guard.refresh()
  assert.deepEqual(stopped, [7])
})

test('a changed lock reaches a call in progress and an unknown answer changes nothing', async (t) => {
  const { state, rooms } = room()
  let answer = { grant: grantFor(features()) }
  const denied = []
  const guard = callGuard({ rooms, access: async () => answer, onDenied: (...who) => denied.push(who) })
  t.after(guard.stop)
  guard.enter(7, 9, answer.grant, {})
  await guard.refresh()
  assert.equal(state.updates.length, 0)

  answer = { grant: grantFor(features({ 'stream.screenShare': 'locked' })) }
  state.missing = true
  await guard.refresh()
  state.missing = false
  await guard.refresh()
  assert.deepEqual(state.updates.at(-1).canPublishSources, [MICROPHONE, CAMERA])
  await guard.refresh()
  assert.equal(state.updates.length, 1)

  // A gateway without a link to the core gets false. The last known permissions stay.
  answer = false
  await guard.refresh()
  assert.equal(state.updates.length, 1)
  answer = { grant: grantFor(features()) }
  await guard.refresh()
  assert.deepEqual(state.updates.at(-1).canPublishSources, [])
  assert.deepEqual(denied, [])

  // A clear no of the core ends the call.
  answer = null
  await guard.refresh()
  assert.deepEqual(denied, [[7, 9]])
})

test('a member of an older core without grants is never touched', async (t) => {
  const { state, rooms } = room()
  const guard = callGuard({ rooms, access: () => assert.fail('No reason to ask.') })
  t.after(guard.stop)
  guard.enter(7, 9, undefined, {})()
  await guard.refresh()
  assert.equal(state.updates.length, 0)
})
