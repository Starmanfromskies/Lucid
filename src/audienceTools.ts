// Audience Tools engine: live collaborative stream annotations over LiveKit DataChannel.
// Pure TypeScript with zero top-level DOM globals or extensionless runtime imports so
// Node.js v24 native strip-types tests can import this module directly.

export const AUDIENCE_TOPIC = 'lucid.audience.v1'
export const AUDIENCE_MAX_ITEMS = 160
export const AUDIENCE_MAX_POINTS = 600
export const AUDIENCE_FADE_MS = 650
export const AUDIENCE_STALE_MS = 30_000
export const AUDIENCE_MAX_TEXT_LENGTH = 140
export const AUDIENCE_MAX_AUTHOR_LENGTH = 28
export const AUDIENCE_MAX_PACKET_BYTES = 32_768
// What one viewer and everyone together may have on one stream.
export const AUDIENCE_MAX_VIEWER_ITEMS = 60
export const AUDIENCE_MAX_VIEWER_POINTS = 6_000
export const AUDIENCE_MAX_STREAM_POINTS = 24_000
// The same for the length of the lines, measured in widths of the picture.
export const AUDIENCE_MAX_STROKE_LENGTH = 40
export const AUDIENCE_MAX_VIEWER_LENGTH = 60
export const AUDIENCE_MAX_STREAM_LENGTH = 160
// Drawings of one person that are still growing. Nobody draws more than one at a time.
export const AUDIENCE_MAX_OPEN_ITEMS = 3
// Light effects one frame may contain. Further strokes appear as a plain pen.
export const AUDIENCE_FRAME_WORK = 1_600

export type BrushTool = 'pen' | 'neon' | 'sparkle' | 'plasma' | 'rainbow' | 'highlighter' | 'chalk'
export type ShapeTool = 'arrow' | 'rect' | 'ellipse' | 'line'
export type AudienceTool = BrushTool | ShapeTool | 'text' | 'eraser'
export type TextStyle = 'pill' | 'neon'
export type TextSize = 'sm' | 'md' | 'lg'

export const BRUSH_TOOLS: readonly BrushTool[] = [
  'pen',
  'neon',
  'sparkle',
  'plasma',
  'rainbow',
  'highlighter',
  'chalk',
] as const

export const SHAPE_TOOLS: readonly ShapeTool[] = ['arrow', 'rect', 'ellipse', 'line'] as const

export const ANIMATED_TEXTURES: ReadonlySet<BrushTool> = new Set<BrushTool>([
  'neon',
  'sparkle',
  'plasma',
  'rainbow',
])

export const AUDIENCE_COLORS: readonly string[] = [
  '#b5f369', // Lucid lime
  '#ff4d6d', // Crimson highlight
  '#38d9ff', // Electric cyan
  '#ffbe3b', // Warm amber
  '#c084fc', // Neon violet
  '#ff7b3b', // Solar orange
  '#34f5a8', // Mint emerald
  '#ffffff', // Crisp white
] as const

export const AUDIENCE_WIDTHS: readonly number[] = [1.2, 2.2, 3.4, 4.8] as const
export const AUDIENCE_WIDTH_MIN = 1
export const AUDIENCE_WIDTH_MAX = 5
export const AUDIENCE_DEFAULT_WIDTH = 2

export function sliderToAudienceWidth(slider: number): number {
  const clamped = Number.isFinite(slider) ? Math.max(0, Math.min(100, slider)) : 25
  return (
    Math.round((AUDIENCE_WIDTH_MIN + (clamped / 100) * (AUDIENCE_WIDTH_MAX - AUDIENCE_WIDTH_MIN)) * 100) / 100
  )
}

export function audienceWidthToSlider(width: number): number {
  const clamped = Number.isFinite(width)
    ? Math.max(AUDIENCE_WIDTH_MIN, Math.min(AUDIENCE_WIDTH_MAX, width))
    : AUDIENCE_DEFAULT_WIDTH
  return Math.round(((clamped - AUDIENCE_WIDTH_MIN) / (AUDIENCE_WIDTH_MAX - AUDIENCE_WIDTH_MIN)) * 100)
}

export const AUDIENCE_FADE_PRESETS: readonly number[] = [3, 6, 10, 0] as const

export type AudiencePermissions = {
  enabled: boolean
  allowDraw: boolean
  allowShapes: boolean
  allowText: boolean
  allowTextures: boolean
  fadeSeconds: number
  hostScreenOverlay: boolean
}

export const DEFAULT_AUDIENCE_PERMISSIONS: AudiencePermissions = {
  enabled: true,
  allowDraw: true,
  allowShapes: true,
  allowText: true,
  allowTextures: true,
  fadeSeconds: 3,
  hostScreenOverlay: true,
}

export type AudiencePoint = [number, number]

type AudienceItemBase = {
  id: string
  hostId: string
  authorId: string
  authorName: string
  color: string
  width: number
  startedAt: number
  finishedAt: number | null
  ttlMs: number
  seed: number
}

export type AudienceStrokeItem = AudienceItemBase & {
  kind: 'stroke'
  tool: BrushTool
  points: AudiencePoint[]
}

export type AudienceShapeItem = AudienceItemBase & {
  kind: 'shape'
  tool: ShapeTool
  x1: number
  y1: number
  x2: number
  y2: number
}

export type AudienceTextItem = AudienceItemBase & {
  kind: 'text'
  tool: 'text'
  x: number
  y: number
  text: string
  fontSize: TextSize
  textStyle: TextStyle
}

export type AudienceItem = AudienceStrokeItem | AudienceShapeItem | AudienceTextItem

export type AudienceStartPacket = {
  t: 's'
  h: string
  id: string
  n: string
  c: string
  tool: BrushTool | ShapeTool
  w: number
  p: AudiencePoint
  ttl: number
  seed: number
}

export type AudiencePointsPacket = {
  t: 'p'
  h: string
  id: string
  pts: number[]
}

export type AudienceShapeUpdatePacket = {
  t: 'u'
  h: string
  id: string
  x2: number
  y2: number
}

export type AudienceEndPacket = {
  t: 'e'
  h: string
  id: string
  pts?: number[]
  x2?: number
  y2?: number
}

export type AudienceTextPacket = {
  t: 'x'
  h: string
  id: string
  n: string
  c: string
  x: number
  y: number
  text: string
  sz: TextSize
  st: TextStyle
  ttl: number
  done: boolean
}

export type AudienceDeletePacket = {
  t: 'd'
  h: string
  id: string
}

export type AudienceClearPacket = {
  t: 'c'
  h: string
  own?: boolean
}

export type AudiencePermissionsPacket = {
  t: 'm'
  h: string
  perms: AudiencePermissions
}

export type AudienceQueryPacket = {
  t: 'q'
  h: string
}

export type AudiencePacket =
  | AudienceStartPacket
  | AudiencePointsPacket
  | AudienceShapeUpdatePacket
  | AudienceEndPacket
  | AudienceTextPacket
  | AudienceDeletePacket
  | AudienceClearPacket
  | AudiencePermissionsPacket
  | AudienceQueryPacket

export type AudienceApplyResult = {
  applied: boolean
  hostId: string
  rebroadcastPerms?: boolean
}

export type VideoRect = {
  x: number
  y: number
  width: number
  height: number
}

export type RenderAudienceOptions = {
  reducedMotion?: boolean
  showAuthorLabels?: boolean
  clear?: boolean
}

export type AudienceRoomLike = {
  isE2EEEnabled?: boolean
  localParticipant?: {
    identity?: string
    publishData: (
      data: Uint8Array<ArrayBuffer>,
      options?: { reliable?: boolean; topic?: string; destinationIdentities?: string[] },
    ) => Promise<void>
  }
}

export type Canvas2DLike = {
  save: () => void
  restore: () => void
  clearRect: (x: number, y: number, w: number, h: number) => void
  beginPath: () => void
  closePath: () => void
  moveTo: (x: number, y: number) => void
  lineTo: (x: number, y: number) => void
  quadraticCurveTo: (cpx: number, cpy: number, x: number, y: number) => void
  arc: (x: number, y: number, r: number, start: number, end: number, ccw?: boolean) => void
  ellipse?: (
    x: number,
    y: number,
    rx: number,
    ry: number,
    rot: number,
    start: number,
    end: number,
    ccw?: boolean,
  ) => void
  rect: (x: number, y: number, w: number, h: number) => void
  roundRect?: (x: number, y: number, w: number, h: number, radii?: number | number[]) => void
  fill: () => void
  stroke: () => void
  fillRect: (x: number, y: number, w: number, h: number) => void
  fillText: (text: string, x: number, y: number, maxWidth?: number) => void
  strokeText?: (text: string, x: number, y: number, maxWidth?: number) => void
  measureText: (text: string) => { width: number }
  strokeStyle: string | CanvasGradient | CanvasPattern
  fillStyle: string | CanvasGradient | CanvasPattern
  lineWidth: number
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
  globalAlpha: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetX?: number
  shadowOffsetY?: number
  font: string
  textBaseline: CanvasTextBaseline
  textAlign: CanvasTextAlign
  direction?: CanvasDirection
}

