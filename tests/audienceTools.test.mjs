import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ANIMATED_TEXTURES,
  AUDIENCE_MAX_AUTHOR_LENGTH,
  AUDIENCE_MAX_ITEMS,
  AUDIENCE_MAX_POINTS,
  AUDIENCE_STALE_MS,
  AUDIENCE_TOPIC,
  AudienceStore,
  AUDIENCE_MAX_OPEN_ITEMS,
  AUDIENCE_MAX_STREAM_POINTS,
  AUDIENCE_MAX_STROKE_LENGTH,
  AUDIENCE_MAX_VIEWER_ITEMS,
  AUDIENCE_MAX_VIEWER_POINTS,
  createRate,
  BRUSH_TOOLS,
  DEFAULT_AUDIENCE_PERMISSIONS,
  SHAPE_TOOLS,
  audienceWidthToSlider,
  computeItemAlpha,
  computeVideoRect,
  decodeAudiencePacket,
  encodeAudiencePacket,
  publishAudiencePacket,
  renderAudienceFrame,
  sliderToAudienceWidth,
} from '../src/audienceTools.ts'

test('packet encode/decode roundtrips all packet types and rejects malformed payloads', () => {
  assert.equal(AUDIENCE_TOPIC, 'lucid.audience.v1')
  assert.equal(DEFAULT_AUDIENCE_PERMISSIONS.fadeSeconds, 3)

  const packets = [
    {
      t: 's',
      h: 'host-1',
      id: 'stroke-1',
      n: 'Aria',
      c: '#b5f369',
      tool: 'neon',
      w: 2.5,
      p: [0.123456, 0.987654],
      ttl: 3000,
      seed: 4242,
    },
    { t: 'p', h: 'host-1', id: 'stroke-1', pts: [0.2, 0.3, 0.45678, 0.56789] },
    { t: 'u', h: 'host-1', id: 'shape-1', x2: 0.81234, y2: 0.71234 },
    { t: 'e', h: 'host-1', id: 'stroke-1', pts: [0.6, 0.7] },
    { t: 'e', h: 'host-1', id: 'shape-1', x2: 0.9, y2: 0.8 },
    {
      t: 'x',
      h: 'host-1',
      id: 'txt-1',
      n: 'Soheil',
      c: '#ff4d6d',
      x: 0.33,
      y: 0.44,
      text: 'Watch top right!',
      sz: 'lg',
      st: 'neon',
      ttl: 3000,
      done: true,
    },
    { t: 'd', h: 'host-1', id: 'stroke-1' },
    { t: 'c', h: 'host-1' },
    { t: 'c', h: 'host-1', own: true },
    {
      t: 'm',
      h: 'host-1',
      perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, allowTextures: false, fadeSeconds: 6 },
    },
    { t: 'q', h: 'host-1' },
  ]

  for (const pkt of packets) {
    const bytes = encodeAudiencePacket(pkt)
    assert.ok(bytes instanceof Uint8Array)
    const decoded = decodeAudiencePacket(bytes)
    assert.ok(decoded, `expected packet ${pkt.t} to decode`)
    assert.equal(decoded.t, pkt.t)
    assert.equal(decoded.h, pkt.h)
  }

  // Verify 4-decimal rounding & coordinate clamping
  const startDecoded = decodeAudiencePacket(encodeAudiencePacket(packets[0]))
  assert.deepEqual(startDecoded.p, [0.1235, 0.9877])

  // Malformed payloads must return null safely without throwing
  const badPayloads = [
    '',
    'not-json',
    '[]',
    '{}',
    JSON.stringify({ t: 'unknown', h: 'host-1' }),
    JSON.stringify({
      t: 's',
      h: '',
      id: 'a',
      n: 'x',
      c: '#fff',
      tool: 'pen',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 1,
    }),
    JSON.stringify({
      t: 's',
      h: 'host-1',
      id: 'a',
      n: 'x',
      c: 'javascript:alert(1)',
      tool: 'pen',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 1,
    }),
    JSON.stringify({
      t: 's',
      h: 'host-1',
      id: 'a',
      n: 'x',
      c: '#fff',
      tool: 'invalidTool',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 1,
    }),
    JSON.stringify({ t: 'p', h: 'host-1', id: 'a', pts: [0.1, 0.2, 0.3] }), // odd length
    JSON.stringify({ t: 'p', h: 'host-1', id: 'a', pts: [] }),
    JSON.stringify({ t: 'u', h: 'host-1', id: 'a', x2: 'bad', y2: 0.5 }),
    JSON.stringify({
      t: 'x',
      h: 'host-1',
      id: 'a',
      n: 'u',
      c: '#fff',
      x: 0.1,
      y: 0.1,
      text: 'hi',
      sz: 'huge',
      st: 'pill',
      ttl: 3000,
      done: true,
    }),
    JSON.stringify({ t: 'm', h: 'host-1', perms: 'nope' }),
    new Uint8Array(0),
    new Uint8Array(40_000), // oversized
  ]
  for (const bad of badPayloads) {
    assert.equal(decodeAudiencePacket(bad), null)
  }
})

