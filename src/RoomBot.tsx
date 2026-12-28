import { AudioWaveform, ListMusic } from 'lucide-react'
import type { RoomPlayer, User } from './model'
import './addons.css'

/** What a voice room plays, shown above its members in the sidebar. */
export function RoomBot({
  player,
  users,
  onClick,
}: {
  player: RoomPlayer
  users: User[]
  onClick: () => void
}) {
  const spotify = player.source === 'spotify'
  const song = spotify ? player.track : player.current
  const who = spotify
    ? (users.find((u) => u.id === player.leader)?.displayName ?? 'A member') + ' shares Spotify'
    : 'Music bot'
  const paused = player.startedAt === null
  return (
    <button
      type="button"
      className="speaker room-bot"
      onClick={onClick}
      title={who + ': ' + song.title + (song.artist ? ' · ' + song.artist : '') + (paused ? ' (paused)' : '')}
    >
      <span className="room-bot-icon">{spotify ? <AudioWaveform /> : <ListMusic />}</span>
      <span dir="auto">{song.title}</span>
      <small>{paused ? 'Paused' : spotify ? 'Spotify' : 'Bot'}</small>
    </button>
  )
}