const BRUSH_SET = new Set<string>(BRUSH_TOOLS)
const SHAPE_SET = new Set<string>(SHAPE_TOOLS)
const TEXT_SIZE_SET = new Set<string>(['sm', 'md', 'lg'])
const TEXT_STYLE_SET = new Set<string>(['pill', 'neon'])
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/g
const RTL_RE = /[\u0590-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

export function isBrushTool(value: unknown): value is BrushTool {
  return typeof value === 'string' && BRUSH_SET.has(value)
}

export function isShapeTool(value: unknown): value is ShapeTool {
  return typeof value === 'string' && SHAPE_SET.has(value)
}

export function isAnimatedTexture(value: unknown): value is BrushTool {
  return isBrushTool(value) && ANIMATED_TEXTURES.has(value)
}

export function isAudienceTool(value: unknown): value is AudienceTool {
  return value === 'text' || value === 'eraser' || isBrushTool(value) || isShapeTool(value)
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  if (value <= 0) return 0
  if (value >= 1) return 1
  return value
}

export function round4(value: number): number {
  return Math.round(clamp01(value) * 10_000) / 10_000
}

function clampWidth(value: number): number {
  if (!Number.isFinite(value)) return 2.2
  return Math.round(Math.max(1, Math.min(5, value)) * 100) / 100
}

function clampTtlMs(value: number): number {
  if (!Number.isFinite(value) || value < 0) return DEFAULT_AUDIENCE_PERMISSIONS.fadeSeconds * 1000
  if (value === 0) return 0
  return Math.round(Math.min(60_000, Math.max(250, value)))
}

function sanitizeSeed(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const n = Math.floor(Math.abs(value)) % 2_147_483_647
    return n > 0 ? n : 1
  }
  return 1
}

export function sanitizeAuthorName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Viewer'
  const cleaned = raw.replace(CONTROL_CHARS_RE, '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Viewer'
  return cleaned.slice(0, AUDIENCE_MAX_AUTHOR_LENGTH)
}

export function sanitizeAudienceText(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, AUDIENCE_MAX_TEXT_LENGTH)
}

export function sanitizeAudienceColor(raw: unknown): string {
  if (typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim())) {
    return raw.trim().toLowerCase()
  }
  return AUDIENCE_COLORS[0]
}

export function sanitizePermissions(
  raw: unknown,
  fallback: AudiencePermissions = DEFAULT_AUDIENCE_PERMISSIONS,
): AudiencePermissions {
  if (!raw || typeof raw !== 'object') return { ...fallback }
  const obj = raw as Record<string, unknown>
  const fadeRaw =
    typeof obj.fadeSeconds === 'number' && Number.isFinite(obj.fadeSeconds)
      ? obj.fadeSeconds
      : fallback.fadeSeconds
  const fadeSeconds = fadeRaw <= 0 ? 0 : Math.min(60, Math.round(fadeRaw * 10) / 10)
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : fallback.enabled,
    allowDraw: typeof obj.allowDraw === 'boolean' ? obj.allowDraw : fallback.allowDraw,
    allowShapes: typeof obj.allowShapes === 'boolean' ? obj.allowShapes : fallback.allowShapes,
    allowText: typeof obj.allowText === 'boolean' ? obj.allowText : fallback.allowText,
    allowTextures: typeof obj.allowTextures === 'boolean' ? obj.allowTextures : fallback.allowTextures,
    fadeSeconds,
    hostScreenOverlay:
      typeof obj.hostScreenOverlay === 'boolean' ? obj.hostScreenOverlay : fallback.hostScreenOverlay,
  }
}

export function isToolAllowed(tool: AudienceTool, perms: AudiencePermissions, isHost: boolean): boolean {
  if (isHost) return true
  if (!perms.enabled) return false
  if (tool === 'eraser') return true
  if (tool === 'text') return perms.allowText
  if (isShapeTool(tool)) return perms.allowShapes
  if (isBrushTool(tool)) {
    if (!perms.allowDraw) return false
    if (ANIMATED_TEXTURES.has(tool) && !perms.allowTextures) return false
    return true
  }
  return false
}

export function resolveEffectiveTool(
  tool: AudienceTool,
  perms: AudiencePermissions,
  isHost: boolean,
): AudienceTool | null {
  if (isHost) return tool
  if (!perms.enabled) return null
  if (tool === 'eraser') return 'eraser'
  if (isBrushTool(tool)) {
    if (!perms.allowDraw) return null
    if (ANIMATED_TEXTURES.has(tool) && !perms.allowTextures) return 'pen'
    return tool
  }
  if (isShapeTool(tool)) return perms.allowShapes ? tool : null
  if (tool === 'text') return perms.allowText ? 'text' : null
  return null
}

let idCounter = 0

export function createAudienceItemId(prefix = 'a'): string {
  idCounter = (idCounter + 1) % 1679616
  const ts = Date.now().toString(36)
  const seq = idCounter.toString(36).padStart(2, '0')
  const rand = Math.floor(Math.random() * 46656)
    .toString(36)
    .padStart(3, '0')
  return `${prefix}_${ts}_${seq}${rand}`
}

export function randomAudienceSeed(): number {
  return Math.max(1, Math.floor(Math.random() * 2_147_483_646))
}

function isValidId(value: unknown, maxLen: number): value is string {
  return (
    typeof value === 'string' && value.length > 0 && value.length <= maxLen && !CONTROL_CHARS_RE.test(value)
  )
}