test('live point-by-point stroke assembly, caps, fade-out alpha, and 3-second default expiry', () => {
  const store = new AudienceStore()
  const t0 = 10_000

  // 1. Start stroke -> immediately visible live BEFORE pointer-up!
  const startRes = store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 's1',
      n: 'Alex',
      c: '#b5f369',
      tool: 'sparkle',
      w: 3,
      p: [0.1, 0.2],
      ttl: 3000,
      seed: 123,
    },
    'viewer-a',
    t0,
  )
  assert.equal(startRes.applied, true)
  let items = store.getActiveItems('host', t0 + 10)
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, 'stroke')
  assert.equal(items[0].finishedAt, null)
  assert.deepEqual(items[0].points, [[0.1, 0.2]])

  // 2. Stream live point chunks every ~28ms
  store.applyPacket({ t: 'p', h: 'host', id: 's1', pts: [0.15, 0.25, 0.2, 0.3] }, 'viewer-a', t0 + 28)
  store.applyPacket({ t: 'p', h: 'host', id: 's1', pts: [0.25, 0.35, 0.3, 0.4] }, 'viewer-a', t0 + 56)

  items = store.getActiveItems('host', t0 + 60)
  assert.equal(items[0].points.length, 5)
  assert.equal(computeItemAlpha(items[0], t0 + 60), 1)

  // Another user cannot inject points into viewer-a's stroke
  const spoof = store.applyPacket({ t: 'p', h: 'host', id: 's1', pts: [0.9, 0.9] }, 'viewer-b', t0 + 70)
  assert.equal(spoof.applied, false)

  // 3. Finish stroke -> starts 3000ms countdown
  const tEnd = t0 + 100
  store.applyPacket({ t: 'e', h: 'host', id: 's1', pts: [0.35, 0.45] }, 'viewer-a', tEnd)
  items = store.getActiveItems('host', tEnd + 1000)
  assert.equal(items.length, 1)
  assert.equal(items[0].points.length, 6)
  assert.equal(items[0].finishedAt, tEnd)
  assert.equal(computeItemAlpha(items[0], tEnd + 2000), 1)

  // During final 650ms fade window, alpha smoothly drops between 0 and 1
  const midFade = computeItemAlpha(items[0], tEnd + 2700)
  assert.ok(midFade > 0.05 && midFade < 0.95, `expected smooth fade alpha, got ${midFade}`)

  // Exactly at 3000ms after finish, item expires and auto-prunes
  assert.equal(computeItemAlpha(items[0], tEnd + 3000), 0)
  assert.equal(store.getActiveItems('host', tEnd + 3000).length, 0)

  // Safety stale timeout: if an end packet is lost, item cleans up after 30s of inactivity
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'lost-end',
      n: 'Ghost',
      c: '#38d9ff',
      tool: 'pen',
      w: 2,
      p: [0.4, 0.4],
      ttl: 3000,
      seed: 7,
    },
    'viewer-a',
    t0,
  )
  assert.equal(store.getActiveItems('host', t0 + AUDIENCE_STALE_MS - 1).length, 1)
  assert.equal(store.getActiveItems('host', t0 + AUDIENCE_STALE_MS).length, 0)

  // Max points per stroke cap (600)
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'big',
      n: 'Alex',
      c: '#ffffff',
      tool: 'pen',
      w: 2,
      p: [0.1, 0.1],
      ttl: 3000,
      seed: 9,
    },
    'viewer-a',
    t0,
  )
  const chunk = Array.from({ length: 400 }, (_, i) => (i % 100) / 100)
  for (let c = 0; c < 5; c++) {
    store.applyPacket({ t: 'p', h: 'host', id: 'big', pts: chunk }, 'viewer-a', t0 + 10 + c)
  }
  const bigItem = store.getActiveItems('host', t0 + 20).find((i) => i.id === 'big')
  assert.equal(bigItem.points.length, AUDIENCE_MAX_POINTS)

  // Max active items cap (160)
  const capStore = new AudienceStore()
  for (let i = 0; i < AUDIENCE_MAX_ITEMS + 25; i++) {
    capStore.applyPacket(
      {
        t: 's',
        h: 'host',
        id: `item-${i}`,
        n: 'Host',
        c: '#b5f369',
        tool: 'pen',
        w: 2,
        p: [0.2, 0.2],
        ttl: 0,
        seed: i + 1,
      },
      'host',
      t0 + i,
    )
    capStore.applyPacket({ t: 'e', h: 'host', id: `item-${i}` }, 'host', t0 + i)
  }
  assert.equal(capStore.getActiveItems('host', t0 + 1000).length, AUDIENCE_MAX_ITEMS)
})

