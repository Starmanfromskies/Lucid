import { useEffect, useState } from 'react'
import { ExternalLink, Music2 } from 'lucide-react'
import type { Song, User } from './model'
import { clockText, positionAt } from './roomPlayer'
import { serverNow } from './serverClock'
import { coverURL, songLink } from './spotify'
import { SpotifyIcon } from './SpotifyIcon'
import './addons.css'

/** The position in a song, read once a second while somebody can see it. */
export function usePosition(timeline: { startedAt: number | null; position: number }, duration: number) {
  const [, tick] = useState(0)
  const running = timeline.startedAt !== null
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => {
      if (!document.documentElement.hasAttribute('data-art-paused')) tick((n) => n + 1)
    }, 1000)
    return () => clearInterval(timer)
  }, [running])
  return Math.max(0, Math.min(duration, positionAt(timeline, serverNow())))
}

/** Spotify asks for the unchanged picture with slightly rounded corners. */
export function Cover({ url, size }: { url: string; size: number }) {
  const [shown, show] = useState<{ url: string; link: string }>()
  useEffect(() => {
    let gone = false
    if (url)
      void coverURL(url)
        .then((link) => !gone && show({ url, link }))
        .catch(() => {})
    return () => {
      gone = true
    }
  }, [url])
  const style = { width: size, height: size, borderRadius: size > 60 ? 8 : 4 }
  return shown?.url === url ? (
    <img className="song-cover" src={shown.link} alt="" style={style} draggable={false} />
  ) : (
    <span className="song-cover" style={style}>
      <Music2 size={Math.round(size / 2.4)} />
    </span>
  )
}

export function OpenInSpotify({ song }: { song: Song }) {
  return (
    <button type="button" className="song-open" onClick={() => void window.drift.open(songLink(song))}>
      <SpotifyIcon size={13} />
      Open in Spotify
      <ExternalLink size={12} />
    </button>
  )
}

/** One line for lists. */
export function SongLine({ song }: { song: Song }) {
  const text = song.title + (song.artist ? ' · ' + song.artist : '')
  return (
    <span className="song-now" title={'Listening to ' + text + ' on Spotify'}>
      <SpotifyIcon size={13} />
      <span dir="auto">{text}</span>
    </span>
  )
}

/** The card in a profile, with the progress of the song. */
export function ListeningCard({ user }: { user: User }) {
  const song = user.listening
  if (!user.online || !song) return null
  return <Card song={song} />
}
function Card({ song }: { song: NonNullable<User['listening']> }) {
  const at = usePosition({ startedAt: song.startedAt, position: 0 }, song.duration)
  return (
    <div className="song-card">
      <small>
        <SpotifyIcon size={14} />
        Listening on Spotify
      </small>
      <div>
        <Cover url={song.cover} size={56} />
        <span>
          <strong dir="auto" title={song.title}>
            {song.title}
          </strong>
          <span dir="auto" title={song.artist}>
            {song.artist}
          </span>
          <OpenInSpotify song={song} />
        </span>
      </div>
      <div className="song-time">
        {clockText(at)}
        <progress max={song.duration} value={at} aria-label="Song progress" />
        {clockText(song.duration)}
      </div>
    </div>
  )
}
