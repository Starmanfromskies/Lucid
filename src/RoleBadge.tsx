import { memo, type CSSProperties } from 'react'
import { BADGE_STYLE_MAP, type RoleBadgeInfo } from '../server/features.mjs'
import { pauseOffscreen } from './cosmetics/motion'
import './role-badge.css'

export const RoleBadge = memo(function RoleBadge({
  role,
  compact = false,
  forceShow = false,
  className = '',
}: {
  role?: Partial<RoleBadgeInfo> | null
  compact?: boolean
  forceShow?: boolean
  className?: string
}) {
  if (!role || role.id === 'vip') return null
  if (!forceShow && role.badgePlacement === 'hidden') return null
  if (compact && !forceShow && role.badgePlacement !== 'everywhere') return null
  const styleId = role.badgeStyle && BADGE_STYLE_MAP[role.badgeStyle] ? role.badgeStyle : 'titanium-crest'
  const preset = BADGE_STYLE_MAP[styleId]
  const label = (role.badgeText?.trim() || role.name?.trim() || '').trim()
  if (!label) return null
  const emoji = role.badgeEmoji?.trim() || preset.emoji
  const size = compact ? 'compact' : role.badgeSize || 'standard'
  const vars = {
    '--rb-primary': preset.primary,
    '--rb-secondary': preset.secondary,
    '--rb-text': preset.text,
  } as CSSProperties

  return (
    <span
      ref={pauseOffscreen}
      className={'rb-badge' + (className ? ' ' + className : '')}
      data-style={styleId}
      data-size={size}
      data-compact={compact || undefined}
      style={vars}
      title={label + ' · ' + preset.name}
    >
      <span className="rb-sheen" aria-hidden="true" />
      {emoji && (
        <span className="rb-emoji" aria-hidden="true">
          {emoji}
        </span>
      )}
      <span className="rb-label">{label}</span>
    </span>
  )
})
