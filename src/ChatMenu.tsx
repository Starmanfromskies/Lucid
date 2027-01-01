import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import {
  ArrowDown,
  AtSign,
  Bell,
  BellOff,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Hash,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Reply,
  Scissors,
  Search,
  Smile,
  TextSelect,
  Trash2,
  UserPlus,
  UserRound,
} from 'lucide-react'
import type { Message } from './useMessageHistory'
import type { User } from './model'
import './menu.css'
import './chat-menu.css'

const quickEmojis = ['👍', '❤️', '😂', '🔥', '👀', '🎉']

export type ChatMenuAnchor =
  | {
      kind: 'message'
      x: number
      y: number
      keyboard?: boolean
      message: Message
      author?: User
      canEdit: boolean
      canDelete: boolean
      link?: string
      selectedText: string
    }
  | {
      kind: 'input'
      x: number
      y: number
      keyboard?: boolean
      hasSelection: boolean
      hasText: boolean
    }
  | {
      kind: 'chat'
      x: number
      y: number
      keyboard?: boolean
      selectedText: string
    }

type Props = {
  anchor: ChatMenuAnchor
  channel: { id: number; name: string; type: string }
  blocked?: boolean
  muted: boolean
  pinnedFilter: boolean
  away: boolean
  canInvite: boolean
  close: () => void
  onQuickReact: (messageId: number, emoji: string) => void
  onOpenReactionPicker: (messageId: number) => void
  onReply: (message: Message) => void
  onEdit: (messageId: number) => void
  onPin: (messageId: number) => void
  onDelete: (messageId: number) => void
  onDownload: (messageId: number) => void
  onMention: (username: string) => void
  onProfile: (userId: number) => void
  onCopyText: (text: string) => void
  onOpenLink: (url: string) => void
  onCut: () => void
  onCopyInput: () => void
  onPasteInput: () => void
  onSelectAllInput: () => void
  onAttach: () => void
  onOpenEmoji: () => void
  onSearch: () => void
  onTogglePinned: () => void
  onJumpLatest: () => void
  onToggleMute: () => void
  onInvite: () => void
}

