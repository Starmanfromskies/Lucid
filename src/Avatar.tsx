import { pauseOffscreen } from './cosmetics/motion'
import { memo, useRef, useSyncExternalStore, useState, type CSSProperties } from 'react'
import { usePicture } from './pictures'
import { AvatarFrame } from './AvatarFrame'
import type { Look } from './model'
import { shownNameStyle } from './cosmetics/names'
import { findPortalFrame, findPortalNameStyle, usePortal } from './portal'
import { portalNameStyleProps } from './cosmetics/portalRenderers'
import './avatar.css'
import './cosmetics/names.css'

const palette = ['#b5f369', '#9dd6fd', '#ffcf81', '#c9afff', '#ffada8', '#a2ede0']
type Identity = Look & { id: number; displayName: string; vip?: boolean }

// Freeze even uploaded GIFs and animated WebP files if Windows motion is reduced.
// Share one MediaQueryList listener across every mounted Picture.
let reducedQuery: MediaQueryList | undefined
const motionListeners = new Set<() => void>()
function getReducedQuery() {
  return (reducedQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)'))
}
function notifyMotion() {
  for (const cb of motionListeners) cb()
}
function subscribeMotion(callback: () => void) {
  const query = getReducedQuery()
  if (motionListeners.size === 0) query.addEventListener('change', notifyMotion)
  motionListeners.add(callback)
  return () => {
    motionListeners.delete(callback)
    if (motionListeners.size === 0) query.removeEventListener('change', notifyMotion)
  }
}
const motion = () => getReducedQuery().matches

export const Picture = memo(function Picture({
  picture,
  className,
}: {
  picture: string
  className?: string
}) {
  const src = usePicture(picture)
  const reduced = useSyncExternalStore(subscribeMotion, motion, () => false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [failed, fail] = useState('')
  if (!src || src === failed) return null
  return (
    <>
      {reduced && <canvas className={className} ref={canvas} aria-hidden />}
      <img
        key={reduced ? 'static' : 'animated'}
        className={reduced ? undefined : className}
        hidden={reduced}
        alt=""
        draggable={false}
        decoding="async"
        src={src}
        onError={() => fail(src)}
        onLoad={({ currentTarget: img }) => {
          const el = canvas.current
          if (!reduced || !el) return
          const max = className === 'dc-face' ? 320 : 1200
          const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
          el.width = Math.max(1, Math.round(img.naturalWidth * scale))
          el.height = Math.max(1, Math.round(img.naturalHeight * scale))
          el.getContext('2d')?.drawImage(img, 0, 0, el.width, el.height)
        }}
      />
    </>
  )
})

// Keep dark custom colors legible in the member list and chat.
const lightCache = new Map<string, string>()
export function lightColor(value?: string) {
  if (!value || !/^#[a-f0-9]{6}$/i.test(value)) return '#b5f369'
  const cached = lightCache.get(value)
  if (cached) return cached
  const rgb = [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16))
  const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
  const out =
    y >= 150
      ? value
      : '#' +
        rgb
          .map((c) =>
            Math.round(c + (255 - c) * ((150 - y) / (255 - y)))
              .toString(16)
              .padStart(2, '0'),
          )
          .join('')
  if (lightCache.size > 512) lightCache.clear()
  lightCache.set(value, out)
  return out
}

/** The light profile color of a person, or a steady one for people who have not chosen any. */
export const personColor = (user: { id: number; accent?: string }) =>
  user.accent ? lightColor(user.accent) : palette[Math.abs(user.id - 1) % palette.length]

// The name stays one text node so Persian and Arabic letters keep joining. Layered styles draw their
// copies from `data-text` in pseudo-elements, which screen readers skip.
export const DisplayName = memo(function DisplayName({ user }: { user: Identity }) {
  usePortal()
  const styleId = shownNameStyle(user.nameStyle, user.vip)
  const portalStyle = styleId ? findPortalNameStyle(styleId) : undefined
  const portalProps = portalStyle ? portalNameStyleProps(portalStyle) : undefined
  return (
    <span
      ref={styleId ? pauseOffscreen : undefined}
      className="dc-display"
      data-style={styleId}
      data-portal-anim={portalProps?.['data-portal-anim']}
      data-text={user.displayName}
      style={
        {
          '--dc-ink': lightColor(user.accent),
          '--dc-person': personColor(user),
          ...portalProps?.style,
        } as CSSProperties
      }
      dir="auto"
    >
      {user.displayName}
    </span>
  )
})

export const Avatar = memo(function Avatar({
  user,
  size = 34,
  speaking = false,
}: {
  user: Identity
  size?: number
  speaking?: boolean
}) {
  usePortal()
  const portalFrame = user.decoration ? findPortalFrame(user.decoration) : undefined
  const blockedFrame = (user.decoration === 'royal' || !!portalFrame?.vip) && !user.vip
  const decoration = blockedFrame ? '' : user.decoration
  const shade = personColor(user)
  return (
    <span
      aria-hidden
      className={speaking ? 'avatar dc-avatar-face speaking' : 'avatar dc-avatar-face'}
      style={
        {
          '--dc-ink': shade,
          width: size,
          height: size,
          fontSize: size * 0.39,
          background: shade,
        } as CSSProperties
      }
    >
      {user.displayName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((s) => Array.from(s)[0])
        .join('')
        .toUpperCase()}
      {user.avatar && <Picture picture={user.avatar} className="dc-face" />}
      {decoration && <AvatarFrame frame={decoration} compact={size <= 36} />}
    </span>
  )
})
