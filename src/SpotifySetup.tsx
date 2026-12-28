import { useEffect, useRef, useState } from 'react'
import { Check, Copy, LoaderCircle } from 'lucide-react'
import { setupSpotify, spotifyFind, spotifyFindStop } from './spotify'
import { spotifyRedirect } from './spotifyRedirect'
import { SpotifyIcon } from './SpotifyIcon'

const dashboard = 'https://developer.spotify.com/dashboard'

export function RedirectCopy() {
  const [copied, mark] = useState(false)
  return (
    <button
      type="button"
      className="ad-copy"
      title="Copy Redirect URI"
      onClick={() => void window.drift.copy(spotifyRedirect).then(() => mark(true))}
    >
      <code>{spotifyRedirect}</code>
      {copied ? <Check size={12} /> : <Copy size={12} />}
    </button>
  )
}

/** For the Lucid owner, once: opens Spotify's page, takes the copied Client ID and goes on to the sign-in. */
export function SpotifySetup({ clientId }: { clientId?: string }) {
  const [open, show] = useState(false)
  const [stage, go] = useState<'start' | 'waiting' | 'saving'>('start')
  const [manual, byHand] = useState(false)
  const [value, type] = useState('')
  const [error, fail] = useState('')
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      void spotifyFindStop().catch(() => {})
    }
  }, [])

  async function save(id: string) {
    go('saving')
    fail('')
    try {
      await setupSpotify(id)
      if (!alive.current) return
      show(false)
      byHand(false)
      type('')
    } catch (e) {
      if (alive.current) fail((e as Error).message)
    }
    if (alive.current) go('start')
  }
  async function start() {
    go('waiting')
    fail('')
    try {
      for (let again = false; alive.current; again = true) {
        const { id, problem } = await spotifyFind(again)
        if (!alive.current) return
        if (id) return void (await save(id))
        // Another copied value, for example the secret, leaves Lucid waiting for the right one.
        if (!problem) break
        fail(problem)
      }
    } catch (e) {
      if (alive.current) fail((e as Error).message)
    }
    if (alive.current) go('start')
  }

  if (clientId && !open)
    return (
      <div className="ad-setup">
        <p className="ad-help">
          Spotify is set up for this Lucid. It lets in only the accounts you add, up to five friends.
        </p>
        <button
          type="button"
          className="ad-link"
          onClick={() => void window.drift.open(dashboard + '/' + clientId + '/users')}
        >
          Add friends
        </button>
        {' · '}
        <button type="button" className="ad-link" onClick={() => show(true)}>
          Change app
        </button>
      </div>
    )
  return (
    <div className="ad-setup-form">
      <div className="ad-row">
        <div>
          <strong>{stage === 'waiting' ? 'Waiting for the Client ID' : 'Set up Spotify once'}</strong>
          <p>
            {stage === 'waiting'
              ? 'Copy it on Spotify’s page. Lucid watches the clipboard for it and opens the sign-in.'
              : 'Only you do this, as the Lucid owner. Everyone else just presses Connect.'}
          </p>
        </div>
        {stage === 'waiting' ? (
          <button type="button" className="ad-button" onClick={() => void spotifyFindStop().catch(() => {})}>
            <LoaderCircle className="ad-spin" size={14} />
            Cancel
          </button>
        ) : (
          <button
            type="button"
            className="ad-button ad-primary"
            disabled={stage === 'saving'}
            onClick={() => void start()}
          >
            <SpotifyIcon size={16} />
            {stage === 'saving' ? 'Saving…' : 'Open Spotify'}
          </button>
        )}
      </div>
      {stage === 'waiting' && (
        <ol ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          <li>Sign in with your Spotify Premium account. Any name and description will do.</li>
          <li>
            Paste into Redirect URIs and press Add. It is already copied: <RedirectCopy />
          </li>
          <li>Tick Web API, agree to the terms and save.</li>
          <li>Copy the Client ID. Leave the Client secret alone.</li>
        </ol>
      )}
      {manual && stage !== 'waiting' ? (
        <div className="ad-row">
          <input
            aria-label="Spotify Client ID"
            placeholder="Client ID"
            value={value}
            maxLength={40}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => type(e.target.value)}
            onKeyDown={(e) => {
              // Enter would otherwise submit the settings form.
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (/^[0-9a-f]{32}$/i.test(value.trim())) void save(value.trim())
            }}
          />
          <button
            type="button"
            className="ad-button"
            disabled={stage === 'saving' || !/^[0-9a-f]{32}$/i.test(value.trim())}
            onClick={() => void save(value.trim())}
          >
            Save
          </button>
        </div>
      ) : (
        stage === 'start' && (
          <button type="button" className="ad-link" onClick={() => byHand(true)}>
            I already have a Client ID
          </button>
        )
      )}
      {clientId && stage === 'start' && (
        <>
          {' · '}
          <button type="button" className="ad-link" onClick={() => show(false)}>
            Cancel
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="ad-error">
          {error}
        </p>
      )}
    </div>
  )
}
