import type { ReactNode } from 'react'
import { Avatar } from './Avatar'
import type { User } from './model'

export type Suggestion = {
  key: string | number
  icon: ReactNode
  name: string
  note: string
  /** Someone is in this voice room. */
  live?: boolean
  faces?: User[]
  badge?: ReactNode
  onClick: () => void
}

/** Fills the place of the call or the conversation while it is closed, so the other one never moves. */
export function PaneHome({
  icon,
  title,
  text,
  items,
  children,
}: {
  icon: ReactNode
  title: string
  text: string
  items: Suggestion[]
  children?: ReactNode
}) {
  return (
    <div className="ld-home">
      <i className="ld-home-icon" aria-hidden>
        {icon}
      </i>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="ld-home-rooms">
        {items.map((item) => (
          <button
            type="button"
            className="ld-room-card"
            data-live={item.live || undefined}
            key={item.key}
            onClick={item.onClick}
          >
            <i aria-hidden>{item.icon}</i>
            <span>
              <b dir="auto">{item.name}</b>
              <small dir="auto">{item.note}</small>
            </span>
            {!!item.faces?.length && (
              <span className="ld-faces" aria-hidden>
                {item.faces.slice(0, 3).map((u) => (
                  <Avatar key={u.id} user={u} size={22} />
                ))}
              </span>
            )}
            {item.badge}
          </button>
        ))}
      </div>
      {children}
    </div>
  )
}