export function ChatMenu({
  anchor,
  channel,
  blocked,
  muted,
  pinnedFilter,
  away,
  canInvite,
  close,
  onQuickReact,
  onOpenReactionPicker,
  onReply,
  onEdit,
  onPin,
  onDelete,
  onDownload,
  onMention,
  onProfile,
  onCopyText,
  onOpenLink,
  onCut,
  onCopyInput,
  onPasteInput,
  onSelectAllInput,
  onAttach,
  onOpenEmoji,
  onSearch,
  onTogglePinned,
  onJumpLatest,
  onToggleMute,
  onInvite,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const dismiss = useRef(close)
  dismiss.current = close

  useLayoutEffect(() => {
    const panel = ref.current!
    if (typeof panel.showPopover === 'function') panel.showPopover()
    const place = () => {
      const { offsetWidth: w, offsetHeight: h } = panel
      const left = Math.max(8, Math.min(anchor.x, innerWidth - w - 8))
      const top = Math.max(document.fullscreenElement ? 8 : 40, Math.min(anchor.y, innerHeight - h - 8))
      panel.style.left = left + 'px'
      panel.style.top = top + 'px'
    }
    const observer = new ResizeObserver(place)
    observer.observe(panel)
    place()
    const focus = anchor.keyboard ? panel.querySelector<HTMLElement>('.chat-menu-item') : panel
    focus?.focus({ preventScroll: true })
    const leave = () => dismiss.current()
    const outside = (e: Event) => {
      if (!panel.contains(e.target as Node)) leave()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('resize', place)
    window.addEventListener('blur', leave)
    window.addEventListener('scroll', leave, true)
    return () => {
      observer.disconnect()
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('blur', leave)
      window.removeEventListener('scroll', leave, true)
      if (typeof panel.hidePopover === 'function' && panel.matches(':popover-open')) panel.hidePopover()
    }
  }, [anchor])

  function keydown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled)'))
    if (!items.length) return
    const i = items.indexOf(document.activeElement as HTMLElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? items.length - 1
          : e.key === 'ArrowDown'
            ? i + 1
            : i <= 0
              ? items.length - 1
              : i - 1
    items[(next + items.length) % items.length]?.focus()
  }

  function run(fn: () => void) {
    close()
    fn()
  }

  const label =
    anchor.kind === 'message'
      ? 'Message options'
      : anchor.kind === 'input'
        ? 'Message input options'
        : 'Chat options'

  return (
    <div
      ref={ref}
      dir="ltr"
      popover="manual"
      role="menu"
      aria-label={label}
      className="lm chat-menu"
      tabIndex={-1}
      onKeyDown={keydown}
      onContextMenu={(e) => e.preventDefault()}
    >
      {anchor.kind === 'message' && (
        <>
          {!blocked && (
            <div className="lm-quick" role="group" aria-label="Quick reactions">
              {quickEmojis.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  title={'React with ' + emoji}
                  aria-label={'React with ' + emoji}
                  onClick={() => run(() => onQuickReact(anchor.message.id, emoji))}
                >
                  {emoji}
                </button>
              ))}
              <button
                type="button"
                title="More reactions"
                aria-label="More reactions"
                onClick={() => run(() => onOpenReactionPicker(anchor.message.id))}
              >
                <Plus size={15} />
              </button>
            </div>
          )}
          {!blocked && (
            <>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onReply(anchor.message))}
              >
                <Reply />
                Reply
              </button>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onOpenReactionPicker(anchor.message.id))}
              >
                <Smile />
                Add reaction
              </button>
              {anchor.canEdit && (
                <button
                  type="button"
                  role="menuitem"
                  className="lm-item chat-menu-item"
                  onClick={() => run(() => onEdit(anchor.message.id))}
                >
                  <Pencil />
                  Edit message
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onPin(anchor.message.id))}
              >
                {anchor.message.pinned ? <PinOff /> : <Pin />}
                {anchor.message.pinned ? 'Unpin message' : 'Pin message'}
              </button>
              <hr className="lm-sep" />
            </>
          )}
          {anchor.selectedText && (
            <button
              type="button"
              role="menuitem"
              className="lm-item chat-menu-item"
              onClick={() => run(() => onCopyText(anchor.selectedText))}
            >
              <Copy />
              Copy selection
            </button>
          )}
          {anchor.message.text && (
            <button
              type="button"
              role="menuitem"
              className="lm-item chat-menu-item"
              onClick={() => run(() => onCopyText(anchor.message.text))}
            >
              <Copy />
              Copy message text
            </button>
          )}
          {anchor.link && (
            <>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onOpenLink(anchor.link!))}
              >
                <ExternalLink />
                Open link
              </button>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onCopyText(anchor.link!))}
              >
                <Copy />
                Copy link
              </button>
            </>
          )}
          {anchor.message.file && (
            <>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onDownload(anchor.message.id))}
              >
                <Download />
                Save file
              </button>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onCopyText(anchor.message.file!.name))}
              >
                <Copy />
                Copy file name
              </button>
            </>
          )}
          {anchor.author && (
            <>
              <hr className="lm-sep" />
              {!blocked && (
                <button
                  type="button"
                  role="menuitem"
                  className="lm-item chat-menu-item"
                  onClick={() => run(() => onMention(anchor.author!.username))}
                >
                  <AtSign />
                  Mention @{anchor.author.username}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onProfile(anchor.author!.id))}
              >
                <UserRound />
                View profile
              </button>
            </>
          )}
          {anchor.canDelete && !blocked && (
            <>
              <hr className="lm-sep" />
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item danger"
                onClick={() => run(() => onDelete(anchor.message.id))}
              >
                <Trash2 />
                Delete message
              </button>
            </>
          )}
        </>
      )}

      {anchor.kind === 'input' && (
        <>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            disabled={!anchor.hasSelection}
            onClick={() => run(onCut)}
          >
            <Scissors />
            Cut
            <small>Ctrl+X</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            disabled={!anchor.hasSelection}
            onClick={() => run(onCopyInput)}
          >
            <Copy />
            Copy
            <small>Ctrl+C</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onPasteInput)}
          >
            <ClipboardPaste />
            Paste
            <small>Ctrl+V</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            disabled={!anchor.hasText}
            onClick={() => run(onSelectAllInput)}
          >
            <TextSelect />
            Select all
            <small>Ctrl+A</small>
          </button>
          <hr className="lm-sep" />
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onAttach)}
          >
            <Paperclip />
            Attach file
          </button>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onOpenEmoji)}
          >
            <Smile />
            Insert emoji
          </button>
        </>
      )}

      {anchor.kind === 'chat' && (
        <>
          {anchor.selectedText && (
            <>
              <button
                type="button"
                role="menuitem"
                className="lm-item chat-menu-item"
                onClick={() => run(() => onCopyText(anchor.selectedText))}
              >
                <Copy />
                Copy selection
              </button>
              <hr className="lm-sep" />
            </>
          )}
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onSearch)}
          >
            <Search />
            Search messages
            <small>Ctrl+F</small>
          </button>
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onTogglePinned)}
          >
            {pinnedFilter ? <PinOff /> : <Pin />}
            {pinnedFilter ? 'Show all messages' : 'Pinned messages'}
          </button>
          {away && (
            <button
              type="button"
              role="menuitem"
              className="lm-item chat-menu-item"
              onClick={() => run(onJumpLatest)}
            >
              <ArrowDown />
              Jump to latest
            </button>
          )}
          <hr className="lm-sep" />
          {!blocked && (
            <button
              type="button"
              role="menuitem"
              className="lm-item chat-menu-item"
              onClick={() => run(onAttach)}
            >
              <Paperclip />
              Attach file
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(onToggleMute)}
          >
            {muted ? <Bell /> : <BellOff />}
            {muted ? 'Unmute channel' : 'Mute channel'}
          </button>
          {canInvite && (
            <button
              type="button"
              role="menuitem"
              className="lm-item chat-menu-item"
              onClick={() => run(onInvite)}
            >
              <UserPlus />
              Invite friends
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="lm-item chat-menu-item"
            onClick={() => run(() => onCopyText((channel.type === 'dm' ? '@' : '#') + channel.name))}
          >
            {channel.type === 'dm' ? <AtSign /> : <Hash />}
            Copy {channel.type === 'dm' ? 'name' : 'channel name'}
          </button>
        </>
      )}
    </div>
  )
}
