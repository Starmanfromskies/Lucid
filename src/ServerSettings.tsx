import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AudioLines,
  Ban,
  Blocks,
  Camera,
  Check,
  Crown,
  DoorOpen,
  Gamepad2,
  Leaf,
  LockKeyhole,
  MonitorUp,
  RefreshCw,
  ScanLine,
  Settings,
  Trash2,
  UserRound,
  X,
} from 'lucide-react'
import type { MediaNode, Server, StreamQuality, User } from './model'
import { StreamQualityFields, streamPresetState } from './StreamQualityFields'
import { sameStream, streamPresets } from './streamQuality'
import { localStreamQuality } from './Voice'
import { FeatureNotice, useFeature, useFeatures } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { ServerIcon } from './ServerIcon'
import { readPhoto } from './Profile'
import { uploadPicture } from './pictures'
import { AddonsSection, useShownAddons } from './Addons'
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
type Page = 'General' | 'Voice' | 'Screen sharing' | 'Add-ons'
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
  busy: working,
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
  const [sending, send] = useState(false)
  const busy = working || sending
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
  const [page, turn] = useState<Page>('General')
  const hasAddons = useShownAddons(server, manager).length > 0
  const pages = (
    [
      ['General', Settings],
      ['Voice', AudioLines],
      ['Screen sharing', MonitorUp],
      ['Add-ons', Blocks],
    ] as const
  ).filter(([title]) => title !== 'Add-ons' || hasAddons)
  const [local] = useState(localStreamQuality)
  const features = useFeatures()
  const highVoiceState = useFeature('audio.highBitrate')
  const [name, rename] = useState<string>()
  // A new picture stays on this PC until the changes are saved.
  const [photo, setPhoto] = useState<string>()
  const [about, setAbout] = useState<string>()
  const [problem, warn] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const pageState = useFeature('app.serverPage')
  const gifState = useFeature('profile.animatedMedia')
  const face = photo ?? server.picture
  // Missing on a core without server pages.
  const hasPage = server.bio !== undefined && pageState !== 'hidden'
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
  function discard() {
    clearError()
    warn('')
    rename(undefined)
    setPhoto(undefined)
    setAbout(undefined)
    setRegion(undefined)
    setRate(undefined)
    setShare(undefined)
    setAll(false)
  }
  if (photo !== undefined && photo !== (server.picture ?? '')) changes.picture = photo
  if (about !== undefined && about.trim() !== (server.bio ?? '')) changes.bio = about.trim()
  async function submit() {
    if (busy || !manager || !dirty || nameless) return
    warn('')
    const fields = { ...changes }
    if (photo?.startsWith('data:')) {
      send(true)
      try {
        fields.picture = await uploadPicture(photo)
        setPhoto(fields.picture as string)
      } catch (e) {
        warn(e instanceof Error ? e.message : 'Could not upload the picture. Please try again.')
        return
      } finally {
        send(false)
      }
    }
    save({ serverId: server.id, ...fields })
  }
  const nameless = changes.name === ''
  const dirty = Object.keys(changes).length > 0
  const place = region ?? server.nodeId ?? -1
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
          void submit()
        }}
      >
        <header>
          <ServerIcon name={server.name} picture={face} />
          <div>
            <h2 id="sq-title">
              <span className="sq-sr">Server settings: </span>
              <bdi>{server.name}</bdi>
            </h2>
            <p>
              {server.members.length} {server.members.length === 1 ? 'member' : 'members'} · {rooms.length}{' '}
              voice {rooms.length === 1 ? 'room' : 'rooms'}
              {!manager && ' · Only the owner and admins can make changes'}
            </p>
          </div>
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
        <nav
          className="sq-tabs"
          aria-label="Server settings sections"
          style={
            { '--sq-tabs': pages.length, '--sq-tab': pages.findIndex(([t]) => t === page) } as CSSProperties
          }
        >
          {pages.map(([title, Icon]) => (
            <button
              key={title}
              type="button"
              aria-current={page === title ? 'page' : undefined}
              onClick={() => turn(title)}
            >
              <Icon />
              {title}
            </button>
          ))}
        </nav>
        <div className="sq-scroll" data-page={page} data-dirty={(manager && dirty) || undefined}>
          <div hidden={page !== 'General'}>
            <fieldset disabled={busy || !manager}>
              <div className="sq-card sq-page">
                {hasPage && (
                  <div className="sq-photo">
                    <button
                      type="button"
                      aria-label="Choose a server picture"
                      title={
                        pageState === 'enabled'
                          ? 'Choose a picture'
                          : featureMessage(pageState, 'Server picture')
                      }
                      disabled={pageState !== 'enabled'}
                      onClick={() => file.current?.click()}
                    >
                      <ServerIcon name={server.name} picture={face} />
                      <Camera />
                    </button>
                    {face && manager && (
                      <button type="button" className="sq-unphoto" onClick={() => setPhoto('')}>
                        Remove
                      </button>
                    )}
                    <input
                      ref={file}
                      type="file"
                      hidden
                      accept={
                        gifState === 'enabled'
                          ? 'image/png,image/jpeg,image/gif,image/webp'
                          : 'image/png,image/jpeg,image/webp'
                      }
                      onChange={async (e) => {
                        const chosen = e.currentTarget.files?.[0]
                        e.currentTarget.value = ''
                        if (!chosen) return
                        warn('')
                        try {
                          setPhoto(await readPhoto(chosen, gifState === 'enabled', gifState))
                        } catch (e) {
                          warn((e as Error).message)
                        }
                      }}
                    />
                  </div>
                )}
                <div>
                  <label>
                    Server name
                    <input
                      required
                      maxLength={48}
                      value={manager ? (name ?? server.name) : server.name}
                      onChange={(e) => rename(e.target.value)}
                    />
                  </label>
                  {hasPage && (
                    <label>
                      <span className="sq-label">
                        Bio <small>{(about ?? server.bio ?? '').length} / 320</small>
                      </span>
                      <textarea
                        rows={3}
                        maxLength={320}
                        dir="auto"
                        placeholder={manager ? 'What is this server about?' : 'No bio yet'}
                        disabled={pageState !== 'enabled'}
                        value={about ?? server.bio ?? ''}
                        onChange={(e) => setAbout(e.target.value)}
                      />
                    </label>
                  )}
                  {hasPage && pageState !== 'enabled' && (
                    <FeatureNotice state={pageState} label="Server picture and bio" />
                  )}
                </div>
              </div>
            </fieldset>
            <fieldset className="sq-danger" disabled={busy}>
              <section aria-label={owner ? 'Ownership' : 'Membership'}>
                <h3>{owner ? 'Ownership' : 'Membership'}</h3>
                <div className="sq-card">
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
                              {successor.displayName} becomes the owner of {server.name}. You become an admin,
                              and only the new owner can make you owner again.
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
                        <p className="sq-note">The first server cannot be deleted.</p>
                      ) : (
                        <>
                          <div className="sq-action">
                            <Trash2 />
                            <div>
                              <strong>Delete server</strong>
                              <p>
                                Deletes every channel, message and file for everyone. This can’t be undone.
                              </p>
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
                                <button
                                  type="button"
                                  className="sq-destroy"
                                  disabled={!named}
                                  onClick={destroy}
                                >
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
                </div>
              </section>
            </fieldset>
          </div>
          <fieldset hidden={page !== 'Voice'} disabled={busy || !manager}>
            <section aria-label="Voice quality">
              <h3>Voice quality</h3>
              <div>
                <div className="sq-rates" role="radiogroup" aria-label="Voice bitrate">
                  {rates.map((n) => {
                    const st = n > 96 ? highVoiceState : 'enabled'
                    if (st === 'hidden' && n !== bitrate) return null
                    const blocked = st !== 'enabled' && n !== bitrate
                    return (
                      <label key={n} title={blocked ? featureMessage(st, n + ' kbps') : undefined}>
                        <input
                          type="radio"
                          name="voice-bitrate"
                          aria-label={n + ' kbps'}
                          checked={bitrate === n}
                          disabled={blocked}
                          onChange={() => setRate(n)}
                        />
                        <strong>{n}</strong>
                        <small>{blocked ? <LockKeyhole size={12} /> : 'kbps'}</small>
                      </label>
                    )
                  })}
                </div>
                {highVoiceState !== 'enabled' && highVoiceState !== 'hidden' && (
                  <FeatureNotice state={highVoiceState} label="High voice bitrate (128–256 kbps)" />
                )}
                {custom.length > 0 && manager && (
                  <label className="sq-all">
                    <input type="checkbox" checked={applyAll} onChange={(e) => setAll(e.target.checked)} />
                    Apply to all voice rooms and replace{' '}
                    {custom.length === 1 ? 'one custom bitrate' : custom.length + ' custom bitrates'}
                  </label>
                )}
              </div>
              <p>
                {inherited === rooms.length
                  ? 'All voice rooms use this bitrate. Changes take effect during calls.'
                  : inherited === 0
                    ? 'New rooms will use this bitrate. Existing rooms have custom settings.'
                    : inherited +
                      ' of ' +
                      rooms.length +
                      ' rooms use this bitrate. Changes take effect during calls.'}
              </p>
            </section>
            {!!nodes?.length && (
              <section aria-label="Call server">
                <h3>
                  Call server
                  {ping !== null && (
                    <span title="Current voice server round-trip time">This call: {ping} ms</span>
                  )}
                  <button type="button" className="sq-refresh" onClick={refreshPings}>
                    <RefreshCw />
                    Refresh
                  </button>
                </h3>
                {/* One list for choosing the place and reading its latency. */}
                <div className="sq-places" role="radiogroup" aria-label="Call server">
                  {[{ id: -1, name: 'Automatic', online: true }, ...nodes].map((n) => (
                    <label key={n.id}>
                      <input
                        type="radio"
                        name="call-server"
                        checked={place === n.id}
                        onChange={() => setRegion(n.id)}
                      />
                      <span>{n.name}</span>
                      <small data-good={(n.id > -1 && n.online && !!pings[n.id]) || undefined}>
                        {n.id === -1
                          ? 'Best server'
                          : !n.online
                            ? 'Offline'
                            : pings[n.id]
                              ? pings[n.id] + ' ms'
                              : 'Unreachable'}
                      </small>
                    </label>
                  ))}
                </div>
                <p>New calls use this server when it can be reached. Latency is measured from this PC.</p>
              </section>
            )}
          </fieldset>
          <fieldset hidden={page !== 'Screen sharing'} disabled={busy || !manager}>
            <section aria-label="Screen sharing">
              <h3>
                Default quality
                {!preset && <span>Custom</span>}
              </h3>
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
              <div className="sq-card">
                <StreamQualityFields value={stream ?? local} change={setShare} />
              </div>
              <p>
                {!stream
                  ? manager
                    ? 'Personal uses each member’s own settings. Adjust a value above to set a shared default.'
                    : 'Personal uses each member’s own settings. Your current values are shown above.'
                  : (stream.priority === 'motion'
                      ? 'Motion favors smooth playback.'
                      : 'Detail keeps text sharp.') +
                    ' Members can adjust these defaults before each share.'}{' '}
                Changes apply to the next share.
              </p>
            </section>
          </fieldset>
          <div hidden={page !== 'Add-ons'}>
            <AddonsSection
              server={server}
              manager={manager}
              users={users}
              lucidOwner={lucidOwner}
              clientId={spotifyClientId}
              refresh={refresh}
            />
          </div>
        </div>
        {(problem || error) && <div role="alert">{problem || error}</div>}
        {manager && (
          <footer data-open={dirty || undefined} inert={!dirty}>
            <span>{nameless ? 'The server needs a name.' : 'You have unsaved changes.'}</span>
            <button type="button" className="secondary" disabled={busy} onClick={discard}>
              Discard
            </button>
            <button className="primary" disabled={busy || !dirty || nameless}>
              {busy ? 'Saving…' : 'Save changes'}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  )
}