function isFiniteCoord(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function sanitizeFlatPoints(pts: unknown): number[] | null {
  if (
    !Array.isArray(pts) ||
    pts.length === 0 ||
    pts.length % 2 !== 0 ||
    pts.length > AUDIENCE_MAX_POINTS * 2
  ) {
    return null
  }
  const out: number[] = new Array(pts.length)
  for (let i = 0; i < pts.length; i++) {
    const v = pts[i]
    if (!isFiniteCoord(v)) return null
    out[i] = round4(v)
  }
  return out
}

export function encodeAudiencePacket(packet: AudiencePacket): Uint8Array<ArrayBuffer> {
  let normalized: AudiencePacket
  switch (packet.t) {
    case 's':
      normalized = {
        t: 's',
        h: packet.h,
        id: packet.id,
        n: sanitizeAuthorName(packet.n),
        c: sanitizeAudienceColor(packet.c),
        tool: packet.tool,
        w: clampWidth(packet.w),
        p: [round4(packet.p[0]), round4(packet.p[1])],
        ttl: clampTtlMs(packet.ttl),
        seed: sanitizeSeed(packet.seed),
      }
      break
    case 'p':
      normalized = {
        t: 'p',
        h: packet.h,
        id: packet.id,
        pts: packet.pts.map((v) => round4(v)),
      }
      break
    case 'u':
      normalized = {
        t: 'u',
        h: packet.h,
        id: packet.id,
        x2: round4(packet.x2),
        y2: round4(packet.y2),
      }
      break
    case 'e':
      normalized = {
        t: 'e',
        h: packet.h,
        id: packet.id,
        ...(packet.pts && packet.pts.length >= 2 ? { pts: packet.pts.map((v) => round4(v)) } : {}),
        ...(packet.x2 !== undefined && packet.y2 !== undefined
          ? { x2: round4(packet.x2), y2: round4(packet.y2) }
          : {}),
      }
      break
    case 'x':
      normalized = {
        t: 'x',
        h: packet.h,
        id: packet.id,
        n: sanitizeAuthorName(packet.n),
        c: sanitizeAudienceColor(packet.c),
        x: round4(packet.x),
        y: round4(packet.y),
        text: sanitizeAudienceText(packet.text),
        sz: TEXT_SIZE_SET.has(packet.sz) ? packet.sz : 'md',
        st: TEXT_STYLE_SET.has(packet.st) ? packet.st : 'pill',
        ttl: clampTtlMs(packet.ttl),
        done: Boolean(packet.done),
      }
      break
    case 'd':
      normalized = { t: 'd', h: packet.h, id: packet.id }
      break
    case 'c':
      normalized = packet.own ? { t: 'c', h: packet.h, own: true } : { t: 'c', h: packet.h }
      break
    case 'm':
      normalized = { t: 'm', h: packet.h, perms: sanitizePermissions(packet.perms) }
      break
    case 'q':
      normalized = { t: 'q', h: packet.h }
      break
  }
  return textEncoder.encode(JSON.stringify(normalized))
}

export function decodeAudiencePacket(payload: Uint8Array | ArrayBuffer | string): AudiencePacket | null {
  let rawText: string
  try {
    if (typeof payload === 'string') {
      if (payload.length === 0 || payload.length > AUDIENCE_MAX_PACKET_BYTES) return null
      rawText = payload
    } else {
      const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload)
      if (bytes.byteLength === 0 || bytes.byteLength > AUDIENCE_MAX_PACKET_BYTES) return null
      rawText = textDecoder.decode(bytes)
    }
  } catch {
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(rawText)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
  const obj = parsed as Record<string, unknown>

  const t = obj.t
  if (typeof t !== 'string' || !isValidId(obj.h, 128)) return null
  const h = obj.h

  switch (t) {
    case 's': {
      if (!isValidId(obj.id, 64)) return null
      if (!isBrushTool(obj.tool) && !isShapeTool(obj.tool)) return null
      if (typeof obj.c !== 'string' || !HEX_COLOR_RE.test(obj.c.trim())) return null
      if (typeof obj.w !== 'number' || !Number.isFinite(obj.w)) return null
      if (
        !Array.isArray(obj.p) ||
        obj.p.length !== 2 ||
        !isFiniteCoord(obj.p[0]) ||
        !isFiniteCoord(obj.p[1])
      ) {
        return null
      }
      const ttl = typeof obj.ttl === 'number' && Number.isFinite(obj.ttl) ? clampTtlMs(obj.ttl) : 3000
      return {
        t: 's',
        h,
        id: obj.id,
        n: sanitizeAuthorName(obj.n),
        c: obj.c.trim().toLowerCase(),
        tool: obj.tool,
        w: clampWidth(obj.w),
        p: [round4(obj.p[0]), round4(obj.p[1])],
        ttl,
        seed: sanitizeSeed(obj.seed),
      }
    }
    case 'p': {
      if (!isValidId(obj.id, 64)) return null
      const pts = sanitizeFlatPoints(obj.pts)
      if (!pts) return null
      return { t: 'p', h, id: obj.id, pts }
    }
    case 'u': {
      if (!isValidId(obj.id, 64)) return null
      if (!isFiniteCoord(obj.x2) || !isFiniteCoord(obj.y2)) return null
      return { t: 'u', h, id: obj.id, x2: round4(obj.x2), y2: round4(obj.y2) }
    }
    case 'e': {
      if (!isValidId(obj.id, 64)) return null
      let pts: number[] | undefined
      if (obj.pts !== undefined) {
        const cleanPts = sanitizeFlatPoints(obj.pts)
        if (!cleanPts) return null
        pts = cleanPts
      }
      let x2: number | undefined
      let y2: number | undefined
      if (obj.x2 !== undefined || obj.y2 !== undefined) {
        if (!isFiniteCoord(obj.x2) || !isFiniteCoord(obj.y2)) return null
        x2 = round4(obj.x2)
        y2 = round4(obj.y2)
      }
      return {
        t: 'e',
        h,
        id: obj.id,
        ...(pts ? { pts } : {}),
        ...(x2 !== undefined && y2 !== undefined ? { x2, y2 } : {}),
      }
    }
    case 'x': {
      if (!isValidId(obj.id, 64)) return null
      if (typeof obj.c !== 'string' || !HEX_COLOR_RE.test(obj.c.trim())) return null
      if (!isFiniteCoord(obj.x) || !isFiniteCoord(obj.y)) return null
      if (typeof obj.text !== 'string') return null
      if (typeof obj.sz !== 'string' || !TEXT_SIZE_SET.has(obj.sz)) return null
      if (typeof obj.st !== 'string' || !TEXT_STYLE_SET.has(obj.st)) return null
      if (typeof obj.done !== 'boolean') return null
      const ttl = typeof obj.ttl === 'number' && Number.isFinite(obj.ttl) ? clampTtlMs(obj.ttl) : 3000
      return {
        t: 'x',
        h,
        id: obj.id,
        n: sanitizeAuthorName(obj.n),
        c: obj.c.trim().toLowerCase(),
        x: round4(obj.x),
        y: round4(obj.y),
        text: sanitizeAudienceText(obj.text),
        sz: obj.sz as TextSize,
        st: obj.st as TextStyle,
        ttl,
        done: obj.done,
      }
    }
    case 'd': {
      if (!isValidId(obj.id, 64)) return null
      return { t: 'd', h, id: obj.id }
    }
    case 'c': {
      if (obj.own !== undefined && typeof obj.own !== 'boolean') return null
      return obj.own ? { t: 'c', h, own: true } : { t: 'c', h }
    }
    case 'm': {
      if (!obj.perms || typeof obj.perms !== 'object' || Array.isArray(obj.perms)) return null
      return { t: 'm', h, perms: sanitizePermissions(obj.perms) }
    }
    case 'q': {
      return { t: 'q', h }
    }
    default:
      return null
  }
}

export async function publishAudiencePacket(
  room: AudienceRoomLike | null | undefined,
  packet: AudiencePacket,
): Promise<boolean> {
  const local = room?.localParticipant
  if (!local || typeof local.publishData !== 'function') return false
  // Right after joining, data would still leave without encryption.
  if (!room.isE2EEEnabled) return false
  try {
    const bytes = encodeAudiencePacket(packet)
    await local.publishData(bytes, { reliable: true, topic: AUDIENCE_TOPIC })
    return true
  } catch {
    return false
  }
}

function pointToSegmentDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq <= 1e-10) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy))
}

function effectiveTtlForSender(requestedTtlMs: number, perms: AudiencePermissions, isHost: boolean): number {
  const requested = clampTtlMs(requestedTtlMs)
  if (isHost) return requested
  const hostTtl = perms.fadeSeconds <= 0 ? 0 : Math.round(perms.fadeSeconds * 1000)
  if (hostTtl === 0) return requested
  if (requested === 0) return hostTtl
  return Math.min(requested, hostTtl)
}

/** Allows `burst` events at once and `perSecond` on average for every key. */
export function createRate(perSecond: number, burst: number) {
  const keys = new Map<string, { left: number; at: number }>()
  return (key: string, cost = 1, now = Date.now()): boolean => {
    const before = keys.get(key)
    const passed = before ? Math.max(0, now - before.at) : 0
    const left = before ? Math.min(burst, before.left + (passed / 1000) * perSecond) : burst
    const allowed = left >= cost
    keys.set(key, { left: allowed ? left - cost : left, at: now })
    return allowed
  }
}

export class AudienceStore {
  private readonly itemsByHost = new Map<string, Map<string, AudienceItem>>()
  private readonly permsByHost = new Map<string, AudiencePermissions>()
  private readonly lengths = new WeakMap<AudienceItem, number>()
  private readonly lastActivity = new Map<string, number>()
  private readonly listeners = new Set<(hostId: string) => void>()