test('author name preservation, sanitization, and clamping', () => {
  const store = new AudienceStore()
  const longName = '   SuperLongDisplayNameWith\u0007ControlChars_1234567890   '
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'n1',
      n: longName,
      c: '#b5f369',
      tool: 'pen',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 1,
    },
    'v1',
    1000,
  )
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'n2',
      n: '   ',
      c: '#b5f369',
      tool: 'pen',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 2,
    },
    'v2',
    1000,
  )
  store.applyPacket(
    {
      t: 'x',
      h: 'host',
      id: 'n3',
      n: 'سُهیل',
      c: '#38d9ff',
      x: 0.3,
      y: 0.3,
      text: 'عالی!',
      sz: 'md',
      st: 'pill',
      ttl: 3000,
      done: true,
    },
    'v3',
    1000,
  )

  const items = store.getActiveItems('host', 1000)
  const i1 = items.find((i) => i.id === 'n1')
  const i2 = items.find((i) => i.id === 'n2')
  const i3 = items.find((i) => i.id === 'n3')
  assert.ok(i1.authorName.length <= AUDIENCE_MAX_AUTHOR_LENGTH)
  assert.ok(!i1.authorName.includes('\u0007'))
  assert.equal(i2.authorName, 'Viewer')
  assert.equal(i3.authorName, 'سُهیل')
  assert.equal(i3.text, 'عالی!')
})

