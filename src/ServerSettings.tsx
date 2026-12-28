import { useLayoutEffect, useRef, useState } from 'react'
import {
  AudioLines,
  Ban,
  Check,
  Crown,
  DoorOpen,
  Gamepad2,
  Leaf,
  LockKeyhole,
  MonitorUp,
  ScanLine,
  Settings,
  Signal,
  Trash2,
  TriangleAlert,
  UserRound,
  X,
} from 'lucide-react'
import type { MediaNode, Server, StreamQuality, User } from './model'
import { StreamQualityFields, streamPresetState } from './StreamQualityFields'
import { sameStream, streamPresets } from './streamQuality'
import { localStreamQuality } from './Voice'
import { FeatureNotice, optionLabel, useFeature, useFeatures } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { AddonsSection } from './Addons'
import './server-settings.css'

const presets = [
  { title: 'Personal', detail: 'Each member', icon: UserRound, value: null },
  {
    title: 'Data saver',
    detail: '720p · 30 FPS',
    icon: Leaf,
    value: streamPresets['Data saver'],
  },
  {
    title: 'Smooth',
    detail: '1080p · 60 FPS',
    icon: Gamepad2,
    value: streamPresets.Smooth,
  },
  {
    title: 'High detail',
    detail: '1440p · 60 FPS',
    icon: ScanLine,
    value: streamPresets['High detail'],
  },
] as const

export function voiceRates(server: Server) {
  return [32, 48, 64, 96, 128, 192, 256].slice(0, 5 + (server.boosts?.length || 0))
}

type Step = 'leave' | 'transfer' | 'delete'
type Props = {
  server: Server
  manager: boolean
  owner: boolean
  me: number
  // Users with this server's profile overrides applied.
  users: User[]
  nodes?: MediaNode[]
  pings: Record<number, number>
  refreshPings: () => void
  ping: number | null
  busy: boolean
  error: string
  lucidOwner: boolean
  spotifyClientId?: string
  refresh: () => Promise<unknown>
  save: (fields: Record<string, unknown>) => void
  run: (name: 'leave' | 'transfer' | 'deleteServer', fields: Record<string, unknown>) => void
  clearError: () => void
  close: () => void
}