  subscribe(listener: (hostId: string) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private notify(hostId: string): void {
    for (const listener of this.listeners) listener(hostId)
  }

  private activityKey(hostId: string, id: string): string {
    return `${hostId}\0${id}`
  }

  private getOrCreateHostMap(hostId: string): Map<string, AudienceItem> {
    let map = this.itemsByHost.get(hostId)
    if (!map) {
      map = new Map<string, AudienceItem>()
      this.itemsByHost.set(hostId, map)
    }
    return map
  }

  private evictIfNeeded(hostId: string, map: Map<string, AudienceItem>, now: number): void {
    this.pruneHost(hostId, now)
    while (map.size >= AUDIENCE_MAX_ITEMS) {
      // Prefer evicting oldest finished item first, otherwise oldest item overall.
      let victimId: string | null = null
      let victimScore = Infinity
      for (const [id, item] of map) {
        const score = item.finishedAt !== null ? item.finishedAt : item.startedAt + 1e12
        if (score < victimScore) {
          victimScore = score
          victimId = id
        }
      }
      if (!victimId) break
      map.delete(victimId)
      this.lastActivity.delete(this.activityKey(hostId, victimId))
    }
  }

  private remove(hostId: string, map: Map<string, AudienceItem>, id: string): void {
    map.delete(id)
    this.lastActivity.delete(this.activityKey(hostId, id))
  }

  // Makes room for a new drawing of this person at the cost of their own older ones.
  private makeRoom(hostId: string, map: Map<string, AudienceItem>, senderId: string, now: number): void {
    const own = Array.from(map.values()).filter((item) => item.authorId === senderId)
    const open = own.filter((item) => item.finishedAt === null)
    for (let i = 0; i <= open.length - AUDIENCE_MAX_OPEN_ITEMS; i++) open[i].finishedAt = now
    if (senderId !== hostId)
      for (let i = 0; i <= own.length - AUDIENCE_MAX_VIEWER_ITEMS; i++) this.remove(hostId, map, own[i].id)
    this.evictIfNeeded(hostId, map, now)
  }

  // Long drawings cost the most time on every screen, so their points count together.
  private addPoints(
    hostId: string,
    map: Map<string, AudienceItem>,
    stroke: AudienceStrokeItem,
    pts: readonly number[],
  ): void {
    const pairs = Math.min(AUDIENCE_MAX_POINTS - stroke.points.length, Math.floor(pts.length / 2))
    let length = this.lengths.get(stroke) ?? 0
    for (let i = 0; i < pairs; i++) {
      const point: AudiencePoint = [round4(pts[i * 2]), round4(pts[i * 2 + 1])]
      length += strokeLength([stroke.points[stroke.points.length - 1], point])
      if (length > AUDIENCE_MAX_STROKE_LENGTH) break
      stroke.points.push(point)
    }
    this.lengths.set(stroke, length)
    const trim = (limit: number, longest: number, own: boolean) => {
      const strokes = Array.from(map.values()).filter(
        (item): item is AudienceStrokeItem =>
          item.kind === 'stroke' && (!own || item.authorId === stroke.authorId),
      )
      let total = strokes.reduce((sum, item) => sum + item.points.length, 0)
      const lengthOf = (item: AudienceItem) => this.lengths.get(item) ?? 0
      let long = strokes.reduce((sum, item) => sum + lengthOf(item), 0)
      for (const item of strokes) {
        if (total <= limit && long <= longest) break
        if (item === stroke) continue
        total -= item.points.length
        long -= lengthOf(item)
        this.remove(hostId, map, item.id)
      }
    }
    if (stroke.authorId !== hostId) trim(AUDIENCE_MAX_VIEWER_POINTS, AUDIENCE_MAX_VIEWER_LENGTH, true)
    trim(AUDIENCE_MAX_STREAM_POINTS, AUDIENCE_MAX_STREAM_LENGTH, false)
  }

  getPermissions(hostId: string): AudiencePermissions {
    const existing = this.permsByHost.get(hostId)
    return existing ? { ...existing } : { ...DEFAULT_AUDIENCE_PERMISSIONS }
  }

  setPermissions(hostId: string, perms: Partial<AudiencePermissions>): AudiencePermissions {
    const current = this.getPermissions(hostId)
    const next = sanitizePermissions({ ...current, ...perms }, current)
    this.permsByHost.set(hostId, next)
    this.notify(hostId)
    return { ...next }
  }

  pruneHost(hostId: string, now = Date.now()): boolean {
    const map = this.itemsByHost.get(hostId)
    if (!map || map.size === 0) return false
    let removed = false
    for (const [id, item] of map) {
      const expired = item.finishedAt !== null && item.ttlMs > 0 && now >= item.finishedAt + item.ttlMs
      const last = this.lastActivity.get(this.activityKey(hostId, id)) ?? item.startedAt
      const stale = item.finishedAt === null && now >= last + AUDIENCE_STALE_MS
      if (expired || stale) {
        map.delete(id)
        this.lastActivity.delete(this.activityKey(hostId, id))
        removed = true
      }
    }
    return removed
  }

  pruneAll(now = Date.now()): boolean {
    let removed = false
    for (const hostId of this.itemsByHost.keys()) {
      if (this.pruneHost(hostId, now)) removed = true
    }
    return removed
  }

  getActiveItems(hostId: string, now = Date.now()): AudienceItem[] {
    this.pruneHost(hostId, now)
    const map = this.itemsByHost.get(hostId)
    if (!map || map.size === 0) return []
    return Array.from(map.values())
  }

  hasActiveItems(hostId: string, now = Date.now()): boolean {
    this.pruneHost(hostId, now)
    const map = this.itemsByHost.get(hostId)
    return Boolean(map && map.size > 0)
  }

  applyPacket(packet: AudiencePacket, senderId: string, now = Date.now()): AudienceApplyResult {
    const hostId = packet.h
    if (!hostId || !senderId) return { applied: false, hostId }
    const isHost = senderId === hostId
    const perms = this.getPermissions(hostId)

    switch (packet.t) {
      case 'q': {
        return { applied: true, hostId, rebroadcastPerms: true }
      }
      case 'm': {
        if (!isHost) return { applied: false, hostId }
        this.permsByHost.set(hostId, sanitizePermissions(packet.perms, perms))
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'c': {
        const map = this.itemsByHost.get(hostId)
        if (!isHost && !packet.own) {
          return { applied: false, hostId }
        }
        if (!map || map.size === 0) {
          return { applied: true, hostId }
        }
        let changed = false
        if (packet.own || !isHost) {
          for (const [id, item] of map) {
            if (item.authorId === senderId) {
              map.delete(id)
              this.lastActivity.delete(this.activityKey(hostId, id))
              changed = true
            }
          }
        } else {
          for (const id of map.keys()) {
            this.lastActivity.delete(this.activityKey(hostId, id))
          }
          map.clear()
          changed = true
        }
        if (changed) this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'd': {
        const map = this.itemsByHost.get(hostId)
        if (!map) return { applied: false, hostId }
        const existing = map.get(packet.id)
        if (!existing) return { applied: false, hostId }
        if (!isHost && existing.authorId !== senderId) {
          return { applied: false, hostId }
        }
        map.delete(packet.id)
        this.lastActivity.delete(this.activityKey(hostId, packet.id))
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 's': {
        let tool: BrushTool | ShapeTool = packet.tool
        if (!isHost) {
          if (!perms.enabled) return { applied: false, hostId }
          if (isBrushTool(tool)) {
            if (!perms.allowDraw) return { applied: false, hostId }
            if (ANIMATED_TEXTURES.has(tool) && !perms.allowTextures) {
              tool = 'pen'
            }
          } else if (isShapeTool(tool)) {
            if (!perms.allowShapes) return { applied: false, hostId }
          } else {
            return { applied: false, hostId }
          }
        }

        const map = this.getOrCreateHostMap(hostId)
        // An ID belongs to whoever used it first.
        const taken = map.get(packet.id)
        if (taken && taken.authorId !== senderId) return { applied: false, hostId }
        if (taken) this.remove(hostId, map, packet.id)
        this.makeRoom(hostId, map, senderId, now)
        const px = round4(packet.p[0])
        const py = round4(packet.p[1])
        const ttlMs = effectiveTtlForSender(packet.ttl, perms, isHost)
        const base: AudienceItemBase = {
          id: packet.id,
          hostId,
          authorId: senderId,
          authorName: sanitizeAuthorName(packet.n),
          color: sanitizeAudienceColor(packet.c),
          width: clampWidth(packet.w),
          startedAt: now,
          finishedAt: null,
          ttlMs,
          seed: sanitizeSeed(packet.seed),
        }

        const item: AudienceItem = isBrushTool(tool)
          ? {
              ...base,
              kind: 'stroke',
              tool,
              points: [[px, py]],
            }
          : {
              ...base,
              kind: 'shape',
              tool,
              x1: px,
              y1: py,
              x2: px,
              y2: py,
            }

        map.set(packet.id, item)
        this.lastActivity.set(this.activityKey(hostId, packet.id), now)
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'p': {
        if (!isHost && (!perms.enabled || !perms.allowDraw)) {
          return { applied: false, hostId }
        }
        const map = this.itemsByHost.get(hostId)
        const existing = map?.get(packet.id)
        if (
          !existing ||
          existing.kind !== 'stroke' ||
          existing.authorId !== senderId ||
          existing.finishedAt !== null
        ) {
          return { applied: false, hostId }
        }
        if (map) this.addPoints(hostId, map, existing, packet.pts)
        this.lastActivity.set(this.activityKey(hostId, packet.id), now)
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'u': {
        if (!isHost && (!perms.enabled || !perms.allowShapes)) {
          return { applied: false, hostId }
        }
        const map = this.itemsByHost.get(hostId)
        const existing = map?.get(packet.id)
        if (
          !existing ||
          existing.kind !== 'shape' ||
          existing.authorId !== senderId ||
          existing.finishedAt !== null
        ) {
          return { applied: false, hostId }
        }
        existing.x2 = round4(packet.x2)
        existing.y2 = round4(packet.y2)
        this.lastActivity.set(this.activityKey(hostId, packet.id), now)
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'e': {
        const map = this.itemsByHost.get(hostId)
        const existing = map?.get(packet.id)
        if (!existing || existing.authorId !== senderId || existing.finishedAt !== null) {
          return { applied: false, hostId }
        }
        if (existing.kind === 'stroke' && packet.pts && packet.pts.length >= 2) {
          if (map) this.addPoints(hostId, map, existing, packet.pts)
        } else if (existing.kind === 'shape' && packet.x2 !== undefined && packet.y2 !== undefined) {
          existing.x2 = round4(packet.x2)
          existing.y2 = round4(packet.y2)
        }
        existing.finishedAt = now
        this.lastActivity.set(this.activityKey(hostId, packet.id), now)
        this.notify(hostId)
        return { applied: true, hostId }
      }
      case 'x': {
        if (!isHost && (!perms.enabled || !perms.allowText)) {
          return { applied: false, hostId }
        }
        const text = sanitizeAudienceText(packet.text)
        const map = this.getOrCreateHostMap(hostId)
        const existing = map.get(packet.id)

        if (existing) {
          if (existing.kind !== 'text' || existing.authorId !== senderId) {
            return { applied: false, hostId }
          }
          if (packet.done && !text) {
            map.delete(packet.id)
            this.lastActivity.delete(this.activityKey(hostId, packet.id))
            this.notify(hostId)
            return { applied: true, hostId }
          }
          existing.text = text
          existing.x = round4(packet.x)
          existing.y = round4(packet.y)
          existing.color = sanitizeAudienceColor(packet.c)
          existing.fontSize = TEXT_SIZE_SET.has(packet.sz) ? packet.sz : existing.fontSize
          existing.textStyle = TEXT_STYLE_SET.has(packet.st) ? packet.st : existing.textStyle
          if (packet.done && existing.finishedAt === null) {
            existing.finishedAt = now
          }
          this.lastActivity.set(this.activityKey(hostId, packet.id), now)
          this.notify(hostId)
          return { applied: true, hostId }
        }

        if (packet.done && !text) {
          return { applied: false, hostId }
        }

        this.makeRoom(hostId, map, senderId, now)
        const ttlMs = effectiveTtlForSender(packet.ttl, perms, isHost)
        const item: AudienceTextItem = {
          id: packet.id,
          hostId,
          authorId: senderId,
          authorName: sanitizeAuthorName(packet.n),
          kind: 'text',
          tool: 'text',
          color: sanitizeAudienceColor(packet.c),
          width: 2,
          x: round4(packet.x),
          y: round4(packet.y),
          text,
          fontSize: TEXT_SIZE_SET.has(packet.sz) ? packet.sz : 'md',
          textStyle: TEXT_STYLE_SET.has(packet.st) ? packet.st : 'pill',
          startedAt: now,
          finishedAt: packet.done ? now : null,
          ttlMs,
          seed: 1,
        }
        map.set(packet.id, item)
        this.lastActivity.set(this.activityKey(hostId, packet.id), now)
        this.notify(hostId)
        return { applied: true, hostId }
      }
    }
  }

  undoLast(hostId: string, authorId: string, now = Date.now()): string | null {
    this.pruneHost(hostId, now)
    const map = this.itemsByHost.get(hostId)
    if (!map || map.size === 0) return null
    let latest: AudienceItem | null = null
    for (const item of map.values()) {
      if (item.authorId !== authorId) continue
      if (!latest || item.startedAt >= latest.startedAt) {
        latest = item
      }
    }
    if (!latest) return null
    map.delete(latest.id)
    this.lastActivity.delete(this.activityKey(hostId, latest.id))
    this.notify(hostId)
    return latest.id
  }

  hitTest(
    hostId: string,
    x: number,
    y: number,
    now = Date.now(),
    radius = 0.026,
    filterAuthorId?: string,
  ): AudienceItem | null {
    this.pruneHost(hostId, now)
    const map = this.itemsByHost.get(hostId)
    if (!map || map.size === 0) return null
    const items = Array.from(map.values())
    const nx = clamp01(x)
    const ny = clamp01(y)

    for (let idx = items.length - 1; idx >= 0; idx--) {
      const item = items[idx]
      if (filterAuthorId && item.authorId !== filterAuthorId) continue
      const hitR = radius + item.width * 0.004

      if (item.kind === 'stroke') {
        const pts = item.points
        if (pts.length === 0) continue
        if (pts.length === 1) {
          if (Math.hypot(nx - pts[0][0], ny - pts[0][1]) <= hitR) return item
          continue
        }
        for (let i = 1; i < pts.length; i++) {
          if (pointToSegmentDist(nx, ny, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= hitR) {
            return item
          }
        }
      } else if (item.kind === 'shape') {
        if (item.tool === 'line' || item.tool === 'arrow') {
          if (pointToSegmentDist(nx, ny, item.x1, item.y1, item.x2, item.y2) <= hitR) {
            return item
          }
        } else if (item.tool === 'rect') {
          const minX = Math.min(item.x1, item.x2)
          const maxX = Math.max(item.x1, item.x2)
          const minY = Math.min(item.y1, item.y2)
          const maxY = Math.max(item.y1, item.y2)
          const nearTop = pointToSegmentDist(nx, ny, minX, minY, maxX, minY) <= hitR
          const nearBottom = pointToSegmentDist(nx, ny, minX, maxY, maxX, maxY) <= hitR
          const nearLeft = pointToSegmentDist(nx, ny, minX, minY, minX, maxY) <= hitR
          const nearRight = pointToSegmentDist(nx, ny, maxX, minY, maxX, maxY) <= hitR
          if (nearTop || nearBottom || nearLeft || nearRight) return item
        } else if (item.tool === 'ellipse') {
          const cx = (item.x1 + item.x2) / 2
          const cy = (item.y1 + item.y2) / 2
          const rx = Math.abs(item.x2 - item.x1) / 2
          const ry = Math.abs(item.y2 - item.y1) / 2
          if (rx < hitR || ry < hitR) {
            if (Math.hypot(nx - cx, ny - cy) <= Math.max(rx, ry) + hitR) return item
          } else {
            const normDist = Math.hypot((nx - cx) / rx, (ny - cy) / ry)
            const approxEdgeDist = Math.abs(normDist - 1) * Math.min(rx, ry)
            if (approxEdgeDist <= hitR) return item
          }
        }
      } else if (item.kind === 'text') {
        const charW = item.fontSize === 'lg' ? 0.014 : item.fontSize === 'sm' ? 0.009 : 0.011
        const boxW = Math.min(0.65, Math.max(0.06, item.text.length * charW + 0.04))
        const boxH = item.fontSize === 'lg' ? 0.065 : item.fontSize === 'sm' ? 0.044 : 0.054
        const left = Math.min(item.x, Math.max(0.01, 1 - boxW - 0.01))
        const top = Math.min(item.y, Math.max(0.01, 1 - boxH - 0.01))
        if (
          nx >= left - radius &&
          nx <= left + boxW + radius &&
          ny >= top - radius &&
          ny <= top + boxH + radius
        ) {
          return item
        }
      }
    }
    return null
  }

  clearHost(hostId: string): void {
    const map = this.itemsByHost.get(hostId)
    if (map) {
      for (const id of map.keys()) {
        this.lastActivity.delete(this.activityKey(hostId, id))
      }
      map.clear()
      this.itemsByHost.delete(hostId)
      this.notify(hostId)
    }
  }

  reset(): void {
    this.itemsByHost.clear()
    this.permsByHost.clear()
    this.lastActivity.clear()
  }
}

export function computeVideoRect(
  containerW: number,
  containerH: number,
  videoW: number,
  videoH: number,
): VideoRect {
  if (!Number.isFinite(containerW) || !Number.isFinite(containerH) || containerW <= 0 || containerH <= 0) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  if (!Number.isFinite(videoW) || !Number.isFinite(videoH) || videoW <= 0 || videoH <= 0) {
    return { x: 0, y: 0, width: containerW, height: containerH }
  }
  const containerAspect = containerW / containerH
  const videoAspect = videoW / videoH
  if (videoAspect > containerAspect) {
    const width = containerW
    const height = containerW / videoAspect
    return { x: 0, y: (containerH - height) / 2, width, height }
  }
  const height = containerH
  const width = containerH * videoAspect
  return { x: (containerW - width) / 2, y: 0, width, height }
}

export function computeItemAlpha(item: AudienceItem, now: number): number {
  if (item.finishedAt === null) return 1
  if (item.ttlMs <= 0) return 1
  const elapsed = now - item.finishedAt
  if (elapsed <= 0) return 1
  if (elapsed >= item.ttlMs) return 0
  const fadeWindow = Math.min(AUDIENCE_FADE_MS, item.ttlMs * 0.5)
  const fadeStart = item.ttlMs - fadeWindow
  if (elapsed <= fadeStart) return 1
  const progress = Math.max(0, Math.min(1, (elapsed - fadeStart) / fadeWindow))
  // Smooth cubic ease-out curve.
  return 1 - progress * progress * (3 - 2 * progress)
}

// Fast deterministic [0, 1) hash for consistent sparkle/chalk placement across frames and peers.
function hash01(seed: number, idx: number): number {
  let h = (Math.imul(seed ^ 0x9e3779b1, 0x85ebca6b) ^ Math.imul(idx + 1, 0xc2b2ae35)) | 0
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = h ^ (h >>> 12)
  return (h >>> 0) / 4294967296
}

function drawRoundedRectPath(ctx: Canvas2DLike, x: number, y: number, w: number, h: number, r: number): void {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2))
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, rad)
    return
  }
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawStar4(ctx: Canvas2DLike, cx: number, cy: number, outerR: number): void {
  const innerR = outerR * 0.28
  ctx.beginPath()
  ctx.moveTo(cx, cy - outerR)
  ctx.lineTo(cx + innerR, cy - innerR)
  ctx.lineTo(cx + outerR, cy)
  ctx.lineTo(cx + innerR, cy + innerR)
  ctx.lineTo(cx, cy + outerR)
  ctx.lineTo(cx - innerR, cy + innerR)
  ctx.lineTo(cx - outerR, cy)
  ctx.lineTo(cx - innerR, cy - innerR)
  ctx.closePath()
  ctx.fill()
}

function traceSmoothPoints(ctx: Canvas2DLike, pts: Array<[number, number]>): void {
  ctx.beginPath()
  if (pts.length === 0) return
  if (pts.length === 1) {
    ctx.moveTo(pts[0][0], pts[0][1])
    ctx.lineTo(pts[0][0] + 0.01, pts[0][1] + 0.01)
    return
  }
  ctx.moveTo(pts[0][0], pts[0][1])
  if (pts.length === 2) {
    ctx.lineTo(pts[1][0], pts[1][1])
    return
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2
    const my = (pts[i][1] + pts[i + 1][1]) / 2
    ctx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my)
  }
  const last = pts[pts.length - 1]
  ctx.lineTo(last[0], last[1])
}

function strokeLength(pts: ReadonlyArray<readonly [number, number]>): number {
  let length = 0
  for (let i = 1; i < pts.length; i++)
    length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])
  return length
}

const MAX_STARS = 160
const MAX_RAINBOW_PARTS = 200
const MAX_CHALK_STEPS = 600

// A glow costs as much as the rectangle around it. One over the whole picture counts like 40 small ones.
function glowWork(pts: readonly AudiencePoint[], from: number, to: number): number {
  let [left, top] = pts[from]
  let [right, bottom] = pts[from]
  for (let i = from + 1; i <= to; i++) {
    left = Math.min(left, pts[i][0])
    right = Math.max(right, pts[i][0])
    top = Math.min(top, pts[i][1])
    bottom = Math.max(bottom, pts[i][1])
  }
  return 1 + 39 * (right - left) * (bottom - top)
}

// What the effects of a stroke cost in every frame. The renderer limits its parts in the same way.
function strokeWork(item: AudienceStrokeItem): number {
  const pts = item.points
  const last = pts.length - 1
  switch (item.tool) {
    case 'sparkle':
      return glowWork(pts, 0, last) + 2 * Math.min(MAX_STARS, strokeLength(pts) * 60)
    case 'rainbow': {
      const group = Math.max(1, Math.ceil(last / MAX_RAINBOW_PARTS))
      let work = 1
      for (let from = 0; from < last; from += group) work += glowWork(pts, from, Math.min(last, from + group))
      return work
    }
    case 'chalk':
      return Math.min(MAX_CHALK_STEPS, pts.length + strokeLength(pts) * 400) / 4
    case 'plasma':
      return 30 + 3 * glowWork(pts, 0, last)
    case 'neon':
      return 3 * glowWork(pts, 0, last)
    default:
      return 0
  }
}

function renderStrokeItem(
  ctx: Canvas2DLike,
  item: AudienceStrokeItem,
  width: number,
  height: number,
  scale: number,
  alpha: number,
  now: number,
  reducedMotion: boolean,
): [number, number] {
  const rawPts = item.points
  if (!rawPts || rawPts.length === 0) return [0, 0]
  const pts: Array<[number, number]> = rawPts.map(([nx, ny]) => [nx * width, ny * height])
  const pxW = Math.max(1.2, (1.1 + (item.width - 1) * 3.0) * scale)
  const tip = pts[pts.length - 1]

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  switch (item.tool) {
    case 'pen': {
      // Clean solid pen line with no glow or neon effect.
      traceSmoothPoints(ctx, pts)
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.globalAlpha = alpha
      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW
      ctx.stroke()
      break
    }

    case 'neon': {
      const pulse = reducedMotion ? 1 : 0.88 + 0.16 * Math.sin(now * 0.008 + (item.seed % 97))
      traceSmoothPoints(ctx, pts)
      ctx.strokeStyle = item.color
      ctx.shadowColor = item.color
      ctx.shadowBlur = 18 * scale * pulse
      ctx.lineWidth = pxW * 2.8
      ctx.globalAlpha = alpha * 0.22 * pulse
      ctx.stroke()

      ctx.shadowBlur = 10 * scale * pulse
      ctx.lineWidth = pxW * 1.45
      ctx.globalAlpha = alpha * 0.68
      ctx.stroke()

      ctx.shadowBlur = 3 * scale
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(1.2, pxW * 0.44)
      ctx.globalAlpha = alpha * 0.95
      ctx.stroke()
      break
    }

    case 'sparkle': {
      // Soft luminous base stroke + deterministic twinkling 4-point star sparkles along arc length.
      traceSmoothPoints(ctx, pts)
      ctx.strokeStyle = item.color
      ctx.shadowColor = item.color
      ctx.shadowBlur = 10 * scale
      ctx.lineWidth = pxW * 1.3
      ctx.globalAlpha = alpha * 0.78
      ctx.stroke()

      ctx.shadowBlur = 0
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = Math.max(1, pxW * 0.36)
      ctx.globalAlpha = alpha * 0.65
      ctx.stroke()

      const spacing = Math.max(14 * scale, pxW * 2.8, strokeLength(pts) / MAX_STARS)
      let acc = 0
      let starIndex = 0
      const emitStar = (sx: number, sy: number, idx: number) => {
        const angle = hash01(item.seed, idx * 3) * Math.PI * 2
        const dist = (0.35 + hash01(item.seed, idx * 3 + 1) * 1.15) * (pxW * 1.45 + 4 * scale)
        const phase = hash01(item.seed, idx * 3 + 2) * Math.PI * 2
        const drift = reducedMotion ? 0 : Math.sin(now * 0.0045 + phase) * 3.2 * scale
        const twinkle = reducedMotion
          ? 0.85
          : 0.28 + 0.72 * Math.pow(0.5 + 0.5 * Math.sin(now * 0.0095 + phase), 2)
        const ox = sx + Math.cos(angle) * dist + drift * 0.5
        const oy = sy + Math.sin(angle) * dist - Math.abs(drift) * 0.6
        const starR = (2.8 + hash01(item.seed, idx * 5 + 7) * 4.2) * scale * (0.65 + 0.5 * twinkle)

        ctx.save()
        ctx.globalAlpha = alpha * twinkle
        ctx.fillStyle = idx % 3 === 0 ? '#ffffff' : item.color
        ctx.shadowColor = item.color
        ctx.shadowBlur = 7 * scale
        drawStar4(ctx, ox, oy, starR)
        ctx.fillStyle = '#ffffff'
        ctx.shadowBlur = 0
        drawStar4(ctx, ox, oy, starR * 0.45)
        ctx.restore()
      }

      emitStar(pts[0][0], pts[0][1], starIndex++)
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0]
        const dy = pts[i][1] - pts[i - 1][1]
        const segLen = Math.hypot(dx, dy)
        if (segLen < 0.5) continue
        let cursor = spacing - acc
        while (cursor <= segLen) {
          const ratio = cursor / segLen
          emitStar(pts[i - 1][0] + dx * ratio, pts[i - 1][1] + dy * ratio, starIndex++)
          cursor += spacing
        }
        acc = (acc + segLen) % spacing
      }
      break
    }

    case 'plasma': {
      // Energized electric beam with traveling wave shimmer and ember sparks.
      const phase = reducedMotion ? 0 : now * 0.018 + (item.seed % 64)
      const amp = Math.max(2.2, pxW * 0.68)

      // Outer plasma halo on smooth path
      traceSmoothPoints(ctx, pts)
      ctx.strokeStyle = item.color
      ctx.shadowColor = item.color
      ctx.shadowBlur = 16 * scale
      ctx.lineWidth = pxW * 2.45
      ctx.globalAlpha = alpha * 0.25
      ctx.stroke()

      // Build wave-displaced primary + counter-phase filaments
      const waveA: Array<[number, number]> = []
      const waveB: Array<[number, number]> = []
      for (let i = 0; i < pts.length; i++) {
        const prev = pts[Math.max(0, i - 1)]
        const next = pts[Math.min(pts.length - 1, i + 1)]
        const tx = next[0] - prev[0]
        const ty = next[1] - prev[1]
        const len = Math.hypot(tx, ty) || 1
        const nx = -ty / len
        const ny = tx / len
        const taper = i === 0 || i === pts.length - 1 ? 0 : 1
        const dispA = Math.sin(i * 0.6 - phase) * amp * taper
        const dispB = Math.sin(i * 0.95 + phase * 1.25 + 1.4) * amp * 0.65 * taper
        waveA.push([pts[i][0] + nx * dispA, pts[i][1] + ny * dispA])
        waveB.push([pts[i][0] + nx * dispB, pts[i][1] + ny * dispB])
      }

      traceSmoothPoints(ctx, waveA)
      ctx.strokeStyle = item.color
      ctx.shadowColor = item.color
      ctx.shadowBlur = 10 * scale
      ctx.lineWidth = pxW * 1.15
      ctx.globalAlpha = alpha * 0.92
      ctx.stroke()

      traceSmoothPoints(ctx, waveB)
      ctx.strokeStyle = '#ffffff'
      ctx.shadowBlur = 6 * scale
      ctx.lineWidth = Math.max(1.1, pxW * 0.42)
      ctx.globalAlpha = alpha * 0.88
      ctx.stroke()

      // Energized traveling ember sparks
      const sparkStep = Math.max(3, Math.floor(pts.length / 18))
      ctx.shadowColor = item.color
      ctx.shadowBlur = 6 * scale
      for (let i = 0; i < pts.length; i += sparkStep) {
        const h1 = hash01(item.seed, i * 7 + 1)
        const h2 = hash01(item.seed, i * 7 + 2)
        const flick = reducedMotion
          ? 0.75
          : 0.35 + 0.65 * Math.abs(Math.sin(now * 0.015 + i * 0.8 + h1 * 6.28))
        const sx = pts[i][0] + (h1 - 0.5) * pxW * 3.4
        const sy = pts[i][1] + (h2 - 0.5) * pxW * 3.4
        ctx.globalAlpha = alpha * flick * 0.9
        ctx.fillStyle = i % 2 === 0 ? '#ffffff' : item.color
        ctx.beginPath()
        ctx.arc(sx, sy, Math.max(1.2, (1.1 + h2 * 1.5) * scale), 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }

    case 'rainbow': {
      // Flowing animated HSL chromatic stroke along path length.
      const hueShift = reducedMotion ? 0 : now * 0.14
      const baseHue = item.seed % 360
      if (pts.length === 1) {
        const hue = (((baseHue - hueShift) % 360) + 360) % 360
        ctx.fillStyle = `hsl(${hue.toFixed(1)}, 95%, 64%)`
        ctx.shadowColor = ctx.fillStyle
        ctx.shadowBlur = 10 * scale
        ctx.globalAlpha = alpha
        ctx.beginPath()
        ctx.arc(pts[0][0], pts[0][1], pxW * 0.65, 0, Math.PI * 2)
        ctx.fill()
      } else {
        let dist = 0
        // Very long strokes change their color every few points only.
        const group = Math.ceil((pts.length - 1) / MAX_RAINBOW_PARTS)
        for (let from = 0; from < pts.length - 1; from += group) {
          const part = pts.slice(from, from + group + 1)
          const seg = strokeLength(part)
          const hue = (((baseHue + dist * 0.55 - hueShift) % 360) + 360) % 360
          const color = `hsl(${hue.toFixed(1)}, 95%, 64%)`
          const core = `hsl(${hue.toFixed(1)}, 100%, 88%)`

          ctx.beginPath()
          ctx.moveTo(part[0][0], part[0][1])
          for (let i = 1; i < part.length; i++) ctx.lineTo(part[i][0], part[i][1])
          ctx.strokeStyle = color
          ctx.shadowColor = color
          ctx.shadowBlur = 9 * scale
          ctx.lineWidth = pxW * 1.35
          ctx.globalAlpha = alpha * 0.92
          ctx.stroke()

          ctx.shadowBlur = 0
          ctx.strokeStyle = core
          ctx.lineWidth = Math.max(1, pxW * 0.36)
          ctx.globalAlpha = alpha * 0.62
          ctx.stroke()

          dist += seg
        }
      }
      break
    }

    case 'highlighter': {
      // Wide semi-transparent chisel stroke that preserves underlying video visibility.
      traceSmoothPoints(ctx, pts)
      ctx.lineCap = 'butt'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW * 2.85
      ctx.globalAlpha = alpha * 0.36
      ctx.stroke()
      break
    }

    case 'chalk': {
      // Tactile multi-grain chalk/charcoal strokes seeded deterministically per segment.
      traceSmoothPoints(ctx, pts)
      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW * 1.05
      ctx.globalAlpha = alpha * 0.35
      ctx.stroke()

      const stepPx = Math.max(2.4 * scale, pxW * 0.42, strokeLength(pts) / MAX_CHALK_STEPS)
      const spread = pxW * 0.78
      ctx.fillStyle = item.color
      let grainIdx = 0

      const scatterAt = (cx: number, cy: number) => {
        for (let g = 0; g < 5; g++) {
          const rx = (hash01(item.seed, grainIdx * 3) - 0.5) * 2 * spread
          const ry = (hash01(item.seed, grainIdx * 3 + 1) - 0.5) * 2 * spread
          const r = (0.7 + hash01(item.seed, grainIdx * 3 + 2) * 1.35) * scale * (0.65 + item.width * 0.14)
          const ga = 0.28 + hash01(item.seed, grainIdx * 5 + 9) * 0.58
          ctx.globalAlpha = alpha * ga
          ctx.fillRect(cx + rx - r * 0.5, cy + ry - r * 0.5, r * 1.25, r * 1.1)
          grainIdx++
        }
      }

      scatterAt(pts[0][0], pts[0][1])
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i][0] - pts[i - 1][0]
        const dy = pts[i][1] - pts[i - 1][1]
        const len = Math.hypot(dx, dy)
        const steps = Math.max(1, Math.min(28, Math.ceil(len / stepPx)))
        for (let s = 1; s <= steps; s++) {
          const ratio = s / steps
          scatterAt(pts[i - 1][0] + dx * ratio, pts[i - 1][1] + dy * ratio)
        }
      }
      break
    }
  }