test('host permission enforcement mid-stream restricts viewers while still allowing host', () => {
  const store = new AudienceStore()
  const now = 50_000

  // Viewer cannot spoof host permissions packet
  const spoofPerms = store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, enabled: false } },
    'viewer',
    now,
  )
  assert.equal(spoofPerms.applied, false)
  assert.equal(store.getPermissions('host').enabled, true)

  // Query packet asks host to rebroadcast permissions
  const queryRes = store.applyPacket({ t: 'q', h: 'host' }, 'viewer', now)
  assert.equal(queryRes.applied, true)
  assert.equal(queryRes.rebroadcastPerms, true)

  // 1. Host disables allowTextures -> viewer neon/sparkle/plasma/rainbow downgrade to 'pen', host keeps 'neon'
  store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, allowTextures: false } },
    'host',
    now,
  )
  for (const tex of ANIMATED_TEXTURES) {
    const r = store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: `v-${tex}`,
        n: 'V',
        c: '#b5f369',
        tool: tex,
        w: 2,
        p: [0.2, 0.2],
        ttl: 3000,
        seed: 5,
      },
      'viewer',
      now,
    )
    assert.equal(r.applied, true)
    const item = store.getActiveItems('host', now).find((x) => x.id === `v-${tex}`)
    assert.equal(item.tool, 'pen', `expected viewer ${tex} to downgrade to pen`)
  }
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'h-neon',
      n: 'Host',
      c: '#ff4d6d',
      tool: 'neon',
      w: 2,
      p: [0.2, 0.2],
      ttl: 3000,
      seed: 5,
    },
    'host',
    now,
  )
  assert.equal(store.getActiveItems('host', now).find((x) => x.id === 'h-neon').tool, 'neon')

  // Viewer cannot spoof ttl=0 (infinite) when host has 3s auto-fade
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'v-spoof-ttl',
      n: 'V',
      c: '#b5f369',
      tool: 'pen',
      w: 2,
      p: [0.1, 0.1],
      ttl: 0,
      seed: 1,
    },
    'viewer',
    now,
  )
  assert.equal(store.getActiveItems('host', now).find((x) => x.id === 'v-spoof-ttl').ttlMs, 3000)

  // 2. Host disables allowDraw -> rejects viewer stroke, still allows viewer shape & host stroke
  store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, allowDraw: false } },
    'host',
    now,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'v-draw-no',
        n: 'V',
        c: '#fff',
        tool: 'pen',
        w: 2,
        p: [0.3, 0.3],
        ttl: 3000,
        seed: 1,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'v-shape-ok',
        n: 'V',
        c: '#fff',
        tool: 'arrow',
        w: 2,
        p: [0.3, 0.3],
        ttl: 3000,
        seed: 1,
      },
      'viewer',
      now,
    ).applied,
    true,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'h-draw-ok',
        n: 'Host',
        c: '#fff',
        tool: 'pen',
        w: 2,
        p: [0.3, 0.3],
        ttl: 3000,
        seed: 1,
      },
      'host',
      now,
    ).applied,
    true,
  )

  // 3. Host disables allowShapes -> rejects viewer shapes, allows host shapes
  store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, allowShapes: false } },
    'host',
    now,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'v-rect-no',
        n: 'V',
        c: '#fff',
        tool: 'rect',
        w: 2,
        p: [0.3, 0.3],
        ttl: 3000,
        seed: 1,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'h-rect-ok',
        n: 'Host',
        c: '#fff',
        tool: 'rect',
        w: 2,
        p: [0.3, 0.3],
        ttl: 3000,
        seed: 1,
      },
      'host',
      now,
    ).applied,
    true,
  )

  // 4. Host disables allowText -> rejects viewer text, allows host text
  store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, allowText: false } },
    'host',
    now,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 'x',
        h: 'host',
        id: 'v-txt-no',
        n: 'V',
        c: '#fff',
        x: 0.4,
        y: 0.4,
        text: 'hi',
        sz: 'md',
        st: 'pill',
        ttl: 3000,
        done: true,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 'x',
        h: 'host',
        id: 'h-txt-ok',
        n: 'Host',
        c: '#fff',
        x: 0.4,
        y: 0.4,
        text: 'hi',
        sz: 'md',
        st: 'pill',
        ttl: 3000,
        done: true,
      },
      'host',
      now,
    ).applied,
    true,
  )

  // 5. Host disables master `enabled` switch mid-stream -> blocks all viewer creation, still allows host!
  store.applyPacket(
    { t: 'm', h: 'host', perms: { ...DEFAULT_AUDIENCE_PERMISSIONS, enabled: false } },
    'host',
    now,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'v-off-1',
        n: 'V',
        c: '#fff',
        tool: 'pen',
        w: 2,
        p: [0.2, 0.2],
        ttl: 3000,
        seed: 1,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'v-off-2',
        n: 'V',
        c: '#fff',
        tool: 'arrow',
        w: 2,
        p: [0.2, 0.2],
        ttl: 3000,
        seed: 1,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 'x',
        h: 'host',
        id: 'v-off-3',
        n: 'V',
        c: '#fff',
        x: 0.2,
        y: 0.2,
        text: 'nope',
        sz: 'sm',
        st: 'pill',
        ttl: 3000,
        done: true,
      },
      'viewer',
      now,
    ).applied,
    false,
  )
  assert.equal(
    store.applyPacket(
      {
        t: 's',
        h: 'host',
        id: 'h-still-ok',
        n: 'Host',
        c: '#b5f369',
        tool: 'plasma',
        w: 3,
        p: [0.2, 0.2],
        ttl: 3000,
        seed: 1,
      },
      'host',
      now,
    ).applied,
    true,
  )
})

