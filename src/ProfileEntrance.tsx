import { useEffect, useMemo, useState } from 'react'
import { AudioLines, Check, Play, Search, VolumeX } from 'lucide-react'
import type { Look } from './model'
import { builtinSounds, findBuiltinSound, soundGenres, type SoundGenre } from './soundLibrary'
import { playBuiltinSound, stopPreviewSound } from './soundPlayer'

const genreTabs: ('All' | SoundGenre)[] = ['All', ...soundGenres]

export function EntranceOptions({ look, change }: { look: Look; change: (updates: Look) => void }) {
  const [genre, setGenre] = useState<'All' | SoundGenre>('All')
  const [query, setQuery] = useState('')
  const [playingId, setPlayingId] = useState('')
  const selectedId = look.entranceSound || ''
  const selected = useMemo(() => (selectedId ? findBuiltinSound(selectedId) : undefined), [selectedId])

  useEffect(() => () => stopPreviewSound(), [])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return builtinSounds.filter((s) => {
      if (genre !== 'All' && s.genre !== genre) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
      )
    })
  }, [genre, query])

  function preview(id: string) {
    setPlayingId(id)
    void playBuiltinSound(id).catch(() => {})
  }

  return (
    <div className="pc-entrance">
      <div className="pc-entrance-current">
        <div className="pc-entrance-info">
          <AudioLines size={17} />
          <div>
            <strong>{selected ? selected.name : 'No entrance sound'}</strong>
            <small>
              {selected
                ? selected.genre + ' · ' + selected.description
                : 'Choose a sound to play for other members when you enter a voice room.'}
            </small>
          </div>
        </div>
        <div className="pc-entrance-actions">
          {selected && (
            <>
              <button
                type="button"
                className="pc-sound-btn"
                title={'Preview ' + selected.name}
                onClick={() => preview(selected.id)}
              >
                <Play size={13} fill="currentColor" />
                Preview
              </button>
              <button
                type="button"
                className="pc-sound-btn"
                title="Clear entrance sound"
                onClick={() => {
                  stopPreviewSound()
                  setPlayingId('')
                  change({ entranceSound: '' })
                }}
              >
                <VolumeX size={13} />
                None
              </button>
            </>
          )}
        </div>
      </div>

      <p className="pc-help">
        Played for other members in the server when you enter one of its voice rooms, not when you come
        online. Works globally or with a different sound per server.
      </p>

      <div className="pc-sound-search">
        <Search size={14} aria-hidden />
        <input
          type="search"
          aria-label="Search entrance sounds"
          placeholder={'Search ' + builtinSounds.length + ' sounds (V12, Jet, Metal, Trap, Lamborghini…)'}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </div>

      <div className="pc-groups" role="group" aria-label="Entrance sound genres">
        {genreTabs.map((item) => (
          <button type="button" key={item} aria-pressed={genre === item} onClick={() => setGenre(item)}>
            {item}
          </button>
        ))}
      </div>

      <div className="pc-sound-grid" role="listbox" aria-label="Entrance sounds">
        {visible.map((sound) => {
          const active = selectedId === sound.id
          return (
            <div key={sound.id} className={'pc-sound-card' + (active ? ' chosen' : '')}>
              <button
                type="button"
                className="pc-sound-pick"
                aria-pressed={active}
                aria-label={sound.name}
                onClick={() => {
                  change({ entranceSound: sound.id })
                  preview(sound.id)
                }}
              >
                <span className="pc-sound-title">
                  {active && <Check size={13} strokeWidth={3} />}
                  <span>{sound.name}</span>
                </span>
                <small>{genre === 'All' ? sound.genre + ' · ' + sound.description : sound.description}</small>
              </button>
              <button
                type="button"
                className={'pc-sound-play' + (playingId === sound.id ? ' playing' : '')}
                title={'Preview ' + sound.name}
                aria-label={'Preview ' + sound.name}
                onClick={() => preview(sound.id)}
              >
                <Play size={13} fill="currentColor" />
              </button>
            </div>
          )
        })}
        {visible.length === 0 && <p className="pc-help">No sounds match your search.</p>}
      </div>
    </div>
  )
}
