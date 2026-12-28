import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AUDIENCE_MAX_TEXT_LENGTH,
  clamp01,
  computeVideoRect,
  createAudienceItemId,
  isBrushTool,
  isShapeTool,
  randomAudienceSeed,
  renderAudienceFrame,
  resolveEffectiveTool,
  round4,
  type AudienceItem,
  type AudiencePacket,
  type AudiencePermissions,
  type AudienceStore,
  type AudienceTool,
  type TextSize,
  type TextStyle,
  type VideoRect,
} from './audienceTools'
import './audienceTools.css'

export type AudienceCanvasProps = {
  hostId: string
  isHost: boolean
  selfId: string
  selfName: string
  store: AudienceStore
  permissions: AudiencePermissions
  active: boolean
  tool: AudienceTool
  color: string
  width: number
  textStyle: TextStyle
  textSize: TextSize
  videoRef?: React.RefObject<HTMLVideoElement | null>
  onSendPacket: (packet: AudiencePacket) => void
  onSnapshot?: (items: AudienceItem[]) => void
  reducedMotion?: boolean
  className?: string
}

type ActiveStrokeSession = {
  kind: 'stroke'
  id: string
  hostId: string
  pointerId: number
  lastX: number
  lastY: number
  pendingPts: number[]
  lastFlushAt: number
  flushTimer: ReturnType<typeof setTimeout> | null
}

type ActiveShapeSession = {
  kind: 'shape'
  id: string
  hostId: string
  pointerId: number
  lastX: number
  lastY: number
  lastSendAt: number
  sendTimer: ReturnType<typeof setTimeout> | null
}

type ActiveEraserSession = {
  kind: 'eraser'
  hostId: string
  pointerId: number
  erasedIds: Set<string>
}

type ActivePointerSession = ActiveStrokeSession | ActiveShapeSession | ActiveEraserSession

type TextDraft = {
  id: string
  hostId: string
  x: number
  y: number
  text: string
  color: string
  textStyle: TextStyle
  textSize: TextSize
  ttlMs: number
  sentAny: boolean
}