test('eraser permissions, clear own vs clear all, hitTest, and undoLast', () => {
  const store = new AudienceStore()
  const now = 20_000

  // Viewer A draws two items; Viewer B draws one item
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'a1',
      n: 'A',
      c: '#b5f369',
      tool: 'pen',
      w: 2,
      p: [0.1, 0.1],
      ttl: 3000,
      seed: 1,
    },
    'viewer-a',
    now,
  )
  store.applyPacket({ t: 'e', h: 'host', id: 'a1', pts: [0.3, 0.1] }, 'viewer-a', now + 10)

  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'a2',
      n: 'A',
      c: '#38d9ff',
      tool: 'arrow',
      w: 2,
      p: [0.2, 0.5],
      ttl: 3000,
      seed: 2,
    },
    'viewer-a',
    now + 20,
  )
  store.applyPacket({ t: 'e', h: 'host', id: 'a2', x2: 0.4, y2: 0.5 }, 'viewer-a', now + 30)

  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'b1',
      n: 'B',
      c: '#ff4d6d',
      tool: 'rect',
      w: 2,
      p: [0.6, 0.6],
      ttl: 3000,
      seed: 3,
    },
    'viewer-b',
    now + 40,
  )
  store.applyPacket({ t: 'e', h: 'host', id: 'b1', x2: 0.8, y2: 0.8 }, 'viewer-b', now + 50)

  // hitTest finds items accurately and respects filterAuthorId
  assert.equal(store.hitTest('host', 0.2, 0.1, now + 60)?.id, 'a1')
  assert.equal(store.hitTest('host', 0.3, 0.5, now + 60)?.id, 'a2')
  assert.equal(store.hitTest('host', 0.6, 0.7, now + 60)?.id, 'b1')
  assert.equal(store.hitTest('host', 0.6, 0.7, now + 60, 0.025, 'viewer-a'), null)

  // Viewer A CANNOT erase Viewer B's item
  assert.equal(store.applyPacket({ t: 'd', h: 'host', id: 'b1' }, 'viewer-a', now + 60).applied, false)
  assert.equal(store.getActiveItems('host', now + 60).length, 3)

  // Viewer A CANNOT clear all without own: true
  assert.equal(store.applyPacket({ t: 'c', h: 'host' }, 'viewer-a', now + 60).applied, false)
  assert.equal(store.getActiveItems('host', now + 60).length, 3)

  // undoLast removes only Viewer A's latest item (a2)
  assert.equal(store.undoLast('host', 'viewer-a', now + 60), 'a2')
  assert.deepEqual(
    store.getActiveItems('host', now + 60).map((i) => i.id),
    ['a1', 'b1'],
  )

  // Viewer A CAN erase own item (a1)
  assert.equal(store.applyPacket({ t: 'd', h: 'host', id: 'a1' }, 'viewer-a', now + 65).applied, true)
  assert.deepEqual(
    store.getActiveItems('host', now + 65).map((i) => i.id),
    ['b1'],
  )

  // Add another item for Viewer A and test Clear own (`c` with `own: true`)
  store.applyPacket(
    {
      t: 's',
      h: 'host',
      id: 'a3',
      n: 'A',
      c: '#b5f369',
      tool: 'pen',
      w: 2,
      p: [0.5, 0.5],
      ttl: 3000,
      seed: 4,
    },
    'viewer-a',
    now + 70,
  )
  assert.equal(store.applyPacket({ t: 'c', h: 'host', own: true }, 'viewer-a', now + 75).applied, true)
  assert.deepEqual(
    store.getActiveItems('host', now + 75).map((i) => i.id),
    ['b1'],
  )

  // Host CAN erase any viewer's item
  assert.equal(store.applyPacket({ t: 'd', h: 'host', id: 'b1' }, 'host', now + 80).applied, true)
  assert.equal(store.getActiveItems('host', now + 80).length, 0)

  // Host CAN Clear all
  store.applyPacket(
    { t: 's', h: 'host', id: 'x1', n: 'A', c: '#fff', tool: 'pen', w: 2, p: [0.2, 0.2], ttl: 3000, seed: 1 },
    'viewer-a',
    now + 90,
  )
  store.applyPacket(
    { t: 's', h: 'host', id: 'x2', n: 'B', c: '#fff', tool: 'pen', w: 2, p: [0.3, 0.3], ttl: 3000, seed: 2 },
    'viewer-b',
    now + 90,
  )
  assert.equal(store.applyPacket({ t: 'c', h: 'host' }, 'host', now + 95).applied, true)
  assert.equal(store.getActiveItems('host', now + 95).length, 0)
})

