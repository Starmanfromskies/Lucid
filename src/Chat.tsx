import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import {
  Menu,
  ArrowDown,
  ArrowUp,
  AtSign,
  Ban,
  Check,
  CircleAlert,
  FileText,
  Hash,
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
  LockOpen,
  ShieldAlert,
  Eye,
} from 'lucide-react'
import { shownLink } from './links'
import { api } from './api'
import { useMessageHistory, errorText, type Message } from './useMessageHistory'
import { useLaunchReady } from './Launch'
import { Avatar, DisplayName, personColor } from './Avatar'
import { Activity, hasActivity } from './activity'
import { Attachment, fileSize } from './Attachment'
import { preloadAttachments, seedAttachment } from './attachments'
import { isLargeEmoji } from './chatText'
import { MediaViewer } from './MediaViewer'
import { Expressions, Loop, type ExpressionKind } from './Expressions'
import { preloadTenor } from './tenorCache'
import { attachmentKind, inferMediaMime } from './gifMedia'
import { detectMessageMention } from './notifications'
import { editMessage, sendMessage } from './secure/messages'
import { contact } from './secure/identity'
import { ConversationSecurity, useEncryption } from './Encryption'
import type { User } from './model'
import { moods } from './expressions/catalog.json'
import { RoleBadge } from './RoleBadge'
import { useFeature } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { ChatMenu, type ChatMenuAnchor } from './ChatMenu'
import './chat.css'

