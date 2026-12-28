import { useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { setSharing, spotifyCancel, spotifyConnect, spotifyDisconnect, useSpotify } from './spotify'
import './addons.css'

/** Connects or disconnects this member's own Spotify. Used in the settings and in the voice panel. */
export function SpotifyAccount({ clientId, share = true }: { clientId?: string; share?: boolean }) {
  const { status, sharing } = useSpotify()
  const [error, fail] = useState('')
  const act = (work: () => Promise<unknown>) => {
    fail('')
    void work().catch((e) => fail((e as Error).message))
  }
  if (!clientId && status.state === 'off')
    return <p className="ad-help">Spotify is not set up yet. The Lucid owner adds the Client ID first.</p>
  return (
    <div className="ad-account">
      <div className="ad-row">
        <div>
          <strong>
            {status.state === 'connected'
              ? 'Connected' + (status.name ? ' as ' + status.name : '')
              : status.state === 'connecting'
                ? 'Finish signing in in your browser'
                : 'Your Spotify account'}
          </strong>
          <p>
            {status.state === 'connected'
              ? 'Your sign-in is stored on this PC only.'
              : status.state === 'connecting'
                ? 'Lucid continues by itself after you agree on Spotify’s page.'
                : 'You sign in on Spotify’s own page. Lucid never sees your password.'}
          </p>
        </div>
        {status.state === 'connected' ? (
          <button type="button" className="ad-button" onClick={() => act(spotifyDisconnect)}>
            Disconnect
          </button>
        ) : status.state === 'connecting' ? (
          <button type="button" className="ad-button" onClick={() => act(spotifyCancel)}>
            <LoaderCircle className="ad-spin" size={14} />
            Cancel
          </button>
        ) : (
          <button type="button" className="ad-button ad-primary" onClick={() => act(spotifyConnect)}>
            Connect Spotify
          </button>
        )}
      </div>
      {share && status.state !== 'connecting' && (
        <label className="ad-check">
          <input type="checkbox" checked={sharing} onChange={(e) => setSharing(e.target.checked)} />
          <span>
            Show what I’m listening to
            <small>
              Your current song appears live in your profile and in member lists. A private session in Spotify
              stays hidden.
            </small>
          </span>
        </label>
      )}
      {(error || status.problem) && (
        <p role="alert" className="ad-error">
          {error || status.problem}
        </p>
      )}
    </div>
  )
}