test('computeVideoRect handles 16:9, ultrawide, 4:3, portrait, and unloaded video', () => {
  // 16:9 inside 16:9 -> exact fill
  assert.deepEqual(computeVideoRect(1920, 1080, 1920, 1080), { x: 0, y: 0, width: 1920, height: 1080 })

  // 16:9 inside 21:9 ultrawide (2520x1080) -> pillarboxed centered horizontally
  const ultra = computeVideoRect(2520, 1080, 1920, 1080)
  assert.equal(ultra.height, 1080)
  assert.equal(ultra.width, 1920)
  assert.equal(ultra.x, 300)
  assert.equal(ultra.y, 0)

  // 4:3 inside 16:9 (1600x900) -> pillarboxed centered horizontally
  const fourThree = computeVideoRect(1600, 900, 1200, 900)
  assert.equal(fourThree.height, 900)
  assert.equal(fourThree.width, 1200)
  assert.equal(fourThree.x, 200)
  assert.equal(fourThree.y, 0)

  // 16:9 inside taller 4:3 container (1200x900) -> letterboxed centered vertically
  const letter = computeVideoRect(1200, 900, 1600, 900)
  assert.equal(letter.width, 1200)
  assert.equal(letter.height, 675)
  assert.equal(letter.x, 0)
  assert.equal(letter.y, 112.5)

  // Unloaded video falls back to full container
  assert.deepEqual(computeVideoRect(800, 450, 0, 0), { x: 0, y: 0, width: 800, height: 450 })
  assert.deepEqual(computeVideoRect(0, 0, 1920, 1080), { x: 0, y: 0, width: 0, height: 0 })
})

test('renderAudienceFrame renders all 7 brushes, 4 shapes, both text styles, and author pills', () => {
  const calls = {
    clearRect: 0,
    stroke: 0,
    fill: 0,
    fillRect: 0,
    fillText: [],
    strokeText: [],
  }

  const mockCtx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textBaseline: 'alphabetic',
    textAlign: 'start',
    save() {},
    restore() {},
    clearRect() {
      calls.clearRect++
    },
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    fill() {
      calls.fill++
    },
    stroke() {
      calls.stroke++
    },
    fillRect() {
      calls.fillRect++
    },
    fillText(text) {
      calls.fillText.push(text)
    },
    strokeText(text) {
      calls.strokeText.push(text)
    },
    measureText(text) {
      return { width: text.length * 7 }
    },
  }

  const now = 100_000
  const items = []

  // All 7 brush textures
  BRUSH_TOOLS.forEach((brush, idx) => {
    items.push({
      id: `brush-${brush}`,
      hostId: 'host',
      authorId: `u-${brush}`,
      authorName: `Author_${brush}`,
      kind: 'stroke',
      tool: brush,
      color: '#b5f369',
      width: 2.5,
      points: [
        [0.1 + idx * 0.05, 0.2],
        [0.15 + idx * 0.05, 0.3],
        [0.22 + idx * 0.05, 0.26],
        [0.28 + idx * 0.05, 0.38],
      ],
      startedAt: now - 500,
      finishedAt: idx === 0 ? now - 2600 : null, // test both fading and live strokes
      ttlMs: 3000,
      seed: 100 + idx,
    })
  })

  // All 4 shapes
  SHAPE_TOOLS.forEach((shape, idx) => {
    items.push({
      id: `shape-${shape}`,
      hostId: 'host',
      authorId: `s-${shape}`,
      authorName: `Shape_${shape}`,
      kind: 'shape',
      tool: shape,
      color: '#ff4d6d',
      width: 3,
      x1: 0.1 + idx * 0.12,
      y1: 0.55,
      x2: 0.22 + idx * 0.12,
      y2: 0.72,
      startedAt: now - 400,
      finishedAt: now - 200,
      ttlMs: 3000,
      seed: 200 + idx,
    })
  })

  // Both text styles (pill + neon)
  items.push(
    {
      id: 'text-pill',
      hostId: 'host',
      authorId: 'u-pill',
      authorName: 'PillUser',
      kind: 'text',
      tool: 'text',
      color: '#38d9ff',
      width: 2,
      x: 0.4,
      y: 0.15,
      text: 'Nice play!',
      fontSize: 'md',
      textStyle: 'pill',
      startedAt: now - 300,
      finishedAt: now - 100,
      ttlMs: 3000,
      seed: 1,
    },
    {
      id: 'text-neon',
      hostId: 'host',
      authorId: 'u-neon',
      authorName: 'NeonUser',
      kind: 'text',
      tool: 'text',
      color: '#b5f369',
      width: 2,
      x: 0.6,
      y: 0.8,
      text: 'CLUTCH!',
      fontSize: 'lg',
      textStyle: 'neon',
      startedAt: now - 300,
      finishedAt: null,
      ttlMs: 3000,
      seed: 2,
    },
  )

  renderAudienceFrame(mockCtx, 1280, 720, items, now)

  assert.equal(calls.clearRect, 1)
  assert.ok(calls.stroke > 20, `expected many stroke calls across brushes & shapes, got ${calls.stroke}`)
  assert.ok(calls.fill > 20, `expected fills for sparkles, arrowheads, pills, got ${calls.fill}`)
  assert.ok(calls.fillRect > 5, 'expected chalk grain fillRect calls')
  assert.ok(calls.strokeText.length >= 1, 'expected neon text outline strokeText call')

  // Every author name must be rendered in its attribution pill + text contents rendered
  for (const brush of BRUSH_TOOLS) {
    assert.ok(calls.fillText.includes(`Author_${brush}`), `missing author pill for ${brush}`)
  }
  for (const shape of SHAPE_TOOLS) {
    assert.ok(calls.fillText.includes(`Shape_${shape}`), `missing author pill for ${shape}`)
  }
  assert.ok(calls.fillText.includes('PillUser'))
  assert.ok(calls.fillText.includes('NeonUser'))
  assert.ok(calls.fillText.includes('Nice play!'))
  assert.ok(calls.fillText.some((t) => t.startsWith('CLUTCH!')))

  // Also verify reduced-motion mode renders cleanly without error
  renderAudienceFrame(mockCtx, 1280, 720, items, now + 120, { reducedMotion: true })
})

