import { Activity } from './activity'
import { ListeningCard } from './SongLine'
import { useState, useRef, useEffect, type ReactNode, type CSSProperties } from 'react'
import {
  UserRoundPen,
  AudioLines,
  Ban,
  CalendarDays,
  Camera,
  CircleDashed,
  Globe2,
  ImagePlus,
  LoaderCircle,
  LockKeyhole,
  Palette,
  PenLine,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react'
import type { User, Look } from './model'
import { Avatar, DisplayName, lightColor, Picture } from './Avatar'
import { SceneOptions, FrameOptions, EffectOptions, ProfileThemeOptions } from './ProfileGallery'
import { EntranceOptions } from './ProfileEntrance'
import { uploadPicture } from './pictures'
import { ProfileBanner, themes } from './ProfileArt'
import { RoleBadge } from './RoleBadge'
import { FeatureGuard, FeatureNotice, optionLabel, useFeature } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { stopPreviewSound } from './soundPlayer'
import './server-settings.css'
import './profile.css'

type Scope = 'global' | 'server'
type ImageKey = 'avatar' | 'banner' | 'background'
type Props = {
  user: User
  own: boolean
  // Opened from the dock: the window slides up above your own profile there.
  docked?: boolean
  startEditing?: boolean
  serverName?: string
  hasOverride: boolean
  scope: Scope
  onScope: (scope: Scope) => void
  onSave: (look: Look | null) => Promise<void>
  onClose: () => void
  children?: ReactNode
}

const shots = [
  ['avatar', 'Avatar', 'Square'],
  ['banner', 'Banner', 'Wide, 3:1'],
  ['background', 'Background', 'Portrait'],
] as const
const tabs = [
  ['Details', UserRound],
  ['Artwork', Palette],
  ['Frames', CircleDashed],
  ['Effects', Sparkles],
  ['Entrance', AudioLines],
] as const
export async function readPhoto(
  file: File,
  allowGif: boolean,
  gifState: 'enabled' | 'locked' | 'disabled' | 'hidden',
) {
  const maxBytes = 8 * 1024 * 1024
  if (file.size > maxBytes) throw Error('Choose an image up to 8 MB.')
  if (file.type === 'image/gif' && !allowGif)
    throw Error(featureMessage(gifState, 'Animated GIF profile media'))
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type))
    throw Error('Choose a PNG, JPG, WebP or GIF.')
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Could not read the file.'))
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = src
  await image.decode().catch(() => {
    throw Error('Could not open this image. Try another file.')
  })
  return src
}

function presentation(user: User) {
  const {
    displayName,
    status,
    bio = '',
    pronouns = '',
    accent = '',
    color = '',
    avatar = '',
    banner = '',
    background = '',
    scene = '',
    effect = '',
    decoration = '',
    nameStyle = '',
    entranceSound = '',
  } = user
  return {
    displayName,
    status,
    bio,
    pronouns,
    accent,
    color,
    avatar,
    banner,
    background,
    scene,
    effect,
    decoration,
    nameStyle,
    entranceSound,
  }
}

function scheme(look: Look) {
  return {
    '--pc-accent': lightColor(look.accent || themes[0][1]),
    '--pc-base': look.color || themes[0][2],
  } as CSSProperties
}

export function ProfileCard({
  user,
  controls,
  preview,
  compact,
  children,
}: {
  compact?: boolean
  user: User
  controls?: ReactNode
  preview?: boolean
  children?: ReactNode
}) {
  const size = compact || preview ? 72 : 84
  const joined = user.joined
    ? new Date(user.joined).toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })
    : ''
  return (
    <article className="pc-card" style={scheme(user)} aria-label={preview ? 'Live preview' : 'Profile card'}>
      {user.background && <Picture className="pc-image pc-wall" picture={user.background} />}
      <div className="pc-cover">
        <ProfileBanner user={user} />
        {controls}
      </div>
      <div className="pc-content">
        <div className="pc-overlap">
          <div className="pc-portrait">
            <Avatar user={user} size={size} />
            <span
              className="pc-availability"
              data-online={user.online}
              title={user.online ? 'Online' : 'Offline'}
            />
          </div>
          {user.status?.trim() && (
            <div className="pc-status" dir="auto">
              {user.status}
            </div>
          )}
        </div>
        <div className="pc-title">
          <h2>
            <DisplayName user={user} />
          </h2>
          {user.role && <RoleBadge role={user.role} />}
        </div>
        <div className="pc-handle">
          <span>@{user.username}</span>
          {user.pronouns?.trim() && (
            <>
              <i />
              <span dir="auto">{user.pronouns}</span>
            </>
          )}
        </div>
        {(user.game || (!user.online && user.lastSeen)) && (
          <div className="game-detail">
            <Activity user={user} detail />
          </div>
        )}
        <ListeningCard user={user} />
        <div className="pc-info">
          {user.bio?.trim() && (
            <div className="pc-biography">
              <h3>About me</h3>
              <div dir="auto">{user.bio}</div>
            </div>
          )}
          <div className="pc-meta">
            <span className="pc-presence" data-online={user.online}>
              {user.online ? 'Online' : 'Offline'}
            </span>
            {joined && (
              <span>
                <CalendarDays size={14} />
                Joined {joined}
              </span>
            )}
          </div>
        </div>
        {children}
      </div>
    </article>
  )
}