  ctx.restore()
  return tip
}

function renderShapeItem(
  ctx: Canvas2DLike,
  item: AudienceShapeItem,
  width: number,
  height: number,
  scale: number,
  alpha: number,
): [number, number] {
  const x1 = item.x1 * width
  const y1 = item.y1 * height
  const x2 = item.x2 * width
  const y2 = item.y2 * height
  const pxW = Math.max(1.4, (1.1 + (item.width - 1) * 3.0) * scale)

  ctx.save()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0

  switch (item.tool) {
    case 'line': {
      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(x2, y2)
      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW
      ctx.globalAlpha = alpha
      ctx.stroke()
      break
    }

    case 'arrow': {
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy)
      const angle = Math.atan2(dy, dx)
      const headLen = Math.min(len * 0.48, Math.max(13 * scale, pxW * 3.8))
      const wingAngle = Math.PI / 6.2
      const shaftEndX = len > headLen * 0.7 ? x2 - Math.cos(angle) * headLen * 0.65 : x1
      const shaftEndY = len > headLen * 0.7 ? y2 - Math.sin(angle) * headLen * 0.65 : y1

      ctx.beginPath()
      ctx.moveTo(x1, y1)
      ctx.lineTo(shaftEndX, shaftEndY)
      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW
      ctx.globalAlpha = alpha
      ctx.stroke()

      // Crisp filled geometric arrowhead
      if (len >= 2) {
        const leftX = x2 - headLen * Math.cos(angle - wingAngle)
        const leftY = y2 - headLen * Math.sin(angle - wingAngle)
        const rightX = x2 - headLen * Math.cos(angle + wingAngle)
        const rightY = y2 - headLen * Math.sin(angle + wingAngle)
        const notchX = x2 - headLen * 0.72 * Math.cos(angle)
        const notchY = y2 - headLen * 0.72 * Math.sin(angle)

        ctx.beginPath()
        ctx.moveTo(x2, y2)
        ctx.lineTo(leftX, leftY)
        ctx.lineTo(notchX, notchY)
        ctx.lineTo(rightX, rightY)
        ctx.closePath()
        ctx.fillStyle = item.color
        ctx.fill()
      }
      break
    }

    case 'rect': {
      const rx = Math.min(x1, x2)
      const ry = Math.min(y1, y2)
      const rw = Math.abs(x2 - x1)
      const rh = Math.abs(y2 - y1)
      const corner = Math.min(10 * scale, rw * 0.22, rh * 0.22)

      drawRoundedRectPath(ctx, rx, ry, rw, rh, corner)
      ctx.fillStyle = item.color
      ctx.globalAlpha = alpha * 0.1
      ctx.fill()

      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW
      ctx.globalAlpha = alpha
      ctx.stroke()
      break
    }

    case 'ellipse': {
      const cx = (x1 + x2) / 2
      const cy = (y1 + y2) / 2
      const rx = Math.max(0.5, Math.abs(x2 - x1) / 2)
      const ry = Math.max(0.5, Math.abs(y2 - y1) / 2)

      ctx.beginPath()
      if (typeof ctx.ellipse === 'function') {
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      } else {
        ctx.arc(cx, cy, (rx + ry) / 2, 0, Math.PI * 2)
      }
      ctx.fillStyle = item.color
      ctx.globalAlpha = alpha * 0.08
      ctx.fill()

      ctx.strokeStyle = item.color
      ctx.lineWidth = pxW
      ctx.globalAlpha = alpha
      ctx.stroke()
      break
    }
  }

  ctx.restore()
  return [x2, y2]
}