test('publishAudiencePacket uses LiveKit DataChannel reliable mode and lucid.audience.v1 topic', async () => {
  const sent = []
  const fakeRoom = {
    isE2EEEnabled: true,
    localParticipant: {
      identity: 'host-1',
      async publishData(data, options) {
        sent.push({ data, options })
      },
    },
  }
  const ok = await publishAudiencePacket(fakeRoom, { t: 'q', h: 'host-1' })
  assert.equal(ok, true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].options.topic, AUDIENCE_TOPIC)
  assert.equal(sent[0].options.reliable, true)
  assert.deepEqual(decodeAudiencePacket(sent[0].data), { t: 'q', h: 'host-1' })

  fakeRoom.isE2EEEnabled = false
  assert.equal(await publishAudiencePacket(fakeRoom, { t: 'q', h: 'host-1' }), false)
  assert.equal(sent.length, 1, 'nothing leaves without encryption')

  assert.equal(await publishAudiencePacket(null, { t: 'q', h: 'host-1' }), false)
})

test('normal pen and shapes render without neon shadow glow and thickness slider maps 0..100 cleanly', () => {
  assert.equal(sliderToAudienceWidth(0), 1)
  assert.equal(sliderToAudienceWidth(25), 2)
  assert.equal(sliderToAudienceWidth(50), 3)
  assert.equal(sliderToAudienceWidth(100), 5)
  assert.equal(audienceWidthToSlider(1), 0)
  assert.equal(audienceWidthToSlider(2), 25)
  assert.equal(audienceWidthToSlider(5), 100)

  const strokes = []
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    font: '',
    textBaseline: 'alphabetic',
    textAlign: 'start',
    direction: 'ltr',
    save() {},
    restore() {},
    clearRect() {},
    beginPath() {},
    closePath() {},
    moveTo() {},
    lineTo() {},
    quadraticCurveTo() {},
    arc() {},
    ellipse() {},
    rect() {},
    roundRect() {},
    fill() {},
    stroke() {
      strokes.push({ blur: this.shadowBlur, color: this.shadowColor, strokeStyle: this.strokeStyle })
    },
    fillRect() {},
    fillText() {},
    strokeText() {},
    measureText: (t) => ({ width: t.length * 7 }),
  }

  const now = 5000
  renderAudienceFrame(
    ctx,
    1280,
    720,
    [
      {
        id: 'pen-1',
        hostId: 'h',
        authorId: 'u',
        authorName: 'Alex',
        kind: 'stroke',
        tool: 'pen',
        color: '#b5f369',
        width: 2,
        points: [
          [0.1, 0.1],
          [0.4, 0.4],
        ],
        startedAt: now,
        finishedAt: now,
        ttlMs: 3000,
        seed: 1,
      },
      {
        id: 'line-1',
        hostId: 'h',
        authorId: 'u',
        authorName: 'Alex',
        kind: 'shape',
        tool: 'line',
        color: '#38d9ff',
        width: 2,
        x1: 0.2,
        y1: 0.2,
        x2: 0.6,
        y2: 0.6,
        startedAt: now,
        finishedAt: now,
        ttlMs: 3000,
        seed: 2,
      },
    ],
    now,
    { showAuthorLabels: false },
  )

  assert.equal(strokes.length, 2)
  assert.equal(strokes[0].blur, 0)
  assert.equal(strokes[0].strokeStyle, '#b5f369')
  assert.equal(strokes[1].blur, 0)
  assert.equal(strokes[1].strokeStyle, '#38d9ff')
})

