import { Picture } from './Avatar'

/* The round picture of a server, or its initials. The style sheet of the place sets the size. */
export function ServerIcon({ name, picture }: { name: string; picture?: string }) {
  return (
    <i aria-hidden className="server-icon">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => Array.from(w)[0])
        .join('')
        .toUpperCase()}
      {picture && <Picture picture={picture} />}
    </i>
  )
}
