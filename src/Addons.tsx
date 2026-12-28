import { useState } from 'react'
import { Blocks, Check, ListMusic, Lock } from 'lucide-react'
import type { AddonId, Server, User } from './model'
import { api } from './api'
import { featureMessage, type FeatureKey } from '../server/features.mjs'
import { FeatureBadge, useFeature } from './FeatureGate'
import { SpotifyAccount } from './SpotifyAccount'
import { SpotifyIcon } from './SpotifyIcon'
import { SpotifySetup } from './SpotifySetup'
import './addons.css'

const catalog = [
  {
    id: 'music',
    feature: 'addons.musicBot',
    name: 'Music bot',
    icon: ListMusic,
    detail: 'Plays songs that members upload, in sync for everyone in a voice room.',
    remove: 'Every song in this server’s library is deleted and playback stops. This can’t be undone.',
  },
  {
    id: 'spotify',
    feature: 'addons.spotify',
    name: 'Spotify',
    icon: SpotifyIcon,
    detail: 'Listen together in a voice room. Each person hears the song on their own Spotify Premium.',
    remove: 'Listening together stops in this server. Members’ Spotify connections stay.',
  },
] as const satisfies {
  id: AddonId
  feature: FeatureKey
  name: string
  icon: unknown
  detail: string
  remove: string
}[]

type Props = {
  server: Server
  manager: boolean
  users: User[]
  // The owner of this Lucid sets the Spotify app once for all servers.
  lucidOwner: boolean
  clientId?: string
  refresh: () => Promise<unknown>
}

export function AddonsSection(props: Props) {
  const music = useFeature('addons.musicBot', 'hidden')
  const spotify = useFeature('addons.spotify', 'hidden')
  // Servers before 1.0.52 have no add-ons.
  if (!props.server.addons) return null
  const states = { music, spotify }
  const shown = catalog.filter(
    ({ id }) => states[id] !== 'hidden' || (props.manager && props.server.addons!.some((a) => a.id === id)),
  )
  if (!shown.length) return null
  return (
    <section aria-label="Add-ons" className="ad-section">
      <div className="sq-heading">
        <Blocks />
        <h3>Add-ons</h3>
        <span>
          {props.server.addons.length ? props.server.addons.length + ' installed' : 'None installed'}
        </span>
      </div>
      <p>Add-ons belong to this server only. Changes here apply right away.</p>
      <div className="ad-cards">
        {shown.map((addon) => (
          <Addon key={addon.id} addon={addon} state={states[addon.id]} {...props} />
        ))}
      </div>
    </section>
  )
}

function Addon({
  addon,
  state,
  server,
  manager,
  users,
  lucidOwner,
  clientId,
  refresh,
}: Props & { addon: (typeof catalog)[number]; state: ReturnType<typeof useFeature> }) {
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  const [removing, remove] = useState(false)
  const { id, name, icon: Icon } = addon
  const installed = server.addons!.find((a) => a.id === id)
  const by = installed && users.find((u) => u.id === installed.installedBy)?.displayName
  async function change(on: boolean) {
    if (busy) return
    work(true)
    fail('')
    try {
      await api('addonInstall', { serverId: server.id, addon: id, installed: on })
      await refresh()
      remove(false)
    } catch (e) {
      fail((e as Error).message)
    } finally {
      work(false)
    }
  }
  return (
    <article className="ad-card" aria-label={name + ' add-on'}>
      <div className="ad-row">
        <span className={'ad-icon' + (id === 'spotify' ? ' spotify' : installed ? ' on' : '')}>
          <Icon size={id === 'spotify' ? 24 : 19} />
        </span>
        <div>
          <strong>
            {name}
            <FeatureBadge state={state} compact />
          </strong>
          <p>{addon.detail}</p>
          {installed && (
            <small>
              <Check size={12} /> Installed{by ? ' by ' + by : ''} ·{' '}
              {new Date(installed.installedAt).toLocaleDateString()}
            </small>
          )}
        </div>
        {manager &&
          (installed
            ? !removing && (
                <button type="button" className="ad-button" disabled={busy} onClick={() => remove(true)}>
                  Uninstall…
                </button>
              )
            : state !== 'hidden' && (
                <button
                  type="button"
                  className="ad-button ad-primary"
                  disabled={busy || state !== 'enabled'}
                  title={state !== 'enabled' ? featureMessage(state, name) : undefined}
                  onClick={() => void change(true)}
                >
                  {state === 'locked' && <Lock size={13} />}
                  {busy ? 'Installing…' : 'Install'}
                </button>
              ))}
      </div>
      {state !== 'enabled' && state !== 'hidden' && <p className="ad-help">{featureMessage(state, name)}</p>}
      {removing && (
        <div className="ad-confirm">
          <p>{addon.remove}</p>
          <div>
            <button type="button" className="ad-button" disabled={busy} onClick={() => remove(false)}>
              Cancel
            </button>
            <button type="button" className="sq-destroy" disabled={busy} onClick={() => void change(false)}>
              {busy ? 'Removing…' : 'Uninstall ' + name}
            </button>
          </div>
        </div>
      )}
      {id === 'spotify' && installed && state === 'enabled' && <SpotifyAccount clientId={clientId} />}
      {id === 'spotify' && installed && lucidOwner && (clientId || state !== 'enabled') && (
        <SpotifySetup clientId={clientId} />
      )}
      {error && (
        <p role="alert" className="ad-error">
          {error}
        </p>
      )}
    </article>
  )
}