const start = (id, extra = {}) => ({
  t: 's',
  h: 'host',
  id,
  n: 'x',
  c: '#ffffff',
  tool: 'pen',
  w: 2,
  p: [0.1, 0.1],
  ttl: 0,
  seed: 1,
  ...extra,
})

test('nobody takes over the drawing of someone else or fills a stream alone', () => {
  const store = new AudienceStore()
  store.applyPacket(start('mine'), 'ali', 1)
  assert.equal(store.applyPacket(start('mine'), 'eve', 2).applied, false)
  assert.equal(store.applyPacket(start('mine'), 'host', 2).applied, false)
  assert.equal(store.getActiveItems('host', 3)[0].authorId, 'ali')

  // Strokes that never end do not pile up.
  for (let i = 0; i < 20; i++) store.applyPacket(start('open' + i), 'eve', 10 + i)
  const open = store.getActiveItems('host', 40).filter((i) => i.authorId === 'eve' && i.finishedAt === null)
  assert.equal(open.length, AUDIENCE_MAX_OPEN_ITEMS)
  for (let i = 0; i < 200; i++) store.applyPacket(start('more' + i), 'eve', 50 + i)
  const items = store.getActiveItems('host', 300)
  assert.equal(items.filter((i) => i.authorId === 'eve').length, AUDIENCE_MAX_VIEWER_ITEMS)
  assert.ok(items.some((i) => i.id === 'mine'))

  const pts = Array.from({ length: 1200 }, (_, i) => (i % 7) / 100)
  const points = (author) =>
    store
      .getActiveItems('host', 500)
      .filter((i) => i.kind === 'stroke' && (!author || i.authorId === author))
      .reduce((sum, i) => sum + i.points.length, 0)
  for (const author of ['eve', 'bob', 'cat', 'dan', 'fay', 'host'])
    for (let i = 0; i < 30; i++) {
      store.applyPacket(start(author + i), author, 400)
      store.applyPacket({ t: 'p', h: 'host', id: author + i, pts }, author, 400)
    }
  assert.ok(points('eve') <= AUDIENCE_MAX_VIEWER_POINTS)
  assert.ok(points() <= AUDIENCE_MAX_STREAM_POINTS)
  assert.ok(points('host') >= 600)

  // Crossing the whole picture hundreds of times ends early as well.
  const cross = Array.from({ length: 1200 }, (_, i) => (i >> 1) % 2)
  store.applyPacket(start('cross'), 'eve', 450)
  store.applyPacket({ t: 'p', h: 'host', id: 'cross', pts: cross }, 'eve', 450)
  const long = store.getActiveItems('host', 500).find((i) => i.id === 'cross')
  assert.ok(long.points.length <= 1 + AUDIENCE_MAX_STROKE_LENGTH)
})

test('a frame has a bounded number of effects and calls have a rate per person', () => {
  let calls = 0
  const ctx = new Proxy(
    {},
    {
      get: (_, key) => (key === 'measureText' ? () => ({ width: 10 }) : () => void calls++),
      set: () => true,
    },
  )
  const points = Array.from({ length: 600 }, (_, i) => [i % 2, (i % 3) / 2])
  for (const tool of ['sparkle', 'rainbow', 'chalk', 'plasma', 'neon', 'pen']) {
    calls = 0
    const items = Array.from({ length: 40 }, (_, i) => ({
      id: 'i' + i,
      hostId: 'host',
      authorId: 'eve',
      authorName: 'Eve',
      kind: 'stroke',
      tool,
      points,
      color: '#ffffff',
      width: 1,
      startedAt: 0,
      finishedAt: null,
      ttlMs: 0,
      seed: 5,
    }))
    renderAudienceFrame(ctx, 1920, 1080, items, 1000)
    assert.ok(calls < 120_000, tool + ' ' + calls)
  }

  const allow = createRate(10, 5)
  const sent = (who, now) => Array.from({ length: 8 }, () => allow(who, 1, now)).filter(Boolean).length
  assert.equal(sent('eve', 0), 5)
  assert.equal(sent('ali', 0), 5)
  assert.equal(sent('eve', 200), 2)
  assert.equal(sent('eve', 9000), 5)
})