const STROKE_FLUSH_MS = 28
const SHAPE_SEND_MS = 35
const TEXT_SEND_MS = 45
const SNAPSHOT_INTERVAL_MS = 33
const MIN_STROKE_DELTA = 0.0022
const ERASER_HIT_RADIUS = 0.028

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function AudienceCanvas({
  hostId,
  isHost,
  selfId,
  selfName,
  store,
  permissions,
  active,
  tool,
  color,
  width,
  textStyle,
  textSize,
  videoRef,
  onSendPacket,
  onSnapshot,
  reducedMotion,
  className,
}: AudienceCanvasProps) {
  const layerRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const textInputRef = useRef<HTMLInputElement | null>(null)
  const [rect, setRect] = useState<VideoRect>({ x: 0, y: 0, width: 0, height: 0 })
  const [textDraft, setTextDraft] = useState<TextDraft | null>(null)
  const [systemReducedMotion, setSystemReducedMotion] = useState(detectReducedMotion)

  const rectRef = useRef<VideoRect>(rect)
  rectRef.current = rect

  const textDraftRef = useRef<TextDraft | null>(textDraft)
  textDraftRef.current = textDraft

  const sessionRef = useRef<ActivePointerSession | null>(null)
  const textSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTextSendRef = useRef(0)

  const rafRef = useRef<number | null>(null)
  const lastSnapshotAtRef = useRef(0)
  const lastSnapshotNonEmptyRef = useRef(false)

  // Keep latest callbacks/props in refs for rAF and async timers without restarting loops.
  const latestRef = useRef({
    hostId,
    isHost,
    selfId,
    selfName,
    permissions,
    onSendPacket,
    onSnapshot,
    reducedMotion: reducedMotion ?? systemReducedMotion,
  })
  latestRef.current = {
    hostId,
    isHost,
    selfId,
    selfName,
    permissions,
    onSendPacket,
    onSnapshot,
    reducedMotion: reducedMotion ?? systemReducedMotion,
  }

  const effectiveTool = useMemo(
    () => resolveEffectiveTool(tool, permissions, isHost),
    [tool, permissions, isHost],
  )
  const canInteract = active && effectiveTool !== null

  useEffect(() => {
    if (
      reducedMotion !== undefined ||
      typeof window === 'undefined' ||
      typeof window.matchMedia !== 'function'
    ) {
      return
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setSystemReducedMotion(mq.matches)
    onChange()
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [reducedMotion])

  const measureRect = useCallback(() => {
    const layer = layerRef.current
    if (!layer) return
    const bounds = layer.getBoundingClientRect()
    const video = videoRef?.current
    const videoW = video?.videoWidth || 0
    const videoH = video?.videoHeight || 0
    const next = computeVideoRect(bounds.width, bounds.height, videoW, videoH)
    setRect((prev) =>
      Math.abs(prev.x - next.x) < 0.5 &&
      Math.abs(prev.y - next.y) < 0.5 &&
      Math.abs(prev.width - next.width) < 0.5 &&
      Math.abs(prev.height - next.height) < 0.5
        ? prev
        : next,
    )
  }, [videoRef])

  // Track container and video intrinsic dimension changes so annotations map 1:1 to video pixels.
  useEffect(() => {
    measureRect()
    const layer = layerRef.current
    const video = videoRef?.current
    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => measureRect())
      if (layer) ro.observe(layer)
      if (video) ro.observe(video)
    }
    if (video) {
      video.addEventListener('loadedmetadata', measureRect)
      video.addEventListener('resize', measureRect)
      video.addEventListener('playing', measureRect)
    }
    // Check once shortly after mount in case LiveKit attaches the video stream asynchronously.
    const lateCheck = setTimeout(measureRect, 250)
    return () => {
      clearTimeout(lateCheck)
      ro?.disconnect()
      if (video) {
        video.removeEventListener('loadedmetadata', measureRect)
        video.removeEventListener('resize', measureRect)
        video.removeEventListener('playing', measureRect)
      }
    }
  }, [measureRect, videoRef, hostId])

  const renderOnce = useCallback(
    (now: number): boolean => {
      const canvas = canvasRef.current
      const { width: w, height: h } = rectRef.current
      const {
        hostId: curHost,
        isHost: hostFlag,
        onSnapshot: snapshotCb,
        reducedMotion: rm,
      } = latestRef.current
      const items = store.getActiveItems(curHost, now)

      if (canvas && w > 0 && h > 0) {
        const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1))
        const targetW = Math.max(1, Math.round(w * dpr))
        const targetH = Math.max(1, Math.round(h * dpr))
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW
          canvas.height = targetH
        }
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
          const draftId = textDraftRef.current?.id
          const visibleItems = draftId ? items.filter((item) => item.id !== draftId) : items
          renderAudienceFrame(ctx, w, h, visibleItems, now, { reducedMotion: rm })
        }
      }

      if (hostFlag && snapshotCb) {
        if (items.length > 0) {
          if (now - lastSnapshotAtRef.current >= SNAPSHOT_INTERVAL_MS) {
            lastSnapshotAtRef.current = now
            lastSnapshotNonEmptyRef.current = true
            snapshotCb(items)
          }
        } else if (lastSnapshotNonEmptyRef.current) {
          lastSnapshotAtRef.current = now
          lastSnapshotNonEmptyRef.current = false
          snapshotCb([])
        }
      }

      return items.length > 0
    },
    [store],
  )

  const ensureLoop = useCallback(() => {
    if (rafRef.current !== null) return
    // Drawings can stay on screen for a whole stream. Fast displays skip the frames nobody would notice.
    let drawn = -Infinity
    const tick = (at: number) => {
      rafRef.current = null
      if (at - drawn < 12) {
        rafRef.current = requestAnimationFrame(tick)
        return
      }
      drawn = at
      const hasItems = renderOnce(Date.now())
      if (hasItems) {
        rafRef.current = requestAnimationFrame(tick)
      }
    }
    rafRef.current = requestAnimationFrame(tick)
  }, [renderOnce])

  // Subscribe to store updates: wake up rAF only when items exist -> 0% idle CPU when empty.
  useEffect(() => {
    const unsub = store.subscribe((changedHostId) => {
      if (changedHostId !== latestRef.current.hostId) return
      ensureLoop()
    })
    if (store.hasActiveItems(hostId)) {
      ensureLoop()
    } else {
      renderOnce(Date.now())
    }
    return () => {
      unsub()
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      if (latestRef.current.isHost && lastSnapshotNonEmptyRef.current) {
        lastSnapshotNonEmptyRef.current = false
        latestRef.current.onSnapshot?.([])
      }
    }
  }, [store, hostId, ensureLoop, renderOnce])

  // Re-render cleanly when canvas dimensions change.
  useEffect(() => {
    if (rect.width > 0 && rect.height > 0) {
      if (store.hasActiveItems(hostId)) ensureLoop()
      else renderOnce(Date.now())
    }
  }, [rect, store, hostId, ensureLoop, renderOnce])

  const emitPacket = useCallback(
    (packet: AudiencePacket, applyLocal = true) => {
      if (applyLocal) {
        store.applyPacket(packet, latestRef.current.selfId, Date.now())
      }
      latestRef.current.onSendPacket(packet)
    },
    [store],
  )

  const flushStrokePoints = useCallback((session: ActiveStrokeSession) => {
    if (session.flushTimer) {
      clearTimeout(session.flushTimer)
      session.flushTimer = null
    }
    if (session.pendingPts.length === 0) return
    const pts = session.pendingPts
    session.pendingPts = []
    session.lastFlushAt = performance.now()
    // Local points were already applied immediately on pointermove; only broadcast the batch.
    latestRef.current.onSendPacket({ t: 'p', h: session.hostId, id: session.id, pts })
  }, [])

  const finishPointerSession = useCallback(
    (session: ActivePointerSession | null) => {
      if (!session) return
      sessionRef.current = null
      if (session.kind === 'stroke') {
        if (session.flushTimer) {
          clearTimeout(session.flushTimer)
          session.flushTimer = null
        }
        const remaining = session.pendingPts.length > 0 ? session.pendingPts : undefined
        session.pendingPts = []
        // Apply end locally (without duplicating already-applied local points) and transmit remaining points in end packet.
        store.applyPacket({ t: 'e', h: session.hostId, id: session.id }, latestRef.current.selfId, Date.now())
        latestRef.current.onSendPacket({
          t: 'e',
          h: session.hostId,
          id: session.id,
          ...(remaining ? { pts: remaining } : {}),
        })
      } else if (session.kind === 'shape') {
        if (session.sendTimer) {
          clearTimeout(session.sendTimer)
          session.sendTimer = null
        }
        const packet: AudiencePacket = {
          t: 'e',
          h: session.hostId,
          id: session.id,
          x2: session.lastX,
          y2: session.lastY,
        }
        emitPacket(packet, true)
      }
    },
    [emitPacket, store],
  )

  const commitTextDraft = useCallback(
    (draft: TextDraft | null, cancel = false) => {
      if (textSendTimerRef.current) {
        clearTimeout(textSendTimerRef.current)
        textSendTimerRef.current = null
      }
      if (!draft) return
      setTextDraft(null)
      textDraftRef.current = null
      const trimmed = draft.text.trim()
      if (cancel || !trimmed) {
        if (draft.sentAny) {
          emitPacket({ t: 'd', h: draft.hostId, id: draft.id }, true)
        }
        return
      }
      emitPacket(
        {
          t: 'x',
          h: draft.hostId,
          id: draft.id,
          n: latestRef.current.selfName,
          c: draft.color,
          x: draft.x,
          y: draft.y,
          text: trimmed,
          sz: draft.textSize,
          st: draft.textStyle,
          ttl: draft.ttlMs,
          done: true,
        },
        true,
      )
      ensureLoop()
    },
    [emitPacket, ensureLoop],
  )

  // Cleanly finish any in-flight gesture if drawing mode turns off, host changes, or component unmounts.
  useEffect(() => {
    if (!canInteract) {
      finishPointerSession(sessionRef.current)
      commitTextDraft(textDraftRef.current, false)
    }
  }, [canInteract, finishPointerSession, commitTextDraft])

  useEffect(() => {
    return () => {
      finishPointerSession(sessionRef.current)
      commitTextDraft(textDraftRef.current, false)
    }
  }, [hostId, finishPointerSession, commitTextDraft])

  // Auto-focus inline text input whenever a new text draft opens.
  useEffect(() => {
    if (!textDraft) return
    const timer = requestAnimationFrame(() => {
      textInputRef.current?.focus()
    })
    return () => cancelAnimationFrame(timer)
  }, [textDraft?.id])

  const normalizedFromEvent = useCallback((e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const el = canvasRef.current
    if (!el) return [0.5, 0.5]
    const bounds = el.getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0) return [0.5, 0.5]
    const nx = round4(clamp01((e.clientX - bounds.left) / bounds.width))
    const ny = round4(clamp01((e.clientY - bounds.top) / bounds.height))
    return [nx, ny]
  }, [])

  const eraseAt = useCallback(
    (nx: number, ny: number, session: ActiveEraserSession) => {
      const hit = store.hitTest(
        session.hostId,
        nx,
        ny,
        Date.now(),
        ERASER_HIT_RADIUS,
        latestRef.current.isHost ? undefined : latestRef.current.selfId,
      )
      if (!hit || session.erasedIds.has(hit.id)) return
      session.erasedIds.add(hit.id)
      emitPacket({ t: 'd', h: session.hostId, id: hit.id }, true)
    },
    [emitPacket, store],
  )

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!canInteract || !effectiveTool) return
      if (e.button !== 0 && e.pointerType === 'mouse') return
      e.stopPropagation()

      // Commit any existing floating text draft before starting a new action.
      if (textDraftRef.current) {
        commitTextDraft(textDraftRef.current, false)
      }

      const [nx, ny] = normalizedFromEvent(e)
      const ttlMs = Math.round(permissions.fadeSeconds * 1000)

      if (effectiveTool === 'text') {
        e.preventDefault()
        const nextDraft: TextDraft = {
          id: createAudienceItemId('t'),
          hostId,
          x: nx,
          y: ny,
          text: '',
          color,
          textStyle,
          textSize,
          ttlMs,
          sentAny: false,
        }
        setTextDraft(nextDraft)
        textDraftRef.current = nextDraft
        return
      }

      e.preventDefault()
      e.currentTarget.setPointerCapture?.(e.pointerId)

      if (effectiveTool === 'eraser') {
        const session: ActiveEraserSession = {
          kind: 'eraser',
          hostId,
          pointerId: e.pointerId,
          erasedIds: new Set<string>(),
        }
        sessionRef.current = session
        eraseAt(nx, ny, session)
        return
      }

      if (isBrushTool(effectiveTool)) {
        const id = createAudienceItemId('s')
        const startPacket: AudiencePacket = {
          t: 's',
          h: hostId,
          id,
          n: selfName,
          c: color,
          tool: effectiveTool,
          w: width,
          p: [nx, ny],
          ttl: ttlMs,
          seed: randomAudienceSeed(),
        }
        emitPacket(startPacket, true)
        sessionRef.current = {
          kind: 'stroke',
          id,
          hostId,
          pointerId: e.pointerId,
          lastX: nx,
          lastY: ny,
          pendingPts: [],
          lastFlushAt: performance.now(),
          flushTimer: null,
        }
        return
      }

      if (isShapeTool(effectiveTool)) {
        const id = createAudienceItemId('g')
        const startPacket: AudiencePacket = {
          t: 's',
          h: hostId,
          id,
          n: selfName,
          c: color,
          tool: effectiveTool,
          w: width,
          p: [nx, ny],
          ttl: ttlMs,
          seed: randomAudienceSeed(),
        }
        emitPacket(startPacket, true)
        sessionRef.current = {
          kind: 'shape',
          id,
          hostId,
          pointerId: e.pointerId,
          lastX: nx,
          lastY: ny,
          lastSendAt: performance.now(),
          sendTimer: null,
        }
      }
    },
    [
      canInteract,
      effectiveTool,
      commitTextDraft,
      normalizedFromEvent,
      permissions.fadeSeconds,
      hostId,
      color,
      textStyle,
      textSize,
      eraseAt,
      selfName,
      width,
      emitPacket,
    ],
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const session = sessionRef.current
      if (!session || session.pointerId !== e.pointerId) return
      e.stopPropagation()

      const [nx, ny] = normalizedFromEvent(e)

      if (session.kind === 'eraser') {
        eraseAt(nx, ny, session)
        return
      }

      if (session.kind === 'stroke') {
        if (Math.hypot(nx - session.lastX, ny - session.lastY) < MIN_STROKE_DELTA) return
        session.lastX = nx
        session.lastY = ny
        // Immediate local apply for zero-latency drawing feedback.
        store.applyPacket({ t: 'p', h: session.hostId, id: session.id, pts: [nx, ny] }, selfId, Date.now())
        session.pendingPts.push(nx, ny)
        const elapsed = performance.now() - session.lastFlushAt
        if (elapsed >= STROKE_FLUSH_MS || session.pendingPts.length >= 24) {
          flushStrokePoints(session)
        } else if (!session.flushTimer) {
          session.flushTimer = setTimeout(() => flushStrokePoints(session), STROKE_FLUSH_MS - elapsed)
        }
        return
      }

      if (session.kind === 'shape') {
        if (Math.hypot(nx - session.lastX, ny - session.lastY) < 0.001) return
        session.lastX = nx
        session.lastY = ny
        store.applyPacket({ t: 'u', h: session.hostId, id: session.id, x2: nx, y2: ny }, selfId, Date.now())
        const nowPerf = performance.now()
        const elapsed = nowPerf - session.lastSendAt
        if (elapsed >= SHAPE_SEND_MS) {
          session.lastSendAt = nowPerf
          if (session.sendTimer) {
            clearTimeout(session.sendTimer)
            session.sendTimer = null
          }
          latestRef.current.onSendPacket({ t: 'u', h: session.hostId, id: session.id, x2: nx, y2: ny })
        } else if (!session.sendTimer) {
          session.sendTimer = setTimeout(() => {
            session.sendTimer = null
            if (sessionRef.current !== session) return
            session.lastSendAt = performance.now()
            latestRef.current.onSendPacket({
              t: 'u',
              h: session.hostId,
              id: session.id,
              x2: session.lastX,
              y2: session.lastY,
            })
          }, SHAPE_SEND_MS - elapsed)
        }
      }
    },
    [normalizedFromEvent, eraseAt, store, selfId, flushStrokePoints],
  )

  const handlePointerUp = useCallback(
    (e: React.PointerEvent<HTMLCanvasElement>) => {
      const session = sessionRef.current
      if (!session || session.pointerId !== e.pointerId) return
      e.stopPropagation()
      try {
        if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignore if pointer capture already released.
      }
      finishPointerSession(session)
    },
    [finishPointerSession],
  )

  const handleTextChange = useCallback(
    (value: string) => {
      const current = textDraftRef.current
      if (!current) return
      const next: TextDraft = {
        ...current,
        text: value.slice(0, AUDIENCE_MAX_TEXT_LENGTH),
        sentAny: true,
      }
      setTextDraft(next)
      textDraftRef.current = next

      const broadcastLive = () => {
        const latest = textDraftRef.current
        if (!latest || latest.id !== next.id) return
        lastTextSendRef.current = performance.now()
        emitPacket(
          {
            t: 'x',
            h: latest.hostId,
            id: latest.id,
            n: latestRef.current.selfName,
            c: latest.color,
            x: latest.x,
            y: latest.y,
            text: latest.text,
            sz: latest.textSize,
            st: latest.textStyle,
            ttl: latest.ttlMs,
            done: false,
          },
          true,
        )
      }

      const elapsed = performance.now() - lastTextSendRef.current
      if (elapsed >= TEXT_SEND_MS) {
        if (textSendTimerRef.current) {
          clearTimeout(textSendTimerRef.current)
          textSendTimerRef.current = null
        }
        broadcastLive()
      } else if (!textSendTimerRef.current) {
        textSendTimerRef.current = setTimeout(() => {
          textSendTimerRef.current = null
          broadcastLive()
        }, TEXT_SEND_MS - elapsed)
      }
    },
    [emitPacket],
  )

  const cursorMode = !canInteract
    ? 'none'
    : effectiveTool === 'text'
      ? 'text'
      : effectiveTool === 'eraser'
        ? 'eraser'
        : 'draw'

  // Position inline text input inside visible stage bounds.
  const textOverlayPos = useMemo(() => {
    if (!textDraft || rect.width <= 0 || rect.height <= 0) return null
    const maxLeft = Math.max(10, rect.width - 210)
    const maxTop = Math.max(10, rect.height - 46)
    return {
      left: Math.max(10, Math.min(maxLeft, textDraft.x * rect.width)),
      top: Math.max(10, Math.min(maxTop, textDraft.y * rect.height)),
    }
  }, [textDraft, rect.width, rect.height])

  return (
    <div ref={layerRef} className={className ? `aud-layer ${className}` : 'aud-layer'}>
      <div
        className="aud-stage"
        style={{
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="aud-canvas"
          data-interactive={canInteract ? 'true' : 'false'}
          data-cursor={cursorMode}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={canInteract ? (e) => e.stopPropagation() : undefined}
          onDoubleClick={canInteract ? (e) => e.stopPropagation() : undefined}
        />

        {textDraft && textOverlayPos && (
          <div
            className="aud-text-input-wrap"
            data-style={textDraft.textStyle}
            data-size={textDraft.textSize}
            style={
              {
                left: `${textOverlayPos.left}px`,
                top: `${textOverlayPos.top}px`,
                '--aud-accent': textDraft.color,
              } as React.CSSProperties
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <span className="aud-text-author-chip">
              <span className="aud-text-author-dot" style={{ background: textDraft.color }} />
              {selfName || 'Viewer'}
            </span>
            <input
              ref={textInputRef}
              type="text"
              dir="auto"
              className="aud-text-input"
              value={textDraft.text}
              maxLength={AUDIENCE_MAX_TEXT_LENGTH}
              placeholder="Type callout… (Enter to post)"
              aria-label="Stream text callout"
              onChange={(e) => handleTextChange(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commitTextDraft(textDraftRef.current, false)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  commitTextDraft(textDraftRef.current, true)
                }
              }}
              onBlur={() => commitTextDraft(textDraftRef.current, false)}
            />
          </div>
        )}
      </div>
    </div>
  )
}