function Artwork({
  look,
  vip,
  change,
  pick,
}: {
  look: Look
  vip?: boolean
  change: (updates: Look) => void
  pick: (key: ImageKey) => void
}) {
  const avatarState = useFeature('profile.avatar')
  const bannerState = useFeature('profile.banner')
  const backgroundState = useFeature('profile.background')
  const gifState = useFeature('profile.animatedMedia')
  const scenesState = useFeature('profile.scenes')
  const colorsState = useFeature('profile.colors')
  const shotStates: Record<ImageKey, 'enabled' | 'locked' | 'disabled' | 'hidden'> = {
    avatar: avatarState,
    banner: bannerState,
    background: backgroundState,
  }
  const visibleShots = shots.filter(([key]) => shotStates[key] !== 'hidden')
  const accent = look.accent || themes[0][1]
  const color = look.color || themes[0][2]
  return (
    <>
      {visibleShots.length > 0 && (
        <>
          <h3>Profile images</h3>
          <div className="pc-image-grid">
            {visibleShots.map(([key, label, shape]) => {
              const st = shotStates[key]
              const blocked = st !== 'enabled'
              return (
                <div className="pc-upload" key={key}>
                  <button
                    type="button"
                    aria-label={'Upload ' + key}
                    disabled={blocked}
                    title={blocked ? featureMessage(st, label) : undefined}
                    onClick={() => pick(key)}
                  >
                    <div>
                      {look[key] ? (
                        <Picture picture={look[key]} className="pc-image" />
                      ) : st === 'locked' ? (
                        <LockKeyhole size={19} />
                      ) : st === 'disabled' ? (
                        <Ban size={19} />
                      ) : (
                        <ImagePlus size={19} />
                      )}
                    </div>
                    <strong>{label}</strong>
                    <small>
                      {st === 'locked'
                        ? 'Locked'
                        : st === 'disabled'
                          ? 'Unavailable'
                          : look[key]
                            ? 'Replace'
                            : shape}
                    </small>
                  </button>
                  {look[key] && (
                    <button
                      type="button"
                      aria-label={'Remove ' + key}
                      title={'Remove ' + key}
                      onClick={() => change({ [key]: '' })}
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          {visibleShots.some(([k]) => shotStates[k] === 'disabled') && <FeatureNotice state="disabled" />}
          <p className="pc-help">
            {gifState === 'enabled'
              ? 'Use PNG, JPG, WebP or animated GIF, up to 8 MB each.'
              : 'Use PNG, JPG or WebP, up to 8 MB each.'}
          </p>
          {gifState !== 'enabled' && gifState !== 'hidden' && (
            <FeatureNotice state={gifState} label="Animated GIF profile media" />
          )}
        </>
      )}
      <FeatureGuard state={scenesState} label="Animated banner scenes">
        <SceneOptions look={look} vip={vip} change={change} />
      </FeatureGuard>
      <FeatureGuard state={colorsState} label="Profile color themes">
        <h3>Color themes</h3>
        <ProfileThemeOptions look={look} change={change} />
        <div className="pc-pair">
          <label>
            <input type="color" value={accent} onChange={(e) => change({ accent: e.currentTarget.value })} />
            Accent
          </label>
          <label>
            <input type="color" value={color} onChange={(e) => change({ color: e.currentTarget.value })} />
            Base
          </label>
        </div>
      </FeatureGuard>
    </>
  )
}

export default function Profile({
  user,
  own,
  docked,
  startEditing,
  serverName,
  hasOverride,
  scope,
  onScope,
  onSave,
  onClose,
  children,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const key = useRef<ImageKey>('avatar')
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [drafts, setDrafts] = useState<Partial<Record<Scope, Look>>>({})
  const [edit, editing] = useState(own && !!startEditing)
  const [tab, go] = useState<(typeof tabs)[number][0]>('Details')
  const avatarState = useFeature('profile.avatar')
  const gifState = useFeature('profile.animatedMedia')
  const serverProfileState = useFeature('profile.serverProfiles')
  const bioState = useFeature('profile.bioAndPronouns')
  const framesState = useFeature('profile.frames')
  const effectsState = useFeature('profile.effects')
  const nameStylesState = useFeature('profile.nameStyles')
  const bannerState = useFeature('profile.banner')
  const backgroundState = useFeature('profile.background')
  const scenesState = useFeature('profile.scenes')
  const colorsState = useFeature('profile.colors')
  const customSoundsState = useFeature('audio.customSounds')
  const visibleTabs = tabs.filter(([name]) => {
    if (name === 'Artwork')
      return [avatarState, bannerState, backgroundState, scenesState, colorsState].some((s) => s !== 'hidden')
    if (name === 'Frames') return framesState !== 'hidden'
    if (name === 'Effects') return effectsState !== 'hidden' || nameStylesState !== 'hidden'
    if (name === 'Entrance') return customSoundsState !== 'hidden'
    return true
  })
  const activeTab = visibleTabs.some(([name]) => name === tab) ? tab : 'Details'
  const look = drafts[scope] ?? presentation(user)
  const preview = { ...user, ...look, displayName: look.displayName?.trim() || user.username }
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    // Otherwise the first control opens with a focus ring.
    el.focus()
    return () => {
      stopPreviewSound()
      el.close()
    }
  }, [])
  function change(updates: Look) {
    setDrafts((prev) => ({ ...prev, [scope]: { ...look, ...updates } }))
    warn('')
  }
  function toggleEdit(next: boolean) {
    warn('')
    editing(next)
    go('Details')
    if (!next) setDrafts({})
  }
  async function run(task: () => Promise<void>) {
    warn('')
    working(true)
    try {
      await task()
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Could not save your changes. Please try again.')
    } finally {
      working(false)
    }
  }
  function pick(field: ImageKey) {
    key.current = field
    file.current?.click()
  }
  async function save() {
    const final = { ...look }
    await Promise.all(
      shots.map(async ([field]) => {
        const value = look[field]
        if (value?.startsWith('data:')) final[field] = await uploadPicture(value)
      }),
    )
    await onSave(final)
    setDrafts((prev) => ({ ...prev, [scope]: undefined }))
    editing(false)
    go('Details')
  }
  const scopePicker =
    serverName && (!edit || serverProfileState !== 'hidden') ? (
      <label className="pc-scope">
        <Globe2 size={15} />
        <select
          aria-label="Profile scope"
          disabled={busy}
          value={scope}
          onChange={(e) => {
            warn('')
            onScope(e.currentTarget.value as Scope)
          }}
        >
          <option value="global">Global profile</option>
          <option value="server" disabled={edit && serverProfileState !== 'enabled'}>
            {edit ? optionLabel(serverName, serverProfileState) : serverName}
          </option>
        </select>
      </label>
    ) : null
  const close = (
    <button className="pc-close" type="button" onClick={onClose} disabled={busy} aria-label="Close profile">
      <X size={18} />
    </button>
  )
  const problem = error && (
    <div className="pc-error" role="alert">
      {error}
    </div>
  )
  const reset = scope === 'server' && hasOverride && (
    <button
      type="button"
      className="pc-reset"
      disabled={busy}
      onClick={() =>
        run(async () => {
          await onSave(null)
          setDrafts((prev) => ({ ...prev, server: undefined }))
          editing(false)
        })
      }
    >
      Use global profile
    </button>
  )
  return (
    <dialog
      className={'pc-dialog' + (docked ? ' pc-docked' : '')}
      ref={dialog}
      tabIndex={-1}
      aria-label={edit ? 'Edit profile' : 'Profile'}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) onClose()
      }}
      onMouseDown={(e) => {
        if (e.target === dialog.current && !busy) onClose()
      }}
    >
      {edit ? (
        <form
          className="pc-editor"
          style={scheme(look)}
          onSubmit={(e) => {
            e.preventDefault()
            void run(save)
          }}
        >
          <header>
            <span className="pc-head-icon" aria-hidden>
              <UserRoundPen size={19} />
            </span>
            <div>
              <h2>Edit profile</h2>
              <p>
                {scope === 'server'
                  ? 'Your look in ' + serverName + ' only.'
                  : 'How people see you across Lucid.'}
              </p>
            </div>
            {scopePicker}
            {close}
          </header>
          <aside>
            <div className="pc-preview-header">
              <h3>Live preview</h3>
              {tab === 'Frames' && (
                <div className="pc-frame-mini">
                  Voice list
                  <Avatar size={22} user={preview} />
                </div>
              )}
            </div>
            <ProfileCard preview user={preview} />
          </aside>
          <div className="pc-settings">
            <nav
              className="sq-tabs"
              aria-label="Profile options"
              style={
                {
                  '--sq-tabs': visibleTabs.length,
                  '--sq-tab': visibleTabs.findIndex(([name]) => name === activeTab),
                } as CSSProperties
              }
            >
              {visibleTabs.map(([name, Icon]) => {
                const locked =
                  (name === 'Frames' && framesState === 'locked') ||
                  (name === 'Effects' && effectsState === 'locked' && nameStylesState === 'locked') ||
                  (name === 'Entrance' && customSoundsState === 'locked')
                return (
                  <button key={name} type="button" aria-pressed={activeTab === name} onClick={() => go(name)}>
                    {locked ? <LockKeyhole size={14} /> : <Icon size={15} />}
                    {name}
                  </button>
                )
              })}
            </nav>
            <fieldset disabled={busy} key={scope + activeTab}>
              {activeTab === 'Details' && (
                <>
                  <h3>Picture and name</h3>
                  <div className="pc-panel pc-details">
                    {avatarState !== 'hidden' && (
                      <button
                        className="pc-edit-photo"
                        type="button"
                        aria-label="Upload avatar"
                        disabled={avatarState !== 'enabled'}
                        title={
                          avatarState !== 'enabled'
                            ? featureMessage(avatarState, 'Custom avatar upload')
                            : undefined
                        }
                        onClick={() => pick('avatar')}
                      >
                        <Avatar user={preview} size={52} />
                        {avatarState === 'locked' ? (
                          <LockKeyhole size={19} />
                        ) : avatarState === 'disabled' ? (
                          <Ban size={19} />
                        ) : (
                          <Camera size={19} />
                        )}
                      </button>
                    )}
                    <label>
                      Display name
                      <input
                        name="displayName"
                        required
                        value={look.displayName || ''}
                        maxLength={48}
                        onChange={(e) => change({ displayName: e.currentTarget.value })}
                      />
                    </label>
                  </div>
                  <FeatureGuard state={bioState} label="Bio, pronouns and custom status">
                    <h3>About you</h3>
                    <div className="pc-panel pc-about">
                      <label>
                        Pronouns
                        <input
                          name="pronouns"
                          maxLength={40}
                          placeholder="How should people refer to you?"
                          value={look.pronouns || ''}
                          onChange={(e) => change({ pronouns: e.currentTarget.value })}
                        />
                      </label>
                      <label>
                        Custom status
                        <input
                          name="status"
                          maxLength={100}
                          placeholder="What are you up to?"
                          value={look.status || ''}
                          onChange={(e) => change({ status: e.currentTarget.value })}
                        />
                      </label>
                      <label>
                        About me
                        <span className="pc-length">{look.bio?.length || 0} / 320</span>
                        <textarea
                          name="bio"
                          maxLength={320}
                          placeholder="Tell friends a little about yourself"
                          value={look.bio || ''}
                          onChange={(e) => change({ bio: e.currentTarget.value })}
                        />
                      </label>
                    </div>
                  </FeatureGuard>
                </>
              )}
              {activeTab === 'Artwork' && <Artwork look={look} vip={user.vip} change={change} pick={pick} />}
              {activeTab === 'Frames' && (
                <FeatureGuard state={framesState} label="Avatar frames">
                  <FrameOptions user={preview} change={change} />
                </FeatureGuard>
              )}
              {activeTab === 'Effects' && <EffectOptions user={preview} change={change} />}
              {activeTab === 'Entrance' && (
                <FeatureGuard state={customSoundsState} label="Entrance sounds">
                  <EntranceOptions look={look} change={change} />
                </FeatureGuard>
              )}
            </fieldset>
            <input
              ref={file}
              type="file"
              hidden
              accept={
                gifState === 'enabled'
                  ? 'image/png,image/jpeg,image/gif,image/webp'
                  : 'image/png,image/jpeg,image/webp'
              }
              onChange={(e) => {
                const selected = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                const field = key.current
                if (selected)
                  void run(async () =>
                    change({ [field]: await readPhoto(selected, gifState === 'enabled', gifState) }),
                  )
              }}
            />
          </div>
          <footer>
            {problem || reset}
            <button type="button" className="pc-cancel" disabled={busy} onClick={() => toggleEdit(false)}>
              Cancel
            </button>
            <button className="primary" disabled={busy || !look.displayName?.trim()}>
              {busy && <LoaderCircle className="pc-loader" size={16} />}Save changes
            </button>
          </footer>
        </form>
      ) : (
        <div className="pc-view">
          <ProfileCard
            user={user}
            compact={docked}
            controls={
              <div className="pc-controls">
                {scopePicker}
                {close}
              </div>
            }
          >
            <div className="pc-actions">
              {own && (
                <button type="button" className="pc-edit" onClick={() => toggleEdit(true)}>
                  <PenLine size={15} />
                  Edit profile
                </button>
              )}
              {children}
            </div>
            {problem}
          </ProfileCard>
        </div>
      )}
    </dialog>
  )
}
