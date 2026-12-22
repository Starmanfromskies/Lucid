import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  AtSign,
  Ban,
  Check,
  CircleAlert,
  CornerUpLeft,
  Download,
  FileText,
  Hash,
  Image as ImageIcon,
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  PinOff,
  Reply,
  Search,
  Smile,
  Sparkles,
  Sticker,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { api } from './api'
import { useMessageHistory, errorText, type Message } from './useMessageHistory'
import { useLaunchReady } from './Launch'
import { Avatar, DisplayName } from './Avatar'
import { Expressions, Loop, type ExpressionKind } from './Expressions'
import { isGifVideoName, isLikelyVideoGifBytes } from './gifMedia'
import { saveLarge, sendLarge } from './transfers'
import type { User } from './model'
import { moods } from './expressions/catalog.json'
import { RoleBadge } from './RoleBadge'
import { useFeature } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { ChatMenu, type ChatMenuAnchor } from './ChatMenu'
import { useLongPress, useMobileWeb } from './useMobileWeb'
import './chat.css'

const inlineLimit = 8 * 1024 ** 2
type Props = {
  channel: { id: number; name: string; type: string; topic?: string }
  users: User[]
  me: number
  canManage?: boolean
  blocked?: 'self' | 'other'
  membersOpen?: boolean
  onMembers?: () => void
  onInvite?: () => void
  onCall?: () => void
  // Dock layout: closes the conversation panel.
  onClose?: () => void
  onTyping: (channelId: number) => void
}

const emojis =
  '👍 ❤️ 😂 🔥 🎉 🙌 😭 🤔 👀 😎 🤝 🫡 💀 💯 🤣 🥳 🙏 👋 🤯 😅 😍 🥹 🫶 👏 💚 🤩 🥰 🤗 😴 🤫 😮 😬 🥲 👎 🚀 ✅ 🎮 🎧 🐈 🍕'.split(
    ' ',
  )
const time = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
const fileSize = (n: number) =>
  n < 1024 ? n + ' B' : n < 1024 ** 2 ? Math.ceil(n / 1024) + ' KB' : (n / 1024 ** 2).toFixed(1) + ' MB'