function renderTextItem(
  ctx: Canvas2DLike,
  item: AudienceTextItem,
  width: number,
  height: number,
  scale: number,
  alpha: number,
  now: number,
  reducedMotion: boolean,
): [number, number] {
  const showCaret = item.finishedAt === null && (reducedMotion || Math.floor(now / 450) % 2 === 0)
  const display = item.text + (showCaret ? '|' : '')
  if (!display) return [item.x * width, item.y * height]

  const basePx = item.fontSize === 'lg' ? 24 : item.fontSize === 'sm' ? 14 : 18
  const fontPx = Math.max(11, Math.round(basePx * scale))
  const padX = Math.round(12 * scale)
  const padY = Math.round(7 * scale)
  const margin = Math.round(10 * scale)

  const isRtl = RTL_RE.test(item.text)
  ctx.save()
  ctx.font = `650 ${fontPx}px 'Inter Variable', 'Rubik Variable', system-ui, sans-serif`
  ctx.direction = isRtl ? 'rtl' : 'ltr'
  ctx.textBaseline = 'middle'
  ctx.textAlign = isRtl ? 'right' : 'left'

  const measured = ctx.measureText(display)?.width
  const textW = Number.isFinite(measured) && measured > 0 ? measured : display.length * fontPx * 0.56
  const boxW = textW + padX * 2 + (item.textStyle === 'pill' ? 6 * scale : 0)
  const boxH = fontPx + padY * 2

  const x = Math.max(margin, Math.min(width - boxW - margin, item.x * width))
  const y = Math.max(margin + 22 * scale, Math.min(height - boxH - margin, item.y * height))

  if (item.textStyle === 'pill') {
    const r = Math.min(11 * scale, boxH / 2)
    drawRoundedRectPath(ctx, x, y, boxW, boxH, r)
    ctx.globalAlpha = alpha * 0.9
    ctx.fillStyle = 'rgba(16, 17, 20, 0.88)'
    ctx.fill()

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)'
    ctx.lineWidth = Math.max(1, scale)
    ctx.stroke()

    // Colored accent bar inside left edge of glass capsule
    const barW = Math.max(3, 3.5 * scale)
    const barH = Math.max(8, boxH - 10 * scale)
    drawRoundedRectPath(ctx, x + 5 * scale, y + (boxH - barH) / 2, barW, barH, barW / 2)
    ctx.globalAlpha = alpha
    ctx.fillStyle = item.color
    ctx.fill()

    ctx.fillStyle = '#f5f6f9'
    const tx = isRtl ? x + boxW - padX : x + padX + 5 * scale
    ctx.fillText(display, tx, y + boxH / 2 + 0.5 * scale)
  } else {
    // Neon style: dark readability outline halo + glowing colored neon text
    const tx = isRtl ? x + boxW - padX * 0.4 : x + padX * 0.4
    const ty = y + boxH / 2
    ctx.globalAlpha = alpha * 0.92
    if (typeof ctx.strokeText === 'function') {
      ctx.strokeStyle = 'rgba(10, 11, 15, 0.88)'
      ctx.lineWidth = Math.max(3, 4.4 * scale)
      ctx.lineJoin = 'round'
      ctx.strokeText(display, tx, ty)
    }

    ctx.globalAlpha = alpha
    ctx.fillStyle = item.color
    ctx.shadowColor = item.color
    ctx.shadowBlur = 14 * scale
    ctx.fillText(display, tx, ty)

    ctx.shadowBlur = 4 * scale
    ctx.fillStyle = '#ffffff'
    ctx.globalAlpha = alpha * 0.35
    ctx.fillText(display, tx, ty)
  }

  ctx.restore()
  // Anchor author pill cleanly above top-left of the text box
  return [x, y - 24 * scale]
}