const inlineLimit = 8 * 1024 ** 2
type Props = {
  channel: { id: number; name: string; type: string; topic?: string }
  users: User[]
  me: number
  // Everybody who can read this conversation.
  members: number[]
  // The other person in a direct conversation.
  peer?: User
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
// What a quote shows for a message without text.
function summary(message: Message) {
  if (message.text || !message.file) return message.text
  const { name, size } = message.file
  const kind = attachmentKind(name, size)
  return kind === 'photo'
    ? 'Photo'
    : kind === 'gif'
      ? 'GIF'
      : kind === 'sticker'
        ? 'Sticker'
        : kind === 'emoji'
          ? 'Animated emoji'
          : name
}

/* One row of the chat menu. Choosing it closes the menu. */
function MenuItem({
  label,
  hint,
  active,
  onClick,
  children,
}: {
  label: string
  hint?: string
  active?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      className="lm-item"
      aria-label={label}
      aria-pressed={active}
      popoverTarget="dc-menu"
      popoverTargetAction="hide"
      onClick={onClick}
    >
      {children}
      <span>{label}</span>
      {hint && <kbd>{hint}</kbd>}
    </button>
  )
}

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
      const link = shownLink(part)
      if (!link) return part
      return (
        <button key={i} className="dc-link" title={link.title} onClick={() => window.drift.open(link.text)}>
          {link.text}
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
  channelId,
  flagged,
  msg,
  user,
  parent,
  quoted,
  author,
  mine,
  direct,
  mentioned,
  canDelete,
  blocked,
  compact,
  refresh,
  reply,
  open,
  jump,
  command,
}: {
  channelId: number
  // Sent openly although this conversation is encrypted by now.
  flagged: boolean
  msg: Message
  user?: User
  parent?: Message
  quoted?: User
  author: (id: number) => string
  mine: number
  direct: boolean
  mentioned: boolean
  canDelete: boolean
  blocked?: boolean
  compact: boolean
  refresh: (id: number) => void
  reply: (message: Message) => void
  open: (id: number) => void
  jump: (id: number) => void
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
      if (action === 'edit') await editMessage(channelId, msg, draft.trim())
      else await api(action, { messageId: msg.id, ...extra })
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
    if (command.action === 'edit' && msg.userId === mine && !blocked && !msg.sealed) {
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
  }, [command, msg.id, msg.text, msg.userId, msg.file, msg.sealed, mine, canDelete, blocked])
  const save = () => {
    if (draft.trim() || msg.file) void mutate('edit')
  }
  const profile = () => window.dispatchEvent(new CustomEvent('drift-profile', { detail: msg.userId }))
  const stampMeta = useMemo(
    () => ({ title: new Date(msg.createdAt).toLocaleString('en'), label: time.format(msg.createdAt) }),
    [msg.createdAt],
  )
  const formattedText = useMemo(() => richText(msg.text), [msg.text])
  const own = msg.userId === mine
  const kind = msg.file && attachmentKind(msg.file.name, msg.file.size)
  const large = !msg.file && isLargeEmoji(msg.text)
  const editing = mode === 'edit'
  // Stickers and lone emoji stand on their own, as in Telegram.
  const bare = !editing && !msg.replyTo && (large || (!msg.text && (kind === 'sticker' || kind === 'emoji')))
  const picture = kind === 'photo' || kind === 'gif'
  // The time, and how many people have seen the message, show while the pointer is on it.
  const seenState = useFeature('chat.seen')
  const [hover, setHover] = useState(false)
  const [seen, setSeen] = useState<number | null>(null)
  useEffect(() => {
    if (!hover || seenState !== 'enabled') return
    let live = true
    // A short wait, so moving the pointer across the list asks for nothing.
    const timer = window.setTimeout(() => {
      api<{ count: number }>('seen', { messageId: msg.id }).then(
        (r) => live && setSeen(r.count),
        () => live && setSeen(null),
      )
    }, 250)
    return () => {
      live = false
      window.clearTimeout(timer)
    }
  }, [hover, seenState, msg.id])
  const meta = (msg.pinned || flagged || msg.editedAt) && (
    <span className="dc-meta">
      {msg.pinned && <Pin size={11} aria-label="Pinned" />}
      {flagged && (
        <span title="Sent from an older version of Lucid, without end-to-end encryption">
          <LockOpen size={11} aria-label="Not encrypted" />
        </span>
      )}
      {msg.editedAt && 'edited'}
    </span>
  )
  return (
    <article
      data-message-id={msg.id}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
      className={
        'dc-row' +
        (own ? ' dc-own' : '') +
        (compact ? ' dc-compact' : '') +
        (mode ? ' dc-selected' : '') +
        (bare ? ' dc-bare' : '')
      }
    >
      {!own && (
        <div className="dc-avatar">
          {!compact && (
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
      )}
      <div className="dc-stack">
        <div
          className={
            'dc-bubble' +
            (picture && !editing ? ' dc-has-picture' : '') +
            (editing ? ' dc-editing' : '') +
            (mentioned ? ' dc-mentioned' : '')
          }
          data-sealed={msg.sealed}
        >
          {!own && !direct && !compact && (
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
            </div>
          )}
          {msg.replyTo &&
            (parent ? (
              <button
                type="button"
                className="dc-quote"
                title="Go to this message"
                style={{ '--who': personColor(quoted ?? { id: parent.userId }) } as CSSProperties}
                onClick={() => jump(parent.id)}
              >
                <b dir="auto">{author(parent.userId)}</b>
                <span dir="auto">{summary(parent)}</span>
              </button>
            ) : (
              <div className="dc-quote">
                <span>Earlier message</span>
              </div>
            ))}
          {msg.file && <Attachment message={msg} saveSeq={saveSeq} onOpen={open} />}
          {editing ? (
            <div className="dc-edit">
              <textarea
                value={draft}
                maxLength={4000}
                autoFocus
                dir="auto"
                aria-label="Edit message"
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
          ) : msg.text ? (
            // The time floats to the end of the last line, on the side where that line ends.
            <div className={'dc-text' + (large ? ' dc-large' : '')} dir="auto">
              <span>{formattedText}</span>
              {meta}
            </div>
          ) : (
            meta
          )}
          {hover && (
            <span className="dc-when" dir="ltr">
              <time dateTime={new Date(msg.createdAt).toISOString()} title={stampMeta.title}>
                {stampMeta.label}
              </time>
              {seen !== null && (
                <span aria-label={'Seen by ' + seen}>
                  <Eye size={12} aria-hidden />
                  {seen}
                </span>
              )}
            </span>
          )}
        </div>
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
      </div>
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
    request,
    filtered,
    content,
    markBottom,
    onScroll,
  } = useMessageHistory(channel.id, search, pinned, sent)
  useLaunchReady(!loading)
  useEffect(() => preloadAttachments(items), [items])
  // Tells the server how far this member has read: the newest message, on screen, in a focused window.
  const newest = items.at(-1)?.id
  const reported = useRef(0)
  useEffect(() => {
    if (!newest || away || filtered) return
    const report = () => {
      if (newest <= reported.current || document.visibilityState !== 'visible' || !document.hasFocus()) return
      reported.current = newest
      // A server from before the seen count refuses this, and nothing is lost.
      api('markRead', { channelId: channel.id, messageId: newest }).catch(() => {})
    }
    report()
    window.addEventListener('focus', report)
    return () => window.removeEventListener('focus', report)
  }, [channel.id, newest, away, filtered])

  const byId = useMemo(() => new Map(users.map((user) => [user.id, user])), [users])
  const author = useCallback((id: number) => byId.get(id)?.displayName ?? 'Former member', [byId])
  const messages = useMemo(() => new Map(items.map((m) => [m.id, m])), [items])
  const refreshRow = useCallback((id: number) => request.current(id), [request])
  const self = byId.get(me)
  // One section per day, so its date stays at the top while the day is on screen.
  const days = useMemo(() => {
    const out: { key: string; date: string; rows: { msg: Message; compact: boolean }[] }[] = []
    let prev: Message | undefined
    for (const msg of items) {
      const date = day.format(msg.createdAt)
      const fresh = out.at(-1)?.date !== date
      // A day can appear twice after a clock change on the server.
      if (fresh) out.push({ key: date + out.filter((d) => d.date === date).length, date, rows: [] })
      const compact =
        !fresh && !!prev && prev.userId === msg.userId && msg.createdAt - prev.createdAt < 5 * 60_000
      out.at(-1)!.rows.push({ msg, compact })
      prev = msg
    }
    return out
  }, [items])
  // The first encrypted message on the page. The line above it appears where encryption began.
  const firstLocked = useMemo(() => items.findIndex((m) => m.encrypted), [items])
  const lockedFrom = items[firstLocked]?.id
  const beganHere = firstLocked > 0 || (firstLocked === 0 && !more)
  const mentions = useMemo(
    () =>
      new Set(
        isDM || !self
          ? []
          : items
              .filter(
                (m) =>
                  m.userId !== me &&
                  detectMessageMention(m.text, self, m.replyTo ? messages.get(m.replyTo)?.userId : null)
                    .isMention,
              )
              .map((m) => m.id),
      ),
    [items, messages, self, isDM, me],
  )
  const [viewing, view] = useState<number | null>(null)
  const closeViewer = useCallback(() => view(null), [])
  const media = useMemo(
    () =>
      viewing === null
        ? []
        : items.filter(
            (m) =>
              m.id === viewing || (m.file && /^(photo|gif)$/.test(attachmentKind(m.file.name, m.file.size))),
          ),
    [items, viewing],
  )
  const jump = useCallback(
    (id: number) => {
      const bubble = feed.current?.querySelector('[data-message-id="' + id + '"] .dc-bubble')
      if (!bubble) return
      bubble.scrollIntoView({
        block: 'center',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
      bubble.removeAttribute('data-flash')
      requestAnimationFrame(() => bubble.setAttribute('data-flash', ''))
      window.setTimeout(() => bubble.removeAttribute('data-flash'), 1600)
    },
    [feed],
  )
  bridge.current = { messages, away, jumpLatest: markBottom }
  return (
    <div className="dc-feed-wrap">
      <div className="dc-feed" ref={feed} role="log" aria-label="Messages" onScroll={onScroll}>
        <div className="dc-history" ref={content}>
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
          {days.map(({ key, date, rows }) => (
            <section key={key} className="dc-day-group">
              <div className="dc-day">
                <span>{date}</span>
              </div>
              {rows.map(({ msg: m, compact }) => {
                const parent = m.replyTo ? messages.get(m.replyTo) : undefined
                const row = (
                  <Row
                    key={m.id}
                    channelId={channel.id}
                    flagged={!m.encrypted && !!lockedFrom && m.id > lockedFrom}
                    msg={m}
                    blocked={!!blocked}
                    parent={parent}
                    quoted={parent && byId.get(parent.userId)}
                    author={author}
                    mine={me}
                    direct={isDM}
                    mentioned={mentions.has(m.id)}
                    user={byId.get(m.userId)}
                    canDelete={me === m.userId || (!!canManage && !isDM)}
                    compact={compact}
                    refresh={refreshRow}
                    reply={reply}
                    open={view}
                    jump={jump}
                    command={command?.messageId === m.id ? command : undefined}
                  />
                )
                if (m.id !== lockedFrom || !beganHere || filtered) return row
                return (
                  <Fragment key={m.id}>
                    <div className="dc-from-here">
                      <LockKeyhole size={13} aria-hidden />
                      From here on, messages are end-to-end encrypted
                    </div>
                    {row}
                  </Fragment>
                )
              })}
            </section>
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
        <button
          className="dc-bottom"
          onClick={markBottom}
          title="Jump to latest"
          aria-label={unread ? 'Jump to latest, ' + unread + ' new' : 'Jump to latest'}
        >
          <ArrowDown size={20} />
          {unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
        </button>
      )}
      {viewing !== null && (
        <MediaViewer items={media} id={viewing} users={byId} onMove={view} onClose={closeViewer} />
      )}
    </div>
  )
})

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
          <span className="dc-dots" aria-hidden>
            <i />
            <i />
            <i />
          </span>
          {ids.length > 2
            ? 'Several people'
            : ids.map((id) => users.find((u) => u.id === id)?.displayName || 'Someone').join(' and ')}
          {ids.length === 1 ? ' is typing…' : ' are typing…'}
        </>
      )}
    </div>
  )
}

// Shows what will be sent. A photo or GIF gets a thumbnail.
function PendingFile({ file, note, onRemove }: { file: File; note: string; onRemove?: () => void }) {
  const [url, setUrl] = useState('')
  const picture = /^image\//.test(inferMediaMime(file.name, file.type))
  useEffect(() => {
    if (!picture) return
    const made = URL.createObjectURL(file)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [file, picture])
  return (
    <div className={'dc-context dc-pending' + (picture ? ' dc-pending-picture' : '')}>
      {picture ? url && <img src={url} alt="" /> : <FileText size={20} />}
      <span>
        {file.name}
        <small>{note}</small>
      </span>
      <Icon label="Remove file" disabled={!onRemove} onClick={() => onRemove?.()}>
        <X />
      </Icon>
    </div>
  )
}

const drafts = new Map<string, string>()

function Conversation(props: Props) {
  const { channel, users, onTyping, onMembers, membersOpen, onInvite, me, peer } = props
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
  useEffect(() => {
    if (tenorState === 'enabled') return preloadTenor(me)
  }, [tenorState, me])
  const isDM = channel.type === 'dm'
  useEncryption()
  const [security, inspect] = useState(false)
  const keyChanged = props.members.some((id) => id !== me && contact(id)?.changed)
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
      const message = await sendMessage(
        {
          channelId: channel.id,
          text: expression ? '' : text.trim(),
          replyTo: reply?.id,
          file: upload ?? undefined,
          expression: !!upload && /^(sticker|emoji)-/i.test(upload.name),
        },
        progress,
      )
      if (upload) await seedAttachment(message, upload)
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
        {peer ? (
          <button
            className="dc-peer"
            data-member-id={peer.id}
            aria-label={'View ' + peer.displayName + ' profile'}
            onClick={() => window.dispatchEvent(new CustomEvent('drift-profile', { detail: peer.id }))}
          >
            <Avatar user={peer} size={36} />
          </button>
        ) : isDM ? (
          <AtSign />
        ) : (
          <Hash />
        )}
        <h1 title={channel.name}>
          {channel.name}
          {peer && (
            <small>
              {hasActivity(peer) ? (
                <Activity user={peer} />
              ) : peer.online ? (
                <span className="dc-online-now">Online</span>
              ) : (
                'Offline'
              )}
            </small>
          )}
          {channel.topic && (
            <span className="dc-topic" title={channel.topic}>
              {channel.topic}
            </span>
          )}
        </h1>
        {/* Every action of the conversation sits behind one button. */}
        <button
          type="button"
          className="dc-icon dc-menu-button"
          aria-label="Chat menu"
          title="Chat menu"
          popoverTarget="dc-menu"
        >
          <Menu />
          {keyChanged && <i className="dc-menu-alert" />}
        </button>
        <div id="dc-menu" className="lm dc-menu" popover="auto">
          {isDM && !props.blocked && props.onCall && (
            <MenuItem label="Start a voice call" onClick={props.onCall}>
              <Phone />
            </MenuItem>
          )}
          <MenuItem
            label={keyChanged ? 'Somebody’s encryption key changed' : 'End-to-end encrypted'}
            onClick={() => inspect(true)}
          >
            {keyChanged ? <ShieldAlert className="dc-key-changed" /> : <LockKeyhole />}
          </MenuItem>
          <MenuItem
            label="Pinned messages"
            active={filter === 'pinned'}
            onClick={() => setFilter(filter === 'pinned' ? null : 'pinned')}
          >
            <Pin />
          </MenuItem>
          <MenuItem
            label="Search messages"
            hint="Ctrl+F"
            active={filter === 'search'}
            onClick={() => {
              setFilter('search')
              // After the menu has closed, so the cursor stays in the box even if it was already open.
              requestAnimationFrame(() => searchBox.current?.select())
            }}
          >
            <Search />
          </MenuItem>
          {!isDM && onMembers && (
            <MenuItem
              label={membersOpen ? 'Hide members' : 'Show members'}
              active={membersOpen}
              onClick={onMembers}
            >
              <Users />
            </MenuItem>
          )}
          {props.onClose && (
            <MenuItem label="Close chat" onClick={props.onClose}>
              <X />
            </MenuItem>
          )}
        </div>
      </header>
      {security && (
        <ConversationSecurity
          users={props.users}
          members={props.members}
          me={me}
          onClose={() => inspect(false)}
        />
      )}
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
                <span dir="auto">{summary(reply)}</span>
                <Icon label="Cancel reply" disabled={sending} onClick={() => setReply(null)}>
                  <X />
                </Icon>
              </div>
            )}
            {file && (
              <PendingFile
                file={file}
                note={
                  !sending
                    ? fileSize(file.size)
                    : file.size > inlineLimit
                      ? 'Uploading ' + percent + '%'
                      : 'Sending…'
                }
                onRemove={sending ? undefined : () => setFile(null)}
              />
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