function Icon({
  label,
  children,
  onClick,
  active,
  danger,
  disabled,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  active?: boolean
  danger?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className={'dc-icon' + (active ? ' dc-active' : '') + (danger ? ' dc-danger' : '')}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function EmojiPicker({
  onPick,
  onClose,
  onAnimated,
}: {
  onPick: (emoji: string) => void
  onClose: () => void
  onAnimated?: () => void
}) {
  const reaction = !onAnimated
  const superState = useFeature('chat.superReactions')
  const expressionsState = useFeature('chat.expressions')
  const panel = useRef<HTMLDivElement>(null)
  const [superMode, boost] = useState(false)
  useLayoutEffect(() => {
    const node = panel.current!
    const tools = node.closest('.dc-tools')
    if (!tools) {
      // The composer picker opens upward inside the chat, which clips anything above its top edge.
      const row = node.parentElement
      const chat = node.closest('.dc-chat')
      if (row && chat)
        node.style.maxHeight = row.getBoundingClientRect().top - chat.getBoundingClientRect().top - 17 + 'px'
      return
    }
    const place = () => {
      const box = tools.getBoundingClientRect()
      const below = box.bottom + 5
      const rawTop = below + node.offsetHeight < innerHeight ? below : box.top - node.offsetHeight - 5
      const maxLeft = Math.max(8, innerWidth - node.offsetWidth - 8)
      const maxTop = Math.max(8, innerHeight - node.offsetHeight - 8)
      node.style.left = Math.min(maxLeft, Math.max(8, box.right - node.offsetWidth)) + 'px'
      node.style.top = Math.min(maxTop, Math.max(8, rawTop)) + 'px'
    }
    place()
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [])
  useEffect(() => {
    const outside = (ev: PointerEvent) => {
      const target = ev.target as Element
      if (panel.current?.contains(target)) return
      if (panel.current?.parentElement?.contains(target.closest('[aria-label="Emoji"]'))) return
      onClose()
    }
    const escape = (ev: globalThis.KeyboardEvent) => {
      if (ev.defaultPrevented || document.querySelector('.st-page')) return
      if (ev.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [onClose])
  return (
    <div ref={panel} className="dc-picker" role="dialog" aria-label="Choose an emoji">
      {reaction && superState !== 'hidden' && (
        <button
          className="dc-boost"
          aria-pressed={superMode}
          disabled={superState !== 'enabled'}
          title={superState !== 'enabled' ? featureMessage(superState, 'Super reactions') : undefined}
          onClick={() => boost(!superMode)}
        >
          {superState === 'locked' ? (
            <LockKeyhole size={15} />
          ) : superState === 'disabled' ? (
            <Ban size={15} />
          ) : (
            <Sparkles size={16} />
          )}{' '}
          {superState === 'disabled' ? 'Unavailable' : 'Super reaction'}
        </button>
      )}
      {onAnimated && expressionsState !== 'hidden' && (
        <button
          className="dc-boost"
          disabled={expressionsState !== 'enabled'}
          title={
            expressionsState !== 'enabled' ? featureMessage(expressionsState, 'Animated emoji') : undefined
          }
          onClick={onAnimated}
        >
          {expressionsState === 'locked' ? (
            <LockKeyhole size={15} />
          ) : expressionsState === 'disabled' ? (
            <Ban size={15} />
          ) : (
            <Sparkles size={16} />
          )}{' '}
          {expressionsState === 'disabled' ? 'Unavailable' : 'Animated emoji'}
        </button>
      )}
      {emojis.map((e) => (
        <button
          key={e}
          onClick={() => {
            onPick(superMode ? '!' + e : e)
            onClose()
          }}
        >
          {e}
        </button>
      ))}
      {reaction &&
        moods.map((name, i) => (
          <button
            key={i}
            title={name}
            onClick={() => {
              onPick((superMode ? '!' : '') + ':e' + i + ':')
              onClose()
            }}
          >
            <Loop id={'emoji-' + i} name={name} />
          </button>
        ))}
    </div>
  )
}

function base64ToBytes(base64: string) {
  const raw = atob(base64)
  const bytes = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
  return bytes
}

const Attachment = memo(function Attachment({
  message,
  saveSeq = 0,
}: {
  message: Message
  saveSeq?: number
}) {
  const file = message.file!
  const [busy, setBusy] = useState(false)
  const [percent, progress] = useState(0)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  const [previewKind, setPreviewKind] = useState<'image' | 'video-gif' | null>(null)
  const [hidden, hide] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const previewUrl = useRef('')
  const lastSave = useRef(saveSeq)
  const loadRef = useRef<(show: boolean) => Promise<void>>(async () => {})
  const large = file.size > inlineLimit
  const image = /\.(png|jpe?g|gif|webp)$/i.exec(file.name)?.[1].toLowerCase().replace(/^jpg$/, 'jpeg')
  const videoExt = /\.(mp4|webm)$/i.exec(file.name)?.[1].toLowerCase()
  const knownVideoGif = !large && !!videoExt && isGifVideoName(file.name)
  const autoInspectMp4 = !large && videoExt === 'mp4' && !knownVideoGif
  const display =
    !large &&
    (image
      ? file.name.startsWith('sticker-')
        ? 'sticker'
        : file.name.startsWith('emoji-')
          ? 'emoji'
          : image === 'gif'
            ? 'gif'
            : null
      : knownVideoGif || previewKind === 'video-gif'
        ? 'gif'
        : null)
  const clearPreview = useCallback(() => {
    if (previewUrl.current) {
      URL.revokeObjectURL(previewUrl.current)
      previewUrl.current = ''
    }
    setPreview('')
    setPreviewKind(null)
  }, [])
  useEffect(() => clearPreview, [clearPreview])
  // Only request animations near the viewport. The fixed slot prevents scroll jumps.
  useEffect(() => {
    if ((!display && !autoInspectMp4) || hidden || preview || error || busy || !ref.current) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect()
          void load(true, autoInspectMp4)
        }
      },
      { rootMargin: '160px' },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [display, autoInspectMp4, hidden, preview, error, busy])
  async function load(show: boolean, silentOnly = false) {
    if (busy) return
    if (show && preview) {
      clearPreview()
      hide(true)
      return
    }
    setBusy(true)
    setError('')
    try {
      if (large) {
        progress(0)
        await saveLarge(message.id, file.name, progress)
        return
      }
      const { data } = await api<{ data: string }>('file', { messageId: message.id })
      if (show) {
        const bytes = base64ToBytes(data)
        if (videoExt) {
          if (silentOnly && !isLikelyVideoGifBytes(file.name, bytes)) {
            hide(true)
            return
          }
          hide(false)
          if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
          const url = URL.createObjectURL(new Blob([bytes], { type: 'video/' + videoExt }))
          previewUrl.current = url
          setPreviewKind('video-gif')
          setPreview(url)
        } else {
          hide(false)
          if (previewUrl.current) URL.revokeObjectURL(previewUrl.current)
          const url = URL.createObjectURL(new Blob([bytes], { type: 'image/' + image }))
          previewUrl.current = url
          setPreviewKind('image')
          setPreview(url)
        }
      } else await window.drift.save(file.name, data)
    } catch (e) {
      if (!silentOnly) setError(errorText(e))
      else hide(true)
    } finally {
      setBusy(false)
    }
  }
  loadRef.current = load
  useEffect(() => {
    if (saveSeq > lastSave.current) {
      lastSave.current = saveSeq
      void loadRef.current(false)
    }
  }, [saveSeq])
  return (
    <div ref={ref} className={display && !hidden && !error ? 'dc-media dc-' + display : ''}>
      <div className="dc-file">
        {busy ? <LoaderCircle className="dc-spin" /> : <FileText />}
        <span>
          {file.name}
          <small>{busy && large ? 'Saving ' + percent + '%' : fileSize(file.size)}</small>
        </span>
        {!large && (image || knownVideoGif || previewKind === 'video-gif') && (
          <Icon
            label={preview ? 'Hide preview' : 'Preview media'}
            active={!!preview}
            disabled={busy}
            onClick={() => load(true)}
          >
            <ImageIcon />
          </Icon>
        )}
        <Icon label="Save file" disabled={busy} onClick={() => load(false)}>
          <Download />
        </Icon>
      </div>
      {preview &&
        (previewKind === 'video-gif' ? (
          <video
            className="dc-preview"
            src={preview}
            aria-label={file.name}
            autoPlay
            loop
            muted
            playsInline
            disablePictureInPicture
            onError={() => {
              clearPreview()
              setError('Could not preview this GIF.')
            }}
          />
        ) : (
          <img
            className="dc-preview"
            src={preview}
            alt={file.name}
            decoding="async"
            loading="lazy"
            onError={() => {
              clearPreview()
              setError('Could not preview this file.')
            }}
          />
        ))}
      {error && (
        <div role="alert" className="dc-error">
          {error}
        </div>
      )}
    </div>
  )
})

// Parse links as text nodes. The desktop bridge opens web URLs in the default browser.
function richText(text: string) {
  return text
    .split(/(https?:\/\/[^\s<>"\u0000-\u001f]+|\*\*[^*\n]+\*\*|`[^`\n]+`|@[\p{L}\p{N}_.-]+)/giu)
    .map((part, i) => {
      if (i % 2 === 0) return part
      if (part.startsWith('@'))
        return (
          <span key={i} className="dc-mention">
            {part}
          </span>
        )
      if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
      if (part.startsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
      return (
        <button key={i} className="dc-link" onClick={() => window.drift.open(part)}>
          {part}
        </button>
      )
    })
}

type Mutation = 'delete' | 'react' | 'pin' | 'edit'
type RowCommand = {
  messageId: number
  action: 'edit' | 'react-picker' | 'react' | 'pin' | 'delete' | 'download'
  emoji?: string
  seq: number
}
const Row = memo(function Row({
  msg,
  user,
  parent,
  author,
  mine,
  canDelete,
  blocked,
  compact,
  refresh,
  reply,
  command,
}: {
  msg: Message
  user?: User
  parent?: Message
  author: (id: number) => string
  mine: number
  canDelete: boolean
  blocked?: boolean
  compact: boolean
  refresh: (id: number) => void
  reply: (message: Message) => void
  command?: RowCommand
}) {
  const [mode, setMode] = useState<'edit' | 'react' | 'delete' | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [saveSeq, setSaveSeq] = useState(0)
  const lastCmd = useRef(0)
  const mutateRef = useRef<(action: Mutation, extra?: object) => Promise<void>>(async () => {})
  async function mutate(action: Mutation, extra?: object) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await api(action, { messageId: msg.id, ...extra })
      setMode(null)
      refresh(msg.id)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  mutateRef.current = mutate
  useEffect(() => {
    if (!command || command.messageId !== msg.id || command.seq === lastCmd.current) return
    lastCmd.current = command.seq
    if (command.action === 'edit' && msg.userId === mine && !blocked) {
      setDraft(msg.text)
      setMode('edit')
    } else if (command.action === 'react-picker' && !blocked) {
      setMode('react')
    } else if (command.action === 'react' && command.emoji && !blocked) {
      void mutateRef.current('react', { emoji: command.emoji })
    } else if (command.action === 'pin' && !blocked) {
      void mutateRef.current('pin')
    } else if (command.action === 'delete' && canDelete && !blocked) {
      setMode('delete')
    } else if (command.action === 'download' && msg.file) {
      setSaveSeq((n) => n + 1)
    }
  }, [command, msg.id, msg.text, msg.userId, msg.file, mine, canDelete, blocked])
  const save = () => {
    if (draft.trim() || msg.file) void mutate('edit', { text: draft.trim() })
  }
  const profile = () => window.dispatchEvent(new CustomEvent('drift-profile', { detail: msg.userId }))
  const stampMeta = useMemo(
    () => ({ title: new Date(msg.createdAt).toLocaleString('en'), label: time.format(msg.createdAt) }),
    [msg.createdAt],
  )
  const formattedText = useMemo(() => richText(msg.text), [msg.text])
  const stamp = <time title={stampMeta.title}>{stampMeta.label}</time>
  return (
    <article
      data-message-id={msg.id}
      className={'dc-row' + (compact ? ' dc-compact' : '') + (mode ? ' dc-selected' : '')}
    >
      <div className="dc-avatar">
        {compact ? (
          stamp
        ) : (
          <button
            data-member-id={user?.id}
            disabled={!user}
            aria-label={'View ' + author(msg.userId) + ' profile'}
            onClick={profile}
          >
            <Avatar user={user ?? { id: msg.userId, displayName: 'Former member' }} size={36} />
          </button>
        )}
      </div>
      <div className="dc-body">
        {msg.replyTo && (
          <div className="dc-quote">
            <CornerUpLeft size={13} />
            {parent ? (
              <>
                <b>{author(parent.userId)}</b>
                <span>{parent.text || parent.file?.name}</span>
              </>
            ) : (
              'Earlier message'
            )}
          </div>
        )}
        {!compact && (
          <div className="dc-by">
            {user ? (
              <>
                <button
                  className="dc-author"
                  data-member-id={user.id}
                  onClick={profile}
                  title={'@' + user.username}
                >
                  <DisplayName user={user} />
                </button>
                <RoleBadge role={user.role} compact />
              </>
            ) : (
              <b>Former member</b>
            )}
            {stamp}
            {msg.pinned && (
              <span>
                <Pin size={11} /> Pinned
              </span>
            )}
          </div>
        )}
        {mode === 'edit' ? (
          <div className="dc-edit">
            <textarea
              value={draft}
              maxLength={4000}
              autoFocus
              disabled={busy}
              onChange={(ev) => setDraft(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Escape') setMode(null)
                if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
                  ev.preventDefault()
                  save()
                }
              }}
            />
            <div className="dc-options">
              <button onClick={() => setMode(null)}>Cancel</button>
              <button disabled={busy || (!draft.trim() && !msg.file)} onClick={save}>
                <Check size={14} />
                Save
              </button>
            </div>
          </div>
        ) : (
          <div className="dc-text" dir="auto">
            {formattedText}
            {msg.editedAt && <small> (edited)</small>}
          </div>
        )}
        {msg.file && <Attachment message={msg} saveSeq={saveSeq} />}
        {msg.reactions.length > 0 && (
          <div className="dc-reactions">
            {msg.reactions.map(({ emoji, userIds }) => {
              const superMode = emoji.startsWith('!')
              const value = superMode ? emoji.slice(1) : emoji
              const i = Number(/^:e(\d{1,2}):$/.exec(value)?.[1])
              return (
                <button
                  key={emoji}
                  className={superMode ? 'dc-super' : ''}
                  disabled={busy || blocked}
                  aria-pressed={userIds.includes(mine)}
                  title={userIds.map(author).join(', ')}
                  onClick={() => mutate('react', { emoji })}
                >
                  {superMode && <Sparkles size={12} />}
                  <i key={userIds.length}>{moods[i] ? <Loop id={'emoji-' + i} name={moods[i]} /> : value}</i>
                  <span>{userIds.length}</span>
                </button>
              )
            })}
          </div>
        )}
        {mode === 'delete' && (
          <div className="dc-options">
            Delete this message?
            <button onClick={() => setMode(null)}>Cancel</button>
            <button disabled={busy} className="dc-danger" onClick={() => mutate('delete')}>
              Delete
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="dc-error">
            {error}
            <Icon label="Dismiss" onClick={() => setError('')}>
              <X />
            </Icon>
          </div>
        )}
      </div>
      {!blocked && (!mode || mode === 'react') && (
        <div className="dc-tools">
          <Icon label="Add reaction" onClick={() => setMode('react')} disabled={busy}>
            <Smile />
          </Icon>
          <Icon label="Reply" onClick={() => reply(msg)}>
            <Reply />
          </Icon>
          <Icon
            label={msg.pinned ? 'Unpin' : 'Pin'}
            active={msg.pinned}
            disabled={busy}
            onClick={() => mutate('pin')}
          >
            {msg.pinned ? <PinOff /> : <Pin />}
          </Icon>
          {msg.userId === mine && (
            <Icon
              label="Edit"
              onClick={() => {
                setDraft(msg.text)
                setMode('edit')
              }}
            >
              <Pencil />
            </Icon>
          )}
          {canDelete && (
            <Icon label="Delete" danger onClick={() => setMode('delete')}>
              <Trash2 />
            </Icon>
          )}
          {mode === 'react' && (
            <EmojiPicker onPick={(emoji) => mutate('react', { emoji })} onClose={() => setMode(null)} />
          )}
        </div>
      )}
    </article>
  )
})

type FeedBridge = {
  messages: Map<number, Message>
  away: boolean
  jumpLatest: () => void
}
type FeedProps = {
  channel: Props['channel']
  users: User[]
  me: number
  canManage?: boolean
  blocked?: Props['blocked']
  onInvite?: () => void
  search: string
  pinned: boolean
  reply: (message: Message) => void
  sent: number
  command?: RowCommand
  bridge: React.MutableRefObject<FeedBridge>
}

const Feed = memo(function Feed({
  channel,
  users,
  me,
  canManage,
  blocked,
  search,
  pinned,
  reply,
  sent,
  onInvite,
  command,
  bridge,
}: FeedProps) {
  const isDM = channel.type === 'dm'
  const {
    items,
    more,
    loading,
    error,
    unread,
    away,
    feed,
    stick,
    request,
    filtered,
    markBottom,
    setUnread,
    setAway,
  } = useMessageHistory(channel.id, search, pinned, sent)
  useLaunchReady(!loading)

  const byId = useMemo(() => new Map(users.map((user) => [user.id, user])), [users])
  const author = useCallback((id: number) => byId.get(id)?.displayName ?? 'Former member', [byId])
  const messages = useMemo(() => new Map(items.map((m) => [m.id, m])), [items])
  const refreshRow = useCallback((id: number) => request.current(id), [request])
  const rows = useMemo(() => {
    let prevDate = ''
    return items.map((m, i) => {
      const prev = items[i - 1]
      const date = day.format(m.createdAt)
      const divider = !prev || date !== prevDate
      prevDate = date
      const compact =
        !divider &&
        !m.replyTo &&
        !m.pinned &&
        prev.userId === m.userId &&
        m.createdAt - prev.createdAt < 5 * 60_000
      return { msg: m, date, divider, compact }
    })
  }, [items])
  bridge.current = { messages, away, jumpLatest: markBottom }
  return (
    <div className="dc-feed-wrap">
      <div
        className="dc-feed"
        ref={feed}
        role="log"
        aria-label="Messages"
        onScroll={(ev) => {
          const node = ev.currentTarget
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 50
          if (stick.current) setUnread(false)
          setAway(!stick.current)
        }}
      >
        <div className="dc-history">
          {loading && (
            <div className="dc-loading">
              <LoaderCircle className="dc-spin" size={16} />
              Loading messages…
            </div>
          )}
          {more && !loading && (
            <button className="dc-older" onClick={() => request.current(0, true)}>
              Load earlier messages
            </button>
          )}
          {!loading && !error && !more && !filtered && (
            <div className="dc-intro">
              <div className="dc-emblem">{isDM ? <AtSign /> : <Hash />}</div>
              <h2>{isDM ? channel.name : 'Welcome to #' + channel.name}</h2>
              <p>
                {isDM
                  ? 'This is the beginning of your direct messages.'
                  : 'This is the start of the channel. Say hello, share a file or make plans.'}
              </p>
              {!isDM && onInvite && !items.length && (
                <button onClick={onInvite}>
                  <UserPlus size={16} /> Invite friends
                </button>
              )}
            </div>
          )}
          {!loading && !error && !items.length && filtered && (
            <div className="dc-empty">
              {pinned ? <Pin /> : <Search />}
              <strong>{pinned ? 'No pinned messages yet' : 'No messages found'}</strong>
              <span>{pinned ? 'Use the pin on a message to keep it here.' : 'Try a different search.'}</span>
            </div>
          )}
          {rows.map(({ msg: m, date, divider, compact }) => (
            <div key={m.id}>
              {divider && <div className="dc-day">{date}</div>}
              <Row
                msg={m}
                blocked={!!blocked}
                parent={m.replyTo ? messages.get(m.replyTo) : undefined}
                author={author}
                mine={me}
                user={byId.get(m.userId)}
                canDelete={me === m.userId || (!!canManage && !isDM)}
                compact={compact}
                refresh={refreshRow}
                reply={reply}
                command={command?.messageId === m.id ? command : undefined}
              />
            </div>
          ))}
        </div>
      </div>
      {error && (
        <div role="alert" className="dc-error">
          <CircleAlert size={16} />
          {error}
          <button onClick={() => request.current()}>Retry</button>
        </div>
      )}
      {away && (
        <button className="dc-bottom" onClick={markBottom} title="Jump to latest">
          {unread ? 'New messages' : 'Latest'} <ArrowDown size={15} />
        </button>
      )}
    </div>
  )
})

function asBase64(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the selected file.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

function Typing({ channelId, me, users }: { channelId: number; me: number; users: User[] }) {
  const [ids, setIds] = useState<number[]>([])
  useEffect(() => {
    const timers = new Map<number, number>()
    const event = (ev: Event) => {
      const { type, userId, channelId: id, action } = (ev as CustomEvent).detail
      if (id !== channelId || userId === me) return
      const clear = () => {
        timers.delete(userId)
        setIds([...timers.keys()])
      }
      if (type === 'typing') {
        clearTimeout(timers.get(userId))
        timers.set(userId, window.setTimeout(clear, 3500))
        setIds([...timers.keys()])
      } else if (type === 'messages' && action === 'send' && timers.has(userId)) {
        clearTimeout(timers.get(userId))
        clear()
      }
    }
    window.addEventListener('drift-event', event)
    return () => {
      window.removeEventListener('drift-event', event)
      timers.forEach((t) => clearTimeout(t))
    }
  }, [me, channelId])
  return (
    <div className="dc-typing" aria-live="polite">
      {ids.length > 0 && (
        <>
          <i />
          {ids.length > 2
            ? 'Several people'
            : ids.map((id) => users.find((u) => u.id === id)?.displayName || 'Someone').join(' and ')}
          {ids.length === 1 ? ' is typing…' : ' are typing…'}
        </>
      )}
    </div>
  )
}

const drafts = new Map<string, string>()

function Conversation(props: Props) {
  const { channel, users, onTyping, onMembers, membersOpen, onInvite, me } = props
  const draftKey = me + '/' + channel.id
  const [text, setText] = useState(() => drafts.get(draftKey) ?? '')
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(0)
  const [file, setFile] = useState<File | null>(null)
  const [reply, setReply] = useState<Message | null>(null)
  const [emoji, setEmoji] = useState(false)
  const [library, openLibrary] = useState<ExpressionKind | 'Tenor'>()
  const [percent, progress] = useState(0)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<'pinned' | 'search' | null>(null)
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [dragging, setDragging] = useState(false)
  const [contextMenu, setContextMenu] = useState<ChatMenuAnchor | null>(null)
  const [rowCommand, setRowCommand] = useState<RowCommand>()
  const [channelMuted, setChannelMuted] = useState(
    () => localStorage.getItem('silent:' + me + ':' + channel.id) === 'true',
  )
  const commandSeq = useRef(0)
  const feedBridge = useRef<FeedBridge>({ messages: new Map(), away: false, jumpLatest: () => {} })
  const input = useRef<HTMLTextAreaElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const lastTyped = useRef(0)
  const tenorState = useFeature('chat.tenor')
  const expressionsState = useFeature('chat.expressions')
  const largeFilesState = useFeature('chat.largeFiles')
  const isMobileWeb = useMobileWeb()
  const isDM = channel.type === 'dm'
  const canSend = !props.blocked && !sending && !!(text.trim() || file)
  const startReply = useCallback(
    (message: Message) => {
      if (sending) return
      setReply(message)
      setFilter(null)
      input.current?.focus()
    },
    [sending],
  )

  function setDraft(value: string) {
    setText(value)
    if (value) drafts.set(draftKey, value)
    else drafts.delete(draftKey)
    if (value && Date.now() - lastTyped.current > 1800) {
      lastTyped.current = Date.now()
      onTyping(channel.id)
    }
  }
  function selectFile(next?: File) {
    if (!next || sending || props.blocked) return
    if (next.size > inlineLimit && largeFilesState !== 'enabled') {
      setError(featureMessage(largeFilesState, 'Large file uploads (> 8 MB)'))
      return
    }
    if (next.size > 1_000_000_000) {
      setError('Choose a file up to 1 GB.')
      return
    }
    if (!next.size) {
      setError('This file is empty. Choose another file.')
      return
    }
    setFile(next)
    setError('')
    input.current?.focus()
  }
  function insert(value: string) {
    const node = input.current!
    const start = node.selectionStart
    const next = text.slice(0, start) + value + text.slice(node.selectionEnd)
    if (next.length > 4000) return
    setDraft(next)
    node.focus()
    requestAnimationFrame(() => node.setSelectionRange(start + value.length, start + value.length))
  }

  async function send(expression?: File) {
    if (props.blocked || sending || (!canSend && !expression)) return
    openLibrary(undefined)
    progress(0)
    setSending(true)
    setError('')
    setEmoji(false)
    try {
      const upload = expression ?? file
      const payload = {
        channelId: channel.id,
        text: expression ? '' : text.trim(),
        replyTo: reply?.id,
      }
      const { message } =
        upload && upload.size > inlineLimit
          ? await sendLarge(upload, payload, progress)
          : await api<{ message: Message }>('send', {
              ...payload,
              file: upload ? { name: upload.name, data: await asBase64(upload) } : undefined,
            })
      if (!expression) {
        if (drafts.get(draftKey) === text) drafts.delete(draftKey)
        setText('')
        setFile(null)
      }
      setReply(null)
      setFilter(null)
      setSent(message.id)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSending(false)
      requestAnimationFrame(() => input.current?.focus())
    }
  }
  function toggleLibrary(kind: ExpressionKind) {
    setEmoji(false)
    if (kind === 'GIFs') {
      if (tenorState === 'enabled') {
        openLibrary(library === 'GIFs' || library === 'Tenor' ? undefined : 'Tenor')
      } else if (expressionsState === 'enabled') {
        openLibrary(library === 'GIFs' ? undefined : 'GIFs')
      } else {
        setError(featureMessage(tenorState !== 'hidden' ? tenorState : expressionsState, 'GIFs'))
      }
      return
    }
    if (expressionsState !== 'enabled') {
      setError(featureMessage(expressionsState, kind))
      return
    }
    openLibrary(library === kind ? undefined : kind)
  }
  const keyDown = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.nativeEvent.isComposing) {
      ev.preventDefault()
      void send()
    } else if (ev.key === 'Escape') {
      if (library) openLibrary(undefined)
      else if (emoji) setEmoji(false)
      else if (reply) setReply(null)
      else if (file) setFile(null)
    }
  }
  useLayoutEffect(() => {
    const node = input.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = Math.min(132, node.scrollHeight) + 'px'
  }, [text])
  // Wrapping changes with the width, for example while a panel opens, so fit again on resize.
  useEffect(() => {
    const node = input.current
    if (!node) return
    let width = node.clientWidth
    const observer = new ResizeObserver(() => {
      if (node.clientWidth === width) return
      width = node.clientWidth
      node.style.height = 'auto'
      node.style.height = Math.min(132, node.scrollHeight) + 'px'
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    if (filter !== 'search') {
      setQuery('')
      setSearch('')
      return
    }
    const timer = setTimeout(() => setSearch(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [filter, query])
  useEffect(() => {
    const find = (ev: globalThis.KeyboardEvent) => {
      if (ev.defaultPrevented || document.querySelector('.st-page')) return
      if (ev.ctrlKey && ev.key === 'f') {
        ev.preventDefault()
        setFilter('search')
        searchBox.current?.select()
      }
    }
    window.addEventListener('keydown', find)
    return () => window.removeEventListener('keydown', find)
  }, [])

  useEffect(() => {
    const syncMute = () => setChannelMuted(localStorage.getItem('silent:' + me + ':' + channel.id) === 'true')
    window.addEventListener('lucid-alerts', syncMute)
    return () => window.removeEventListener('lucid-alerts', syncMute)
  }, [me, channel.id])

  function issueCommand(messageId: number, action: RowCommand['action'], emoji?: string) {
    setRowCommand({ messageId, action, emoji, seq: ++commandSeq.current })
  }

  function openContextAt(target: Element | null, x: number, y: number, keyboard = false) {
    if (!target) return
    if (target.closest('[data-member-id]')) return
    if (target.closest('.chat-menu')) return
    if (input.current && (target === input.current || input.current.contains(target))) {
      const node = input.current
      setContextMenu({
        kind: 'input',
        x,
        y,
        keyboard,
        hasSelection: node.selectionStart !== node.selectionEnd,
        hasText: node.value.length > 0,
      })
      return
    }
    const rowEl = target.closest<HTMLElement>('[data-message-id]')
    if (rowEl) {
      const msgId = Number(rowEl.dataset.messageId)
      const message = feedBridge.current.messages.get(msgId)
      if (message) {
        const linkBtn = target.closest<HTMLElement>('.dc-link')
        const link = linkBtn?.textContent?.trim() || undefined
        const authorUser = users.find((u) => u.id === message.userId)
        setContextMenu({
          kind: 'message',
          x,
          y,
          keyboard,
          message,
          author: authorUser,
          canEdit: message.userId === me,
          canDelete: message.userId === me || (!!props.canManage && !isDM),
          link,
          selectedText: window.getSelection()?.toString() || '',
        })
        return
      }
    }
    setContextMenu({
      kind: 'chat',
      x,
      y,
      keyboard,
      selectedText: window.getSelection()?.toString() || '',
    })
  }

  function handleContextMenu(ev: React.MouseEvent | React.KeyboardEvent) {
    const target = ev.target as Element | null
    if (!target) return
    if (target.closest('[data-member-id]')) return
    if (target.closest('.chat-menu')) {
      ev.preventDefault()
      return
    }
    ev.preventDefault()
    ev.stopPropagation()
    const keyboard = !('clientX' in ev) || (ev.clientX === 0 && ev.clientY === 0)
    const rect = target.getBoundingClientRect()
    const x = keyboard ? rect.left + Math.min(rect.width / 2, 160) : ev.clientX
    const y = keyboard ? rect.top + Math.min(rect.height / 2, 32) : ev.clientY
    openContextAt(target, x, y, keyboard)
  }

  const chatLongPress = useLongPress(({ target, clientX, clientY }) => {
    if (!(target instanceof Element)) return
    if (target.closest('[data-message-id]')) {
      openContextAt(target, clientX, clientY, false)
    }
  }, isMobileWeb)

  function cutInput() {
    const node = input.current
    if (!node || node.selectionStart === node.selectionEnd) return
    const selected = text.slice(node.selectionStart, node.selectionEnd)
    void window.drift.copy(selected)
    const start = node.selectionStart
    setDraft(text.slice(0, start) + text.slice(node.selectionEnd))
    node.focus()
    requestAnimationFrame(() => node.setSelectionRange(start, start))
  }

  function copyInput() {
    const node = input.current
    if (!node || node.selectionStart === node.selectionEnd) return
    void window.drift.copy(text.slice(node.selectionStart, node.selectionEnd))
    node.focus()
  }

  async function pasteInput() {
    try {
      const clip = window.drift.paste ? await window.drift.paste() : await navigator.clipboard?.readText?.()
      if (clip) insert(clip)
    } catch {}
  }

  function selectAllInput() {
    const node = input.current
    if (!node) return
    node.focus()
    node.select()
  }

  function toggleChannelMute() {
    const next = !channelMuted
    try {
      localStorage.setItem('silent:' + me + ':' + channel.id, String(next))
      setChannelMuted(next)
      window.dispatchEvent(new Event('lucid-alerts'))
    } catch {}
  }

  const terms = filter === 'search' ? search : ''
  return (
    <section
      className="dc-chat"
      aria-label="Conversation"
      onContextMenu={handleContextMenu}
      onKeyDown={(ev) => {
        if (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10')) handleContextMenu(ev)
      }}
      {...chatLongPress}
      onDragOver={(ev) => {
        if (ev.dataTransfer.types.includes('Files')) {
          ev.preventDefault()
          if (!props.blocked) setDragging(true)
        }
      }}
      onDragLeave={(ev) => {
        if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(ev) => {
        ev.preventDefault()
        setDragging(false)
        selectFile(ev.dataTransfer.files[0])
      }}
    >
      <header className="dc-header">
        {isDM ? <AtSign /> : <Hash />}
        <h1 title={channel.name}>
          {channel.name}
          {channel.topic && (
            <span className="dc-topic" title={channel.topic}>
              {channel.topic}
            </span>
          )}
        </h1>
        {isDM && !props.blocked && props.onCall && (
          <Icon label="Start a voice call" onClick={props.onCall}>
            <Phone />
          </Icon>
        )}
        {!isDM && onInvite && (
          <Icon label="Invite friends" onClick={onInvite}>
            <UserPlus />
          </Icon>
        )}
        <Icon
          label="Pinned messages"
          active={filter === 'pinned'}
          onClick={() => setFilter(filter === 'pinned' ? null : 'pinned')}
        >
          <Pin />
        </Icon>
        <Icon
          label="Search messages (Ctrl+F)"
          active={filter === 'search'}
          onClick={() => setFilter(filter === 'search' ? null : 'search')}
        >
          <Search />
        </Icon>
        {!isDM && onMembers && (
          <Icon
            label={membersOpen ? 'Hide members' : 'Show members'}
            active={membersOpen}
            onClick={onMembers}
          >
            <Users />
          </Icon>
        )}
        {props.onClose && (
          <Icon label="Close chat" onClick={props.onClose}>
            <X />
          </Icon>
        )}
      </header>
      {filter && (
        <div className="dc-filter">
          {filter === 'pinned' ? (
            <>
              <Pin size={16} /> <b>Pinned messages</b>
            </>
          ) : (
            <>
              <Search size={16} />
              <input
                ref={searchBox}
                autoFocus
                placeholder="Search messages and files"
                value={query}
                maxLength={4000}
                onChange={(ev) => setQuery(ev.target.value)}
                onKeyDown={(ev) => {
                  if (ev.key === 'Escape') setFilter(null)
                }}
              />
            </>
          )}
          <Icon label="Close filter" onClick={() => setFilter(null)}>
            <X />
          </Icon>
        </div>
      )}
      <Feed
        key={filter === 'pinned' ? 'pins' : 'q:' + terms}
        channel={channel}
        users={users}
        me={me}
        canManage={props.canManage}
        blocked={props.blocked}
        onInvite={onInvite}
        sent={sent}
        search={terms}
        pinned={filter === 'pinned'}
        reply={startReply}
        command={rowCommand}
        bridge={feedBridge}
      />
      {props.blocked ? (
        <p className="dc-blocked" role="status">
          {props.blocked === 'self'
            ? 'You blocked this person. Unblock them in Settings → Privacy to message or call them.'
            : 'This conversation is read-only.'}
        </p>
      ) : (
        <>
          <div className="dc-composer">
            {error && (
              <div className="dc-error" role="alert">
                <CircleAlert size={16} />
                {error}
                <Icon label="Dismiss" onClick={() => setError('')}>
                  <X />
                </Icon>
              </div>
            )}
            {reply && (
              <div className="dc-context">
                <Reply size={15} />
                <b>Replying to {users.find((u) => u.id === reply.userId)?.displayName ?? 'former member'}</b>
                <span>{reply.text || reply.file?.name}</span>
                <Icon label="Cancel reply" disabled={sending} onClick={() => setReply(null)}>
                  <X />
                </Icon>
              </div>
            )}
            {file && (
              <div className="dc-context">
                <FileText size={16} />
                <span>{file.name}</span>
                {sending && file.size > inlineLimit ? 'Uploading ' + percent + '%' : fileSize(file.size)}
                <Icon label="Remove file" disabled={sending} onClick={() => setFile(null)}>
                  <X />
                </Icon>
              </div>
            )}
            <div className="dc-input-row">
              <input
                hidden
                ref={picker}
                type="file"
                onChange={(ev) => {
                  selectFile(ev.target.files?.[0])
                  ev.target.value = ''
                }}
              />
              <Icon
                label={
                  largeFilesState === 'enabled' ? 'Attach a file (up to 1 GB)' : 'Attach a file (up to 8 MB)'
                }
                disabled={sending}
                onClick={() => {
                  openLibrary(undefined)
                  picker.current?.click()
                }}
              >
                <Paperclip />
              </Icon>
              <textarea
                rows={1}
                aria-label="Message"
                ref={input}
                value={text}
                readOnly={sending}
                dir="auto"
                maxLength={4000}
                placeholder={'Message ' + (isDM ? '@' : '#') + channel.name}
                onChange={(ev) => setDraft(ev.target.value)}
                onKeyDown={keyDown}
                onPaste={(ev) => {
                  if (ev.clipboardData.files.length) {
                    ev.preventDefault()
                    selectFile(ev.clipboardData.files[0])
                  }
                }}
              />
              {text.length > 3800 && <small>{4000 - text.length}</small>}
              {(tenorState !== 'hidden' || expressionsState !== 'hidden') && (
                <Icon
                  label={
                    tenorState !== 'enabled' && expressionsState !== 'enabled'
                      ? featureMessage(tenorState !== 'hidden' ? tenorState : expressionsState, 'GIFs')
                      : 'GIFs'
                  }
                  active={library === 'GIFs' || library === 'Tenor'}
                  disabled={sending || (tenorState !== 'enabled' && expressionsState !== 'enabled')}
                  onClick={() => toggleLibrary('GIFs')}
                >
                  {tenorState === 'locked' && expressionsState !== 'enabled' ? (
                    <LockKeyhole size={15} />
                  ) : tenorState === 'disabled' && expressionsState !== 'enabled' ? (
                    <Ban size={15} />
                  ) : (
                    <span className="dc-gif-label">GIF</span>
                  )}
                </Icon>
              )}
              {expressionsState !== 'hidden' && (
                <Icon
                  label={
                    expressionsState !== 'enabled' ? featureMessage(expressionsState, 'Stickers') : 'Stickers'
                  }
                  active={library === 'Stickers'}
                  disabled={sending || expressionsState !== 'enabled'}
                  onClick={() => toggleLibrary('Stickers')}
                >
                  {expressionsState === 'locked' ? (
                    <LockKeyhole size={16} />
                  ) : expressionsState === 'disabled' ? (
                    <Ban size={16} />
                  ) : (
                    <Sticker />
                  )}
                </Icon>
              )}
              <Icon
                label="Emoji"
                active={emoji}
                disabled={sending}
                onClick={() => {
                  openLibrary(undefined)
                  setEmoji(!emoji)
                }}
              >
                <Smile />
              </Icon>
              <button
                className="dc-send"
                title="Send (Enter)"
                aria-label="Send"
                disabled={!canSend}
                onClick={() => void send()}
              >
                {sending ? <LoaderCircle className="dc-spin" /> : <ArrowUp strokeWidth={2.5} />}
              </button>
              {emoji && (
                <EmojiPicker
                  onPick={insert}
                  onClose={() => setEmoji(false)}
                  onAnimated={() => toggleLibrary('Animated emoji')}
                />
              )}
              {library && (
                <Expressions
                  key={library}
                  me={me}
                  tab={library}
                  onKind={openLibrary}
                  onSend={(value) => void send(value)}
                  onClose={() => openLibrary(undefined)}
                />
              )}
            </div>
          </div>
          <Typing channelId={channel.id} me={me} users={users} />
        </>
      )}
      {dragging && (
        <div className="dc-drop">
          <Paperclip />
          Drop a file to attach it
        </div>
      )}
      {contextMenu && (
        <ChatMenu
          anchor={contextMenu}
          channel={channel}
          blocked={!!props.blocked}
          muted={channelMuted}
          pinnedFilter={filter === 'pinned'}
          away={feedBridge.current.away}
          canInvite={!isDM && !!onInvite}
          close={() => setContextMenu(null)}
          onQuickReact={(messageId, emoji) => issueCommand(messageId, 'react', emoji)}
          onOpenReactionPicker={(messageId) => issueCommand(messageId, 'react-picker')}
          onReply={startReply}
          onEdit={(messageId) => issueCommand(messageId, 'edit')}
          onPin={(messageId) => issueCommand(messageId, 'pin')}
          onDelete={(messageId) => issueCommand(messageId, 'delete')}
          onDownload={(messageId) => issueCommand(messageId, 'download')}
          onMention={(username) => insert('@' + username + ' ')}
          onProfile={(userId) => window.dispatchEvent(new CustomEvent('drift-profile', { detail: userId }))}
          onCopyText={(value) => void window.drift.copy(value)}
          onOpenLink={(url) => void window.drift.open(url)}
          onCut={cutInput}
          onCopyInput={copyInput}
          onPasteInput={() => void pasteInput()}
          onSelectAllInput={selectAllInput}
          onAttach={() => {
            openLibrary(undefined)
            picker.current?.click()
          }}
          onOpenEmoji={() => {
            openLibrary(undefined)
            setEmoji(true)
          }}
          onSearch={() => {
            setFilter('search')
            requestAnimationFrame(() => searchBox.current?.focus())
          }}
          onTogglePinned={() => setFilter(filter === 'pinned' ? null : 'pinned')}
          onJumpLatest={() => feedBridge.current.jumpLatest()}
          onToggleMute={toggleChannelMute}
          onInvite={() => onInvite?.()}
        />
      )}
    </section>
  )
}

export default memo(function Chat(props: Props) {
  return <Conversation key={props.me + '/' + props.channel.id + '/' + !!props.blocked} {...props} />
})