function renderAuthorPill(
  ctx: Canvas2DLike,
  authorName: string,
  color: string,
  anchorX: number,
  anchorY: number,
  canvasW: number,
  canvasH: number,
  scale: number,
  alpha: number,
  isTextAnchor: boolean,
): void {
  const label = sanitizeAuthorName(authorName)
  const fontPx = Math.max(10, Math.round(11 * scale))
  const dotR = Math.max(2.6, 3 * scale)
  const padX = Math.max(6, 7.5 * scale)
  const gap = Math.max(4.5, 5.5 * scale)
  const pillH = Math.max(18, Math.round(20 * scale))
  const margin = Math.max(6, 8 * scale)

  ctx.save()
  ctx.font = `600 ${fontPx}px 'Inter Variable', 'Rubik Variable', system-ui, sans-serif`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  const measured = ctx.measureText(label)?.width
  const textW = Number.isFinite(measured) && measured > 0 ? measured : label.length * fontPx * 0.56
  const pillW = padX * 2 + dotR * 2 + gap + textW

  const rawX = isTextAnchor ? anchorX : anchorX + 10 * scale
  const rawY = isTextAnchor ? anchorY : anchorY + 10 * scale
  const px = Math.max(margin, Math.min(canvasW - pillW - margin, rawX))
  const py = Math.max(margin, Math.min(canvasH - pillH - margin, rawY))

  drawRoundedRectPath(ctx, px, py, pillW, pillH, pillH / 2)
  ctx.globalAlpha = alpha * 0.94
  ctx.fillStyle = 'rgba(16, 17, 20, 0.86)'
  ctx.fill()

  ctx.globalAlpha = alpha * 0.52
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1, 1.15 * scale)
  ctx.stroke()

  ctx.globalAlpha = alpha
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.arc(px + padX + dotR, py + pillH / 2, dotR, 0, Math.PI * 2)
  ctx.fill()

  ctx.fillStyle = '#f2f3f6'
  ctx.fillText(label, px + padX + dotR * 2 + gap, py + pillH / 2 + 0.5 * scale)
  ctx.restore()
}