export default function ServerSettings({
  server,
  manager,
  owner,
  me,
  users,
  ping,
  nodes,
  pings,
  refreshPings,
  busy,
  error,
  lucidOwner,
  spotifyClientId,
  refresh,
  save,
  run,
  clearError,
  close,
}: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  // Leaving, transferring and deleting each take a second, explicit step.
  const [step, setStep] = useState<Step>()
  const [heir, setHeir] = useState<number>()
  const [typed, setTyped] = useState('')
  const candidates = server.members
    .filter((m) => m.userId !== me)
    .flatMap((m) => {
      const user = users.find((u) => u.id === m.userId)
      return user ? [{ role: m.role, user }] : []
    })
    .sort(
      (a, b) =>
        Number(b.role === 'admin') - Number(a.role === 'admin') ||
        a.user.displayName.localeCompare(b.user.displayName),
    )
  const successor = candidates.find((c) => c.user.id === heir)?.user
  const named = typed === server.name
  function begin(next?: Step) {
    if (busy) return
    clearError()
    setStep(next)
    setHeir(undefined)
    setTyped('')
  }
  function destroy() {
    if (!busy && named) run('deleteServer', { serverId: server.id })
  }
  const [local] = useState(localStreamQuality)
  const features = useFeatures()
  const highVoiceState = useFeature('audio.highBitrate')
  const [name, rename] = useState<string>()
  const [region, setRegion] = useState<number>()
  const [rate, setRate] = useState<number>()
  const [share, setShare] = useState<StreamQuality | null>()
  const [all, setAll] = useState(false)
  const baseline = server.quality ?? { audioBitrate: 64, stream: null }
  const stream = share === undefined || !manager ? baseline.stream : share
  const rates = voiceRates(server)
  const bitrate = manager && rate && rates.includes(rate) ? rate : baseline.audioBitrate
  const rooms = server.channels.filter((c) => c.type === 'voice')
  const custom = rooms.filter((c) => c.usesServerBitrate === false)
  const applyAll = all && custom.length > 0
  const changes: Record<string, unknown> = {}
  if (region !== undefined && region !== (server.nodeId ?? -1)) changes.nodeId = region
  if (name !== undefined && name.trim() !== server.name) changes.name = name.trim()
  if (bitrate !== baseline.audioBitrate) changes.audioBitrate = bitrate
  if (!sameStream(stream, baseline.stream)) changes.stream = stream
  if (applyAll) changes.applyToAll = true
  const dirty = Object.keys(changes).length > 0
  const preset = presets.find((p) => sameStream(stream, p.value))
  const inherited = applyAll ? rooms.length : rooms.length - custom.length
  return (
    <dialog
      ref={ref}
      className="sq-dialog"
      aria-labelledby="sq-title"
      onCancel={(e) => {
        e.preventDefault()
        if (busy) return
        if (step) begin()
        else close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) close()
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!busy && manager && dirty) save({ serverId: server.id, ...changes })
        }}
      >
        <header>
          <Settings size={20} />
          <h2 id="sq-title">Server settings</h2>
          {ping !== null && (
            <span className="sq-ping" title="Current voice server round-trip time">
              <Signal size={15} />
              {ping} ms
            </span>
          )}
          <button
            type="button"
            className="tool"
            aria-label="Close server settings"
            disabled={busy}
            onClick={close}
          >
            <X />
          </button>
        </header>
        <div className="sq-scroll">
          <fieldset disabled={busy || !manager}>
            <div className="sq-identity">
              <label>
                Server name
                <input
                  required
                  maxLength={48}
                  value={manager ? (name ?? server.name) : server.name}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
              <span>
                {server.members.length} {server.members.length === 1 ? 'member' : 'members'} · {rooms.length}{' '}
                voice {rooms.length === 1 ? 'channel' : 'channels'}
              </span>
            </div>
            {!!nodes?.length && (
              <section aria-label="Call server">
                <div className="sq-heading">
                  <Signal />
                  <h3>Call server</h3>
                  <label className="sq-rate">
                    Location
                    <select
                      aria-label="Call server"
                      value={region ?? server.nodeId ?? -1}
                      onChange={(e) => setRegion(Number(e.target.value))}
                    >
                      <option value={-1}>Automatic</option>
                      {nodes.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.name} ·{' '}
                          {!n.online ? 'Offline' : pings[n.id] ? pings[n.id] + ' ms' : 'Unreachable'}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <p>
                  New calls use the preferred server when reachable. Live rooms stay together. Latency is
                  measured from this PC.
                </p>
                <div className="sq-nodes">
                  {nodes.map((n) => (
                    <span key={n.id} className={n.online && pings[n.id] ? '' : 'offline'}>
                      {n.name}{' '}
                      <strong>{!n.online ? 'Offline' : pings[n.id] ? pings[n.id] + ' ms' : '—'}</strong>
                    </span>
                  ))}
                  <button type="button" className="secondary" onClick={refreshPings}>
                    Refresh
                  </button>
                </div>
              </section>
            )}
            <section aria-label="Voice quality">
              <div className="sq-heading">
                <AudioLines />
                <h3>Voice quality</h3>
                <label className="sq-rate">
                  Bitrate
                  <select
                    aria-label="Voice bitrate"
                    value={bitrate}
                    onChange={(e) => setRate(Number(e.target.value))}
                  >
                    {rates.map((n) => {
                      const st = n > 96 ? highVoiceState : 'enabled'
                      if (st === 'hidden' && n !== bitrate) return null
                      return (
                        <option key={n} value={n} disabled={st !== 'enabled' && n !== bitrate}>
                          {optionLabel(n + ' kbps', st)}
                        </option>
                      )
                    })}
                  </select>
                </label>
              </div>
              {highVoiceState !== 'enabled' && highVoiceState !== 'hidden' && (
                <FeatureNotice state={highVoiceState} label="High voice bitrate (128–256 kbps)" />
              )}
              <p>
                {inherited === rooms.length
                  ? 'All voice channels use this bitrate. Changes take effect during calls.'
                  : inherited === 0
                    ? 'New channels will use this bitrate. Existing channels have custom settings.'
                    : inherited +
                      ' of ' +
                      rooms.length +
                      ' channels use this bitrate. Changes take effect during calls.'}
              </p>
              {custom.length > 0 && manager && (
                <label className="sq-all">
                  <input type="checkbox" checked={applyAll} onChange={(e) => setAll(e.target.checked)} />
                  Apply to all voice channels and replace{' '}
                  {custom.length === 1 ? 'one custom bitrate' : custom.length + ' custom bitrates'}
                </label>
              )}
            </section>
            <section aria-label="Screen sharing">
              <div className="sq-heading">
                <MonitorUp />
                <h3>Screen sharing</h3>
                <span>{preset?.title ?? 'Custom'}</span>
              </div>
              <div className="sq-presets" role="group" aria-label="Stream presets">
                {presets.map(({ title, detail, icon: Icon, value }) => {
                  const pst = streamPresetState(features, value)
                  if (pst === 'hidden') return null
                  const blocked = pst !== 'enabled'
                  return (
                    <button
                      type="button"
                      aria-label={title}
                      aria-pressed={preset?.title === title}
                      disabled={blocked}
                      title={blocked ? featureMessage(pst, title) : undefined}
                      key={title}
                      onClick={() => setShare(value)}
                    >
                      {pst === 'locked' ? (
                        <LockKeyhole size={19} />
                      ) : pst === 'disabled' ? (
                        <Ban size={19} />
                      ) : (
                        <Icon size={19} />
                      )}
                      {preset?.title === title && <Check className="sq-tick" size={14} />}
                      <strong>{title}</strong>
                      <small>{pst === 'disabled' ? 'Unavailable' : detail}</small>
                    </button>
                  )
                })}
              </div>
              <StreamQualityFields value={stream ?? local} change={setShare} />
              <p>
                {!stream
                  ? manager
                    ? 'Personal uses each member’s own settings. Adjust a value above to set a shared default.'
                    : 'Personal uses each member’s own settings. Your current values are shown above.'
                  : (stream.priority === 'motion'
                      ? 'Motion favors smooth playback.'
                      : 'Detail keeps text sharp.') + ' Members can adjust these defaults before each share.'}
              </p>
            </section>
          </fieldset>
          <AddonsSection
            server={server}
            manager={manager}
            users={users}
            lucidOwner={lucidOwner}
            clientId={spotifyClientId}
            refresh={refresh}
          />
          <fieldset className="sq-danger" disabled={busy}>
            <section aria-label={owner ? 'Ownership' : 'Membership'}>
              <div className="sq-heading">
                <TriangleAlert />
                <h3>{owner ? 'Ownership' : 'Membership'}</h3>
              </div>
              {owner ? (
                <>
                  <div className="sq-action">
                    <Crown />
                    <div>
                      <strong>Transfer ownership</strong>
                      <p>
                        {candidates.length
                          ? 'Make another member the owner. You stay on as an admin.'
                          : 'Invite someone first. Ownership can only go to a member.'}
                      </p>
                    </div>
                    {step !== 'transfer' && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={!candidates.length}
                        onClick={() => begin('transfer')}
                      >
                        Transfer…
                      </button>
                    )}
                  </div>
                  {step === 'transfer' && (
                    <div className="sq-confirm">
                      <label>
                        New owner
                        <select
                          autoFocus
                          value={heir ?? ''}
                          onChange={(e) => {
                            clearError()
                            setHeir(Number(e.target.value) || undefined)
                          }}
                        >
                          <option value="" disabled>
                            Choose a member
                          </option>
                          {candidates.map(({ user, role }) => (
                            <option key={user.id} value={user.id}>
                              {user.displayName} · @{user.username}
                              {role === 'admin' ? ' · Admin' : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      {successor && (
                        <p>
                          {successor.displayName} becomes the owner of {server.name}. You become an admin, and
                          only the new owner can make you owner again.
                        </p>
                      )}
                      <div className="sq-confirm-actions">
                        <button type="button" className="secondary" onClick={() => begin()}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="primary"
                          disabled={!successor}
                          onClick={() =>
                            successor && run('transfer', { serverId: server.id, userId: successor.id })
                          }
                        >
                          {busy ? 'Transferring…' : 'Transfer ownership'}
                        </button>
                      </div>
                    </div>
                  )}
                  {server.protected ? (
                    <p className="sq-note">
                      The first server cannot be deleted. Transferring ownership also transfers control of VIP
                      grants.
                    </p>
                  ) : (
                    <>
                      <div className="sq-action">
                        <Trash2 />
                        <div>
                          <strong>Delete server</strong>
                          <p>Deletes every channel, message and file for everyone. This can’t be undone.</p>
                        </div>
                        {step !== 'delete' && (
                          <button type="button" className="sq-destroy" onClick={() => begin('delete')}>
                            Delete…
                          </button>
                        )}
                      </div>
                      {step === 'delete' && (
                        <div className="sq-confirm">
                          <label>
                            Type <b>{server.name}</b> to confirm
                            <input
                              autoFocus
                              value={typed}
                              spellCheck={false}
                              autoComplete="off"
                              aria-label={'Type ' + server.name + ' to confirm'}
                              onChange={(e) => {
                                clearError()
                                setTyped(e.target.value)
                              }}
                              onKeyDown={(e) => {
                                // Enter would otherwise submit the settings form.
                                if (e.key !== 'Enter') return
                                e.preventDefault()
                                destroy()
                              }}
                            />
                          </label>
                          <div className="sq-confirm-actions">
                            <button type="button" className="secondary" onClick={() => begin()}>
                              Cancel
                            </button>
                            <button type="button" className="sq-destroy" disabled={!named} onClick={destroy}>
                              {busy ? 'Deleting…' : 'Delete server'}
                            </button>
                          </div>
                        </div>
                      )}
                      <p className="sq-note">
                        To leave this server, transfer ownership or delete the server first.
                      </p>
                    </>
                  )}
                </>
              ) : (
                <>
                  <div className="sq-action">
                    <DoorOpen />
                    <div>
                      <strong>Leave server</strong>
                      <p>You’ll need a new invite to join again.</p>
                    </div>
                    {step !== 'leave' && (
                      <button type="button" className="sq-destroy" onClick={() => begin('leave')}>
                        Leave…
                      </button>
                    )}
                  </div>
                  {step === 'leave' && (
                    <div className="sq-confirm">
                      <p>
                        Leave {server.name}? Your server profile and boosts here are removed, and you’re
                        disconnected from its voice channels.
                      </p>
                      <div className="sq-confirm-actions">
                        <button type="button" className="secondary" autoFocus onClick={() => begin()}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="sq-destroy"
                          onClick={() => run('leave', { serverId: server.id })}
                        >
                          {busy ? 'Leaving…' : 'Leave server'}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </fieldset>
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <span>
            {manager
              ? 'Stream settings apply to the next share.'
              : 'Only the owner and admins can make changes.'}
          </span>
          <button type="button" className="secondary" disabled={busy} onClick={close}>
            {manager ? 'Cancel' : 'Done'}
          </button>
          {manager && (
            <button className="primary" disabled={busy || !dirty}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          )}
        </footer>
      </form>
    </dialog>
  )
}
