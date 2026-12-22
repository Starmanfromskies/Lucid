import { pauseOffscreen } from './cosmetics/motion'
import { useId, type CSSProperties } from 'react'
import { Scene, hasScene } from './cosmetics/scenes'
import { BannerOverlay, effects } from './cosmetics/effects'
import { Picture } from './Avatar'
import type { Look } from './model'
import { findPortalEffect, findPortalScene, usePortal } from './portal'
import { PortalBannerEffect } from './cosmetics/portalRenderers'

export { profileThemes as themes } from './themes'

// Every banner has its own paint IDs, even when several previews are visible.
export function Horizon() {
  const id = useId()
  const paint = (key: string) => 'url(#' + id + key + ')'
  const ridges = [
    'M0 164 93 107 180 147 272 110 347 165 415 144 442 153 526 123 587 152 670 104 724 122 758 88 800 106V252H0Z',
    'M0 98 67 113 138 172 183 155 271 186 324 155 380 175 410 167 468 189 532 171 589 187 657 144 681 155 741 121 768 134 800 126V252H0Z',
    'M0 128 68 152 81 146 160 193 225 180 308 205 330 195 389 210 465 220 547 199 606 208 661 174 684 186 731 153 777 162 800 130V252H0Z',
    'M0 176 85 202 103 196 168 216 216 203 261 219 321 210 409 235 468 230 511 239 637 220 713 186 736 188 800 168V252H0Z',
  ]
  return (
    <svg className="pc-horizon" viewBox="0 0 800 250" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id={id + 'sky'} x2="0" y2="1">
          <stop stopColor="var(--pc-base)" />
          <stop offset=".52" stopColor="var(--pc-accent)" />
          <stop offset=".84" stopColor="#ffe7bc" />
        </linearGradient>
        <linearGradient id={id + 'sun'} x2="0" y2="1">
          <stop stopColor="#fffdf3" />
          <stop offset=".91" stopColor="#fff3c9" stopOpacity=".4" />
        </linearGradient>
        <radialGradient id={id + 'halo'}>
          <stop stopColor="#ffe1a5" stopOpacity=".7" />
          <stop offset="1" stopColor="#ffdc9e" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M0 0H800V250H0Z" fill={paint('sky')} />
      <circle cx="542" cy="147" r="205" fill={paint('halo')} />
      <circle cx="542" cy="144" r="73" fill={paint('sun')} />
      <g fill="none" stroke="#fff" opacity=".36">
        <circle cx="542" cy="144" r="85" />
        <ellipse cx="542" cy="144" rx="202" ry="15" transform="rotate(-16 542 144)" />
        <ellipse cx="542" cy="144" rx="199" ry="11" transform="rotate(-16 542 144)" />
      </g>
      <circle cx="703" cy="88" r="5" fill="#fffae8" />
      <g fill="#fff">
        {Array.from({ length: 60 }, (_, i) => (
          <circle
            key={i}
            cx={(i * 127) % 800}
            cy={(i * i * 13) % 117}
            r={(i % 3) * 0.45 + 0.4}
            opacity={((i % 7) + 2) / 10}
          />
        ))}
        <path
          opacity=".74"
          d="M287 28q1 10 10 11-9 1-10 11-1-10-10-11 9-1 10-11M385 81q0 7 7 7-7 0-7 7 0-7-7-7 7 0 7-7"
        />
        <path
          opacity=".28"
          d="M75 100l156 -6 106 5zM366 124l80 -6 159 3zM284 131l154 -5 76 3zM542 155l87 -5 100 2z"
        />
      </g>
      {ridges.map((d, i) => (
        <path
          key={i}
          d={d}
          fill={
            'color-mix(in srgb,var(--pc-base) ' +
            (60 + i * 10) +
            '%,' +
            (i < 2 ? 'var(--pc-accent)' : '#0a0c18') +
            ')'
          }
          opacity={i === 0 ? '.45' : i === 1 ? '.75' : 1}
        />
      ))}
      <path
        d="M0 144 59 185 104 194 147 217 169 213 211 229 256 225 327 244 391 250H0ZM589 250l102-33 42-7 34-28 33-4v72Z"
        fill="#101321"
        opacity=".74"
      />
      <g
        transform="translate(0 10)"
        fill="none"
        stroke="var(--pc-base)"
        strokeWidth="2"
        strokeLinecap="round"
      >
        <path d="M295 66q8 0 11 5 2-7 10-8M328 55q6 0 8 4 2-6 7-6M338 79q5 0 7 4 1-6 7-6" />
      </g>
    </svg>
  )
}

export function ProfileEffect({ effect }: { effect?: string }) {
  usePortal()
  const entry = effects.find((item) => item.id === effect)
  if (!entry?.id) {
    const portalEffect = effect ? findPortalEffect(effect) : undefined
    return portalEffect ? <PortalBannerEffect item={portalEffect} /> : null
  }
  if (entry.group !== 'Classic') return <BannerOverlay id={entry.id} />
  return (
    <div ref={pauseOffscreen} className="pc-effect" data-effect={effect} aria-hidden>
      {effect === 'eclipse' && <b />}
      {effect === 'aurora' ? (
        <b />
      ) : (
        Array.from({ length: effect === 'meteor' ? 6 : 14 }, (_, i) => (
          <span
            key={i}
            style={
              {
                left: ((i * 43 + 15) % 100) + '%',
                top: ((i * 17 + 7) % 94) + '%',
                animationDelay: -(i * 3.7) + 's',
                animationDuration: 3 + (i % 5) + 's',
                '--scale': ((i % 5) + 4) / 7,
              } as CSSProperties
            }
          />
        ))
      )}
    </div>
  )
}

// The banner shown on profile cards and member menus: an uploaded image first,
// then the chosen built-in or Portal scene, then the default horizon.
export function ProfileBanner({ user }: { user: Look & { vip?: boolean } }) {
  usePortal()
  const effect = effects.find((item) => item.id === user.effect)
  const portalEffect = !effect && user.effect ? findPortalEffect(user.effect) : undefined
  const effectVip = effect?.vip || portalEffect?.vip
  const portalScene = user.scene ? findPortalScene(user.scene) : undefined
  const allowScene = !!user.scene && hasScene(user.scene) && (!portalScene?.vip || !!user.vip)
  return (
    <>
      {user.banner ? (
        <Picture picture={user.banner} className="pc-image" />
      ) : allowScene ? (
        <Scene id={user.scene!} />
      ) : (
        <Horizon />
      )}
      {(!effectVip || user.vip) && <ProfileEffect effect={user.effect} />}
    </>
  )
}