export function renderAudienceFrame(
  ctx: Canvas2DLike,
  width: number,
  height: number,
  items: readonly AudienceItem[],
  now = Date.now(),
  opts: RenderAudienceOptions = {},
): void {
  if (width <= 0 || height <= 0) return
  const clear = opts.clear ?? true
  const showAuthorLabels = opts.showAuthorLabels ?? true
  const reducedMotion = opts.reducedMotion ?? false

  if (clear) {
    ctx.clearRect(0, 0, width, height)
  }
  if (!items || items.length === 0) return

  const scale = Math.max(0.55, Math.min(width, height) / 720)

  let work = 0
  for (const item of items) {
    const alpha = computeItemAlpha(item, now)
    if (alpha <= 0.005) continue

    let anchor: [number, number]
    let isText = false
    if (item.kind === 'stroke') {
      work += strokeWork(item)
      const shown = work > AUDIENCE_FRAME_WORK ? { ...item, tool: 'pen' as const } : item
      anchor = renderStrokeItem(ctx, shown, width, height, scale, alpha, now, reducedMotion)
    } else if (item.kind === 'shape') {
      anchor = renderShapeItem(ctx, item, width, height, scale, alpha)
    } else {
      isText = true
      anchor = renderTextItem(ctx, item, width, height, scale, alpha, now, reducedMotion)
    }

    if (showAuthorLabels) {
      renderAuthorPill(
        ctx,
        item.authorName,
        item.color,
        anchor[0],
        anchor[1],
        width,
        height,
        scale,
        alpha,
        isText,
      )
    }
  }
}
