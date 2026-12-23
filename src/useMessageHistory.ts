import { useState, useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { api } from './api'

export type Message = {
  id: number
  userId: number
  text: string
  createdAt: number
  editedAt: number | null
  replyTo: number | null
  pinned: boolean
  file: { name: string; size: number } | null
  reactions: { emoji: string; userIds: number[] }[]
}

export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : 'Something went wrong. Please try again.'

export function useMessageHistory(channelId: number, search: string, pinned: boolean, sent: number) {
  const [items, setItems] = useState<Message[]>([])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // New messages below the visible part of the conversation.
  const [unread, setUnread] = useState(0)
  const [away, setAway] = useState(false)
  const feed = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const position = useRef(0)
  // The first message that is fully visible, and its distance from the top of the view.
  const anchor = useRef<{ row: Element; top: number } | null>(null)
  const previousHeight = useRef<number | null>(null)
  const last = useRef(0)
  const request = useRef<(id?: number, older?: boolean, sent?: boolean) => void>(() => {})
  const filtered = !!search || pinned
  const markBottom = useCallback(() => {
    stick.current = true
    anchor.current = null
    if (feed.current) {
      feed.current.scrollTop = feed.current.scrollHeight
      position.current = feed.current.scrollTop
    }
    setUnread(0)
    setAway(false)
  }, [])
  // Keeps the message being read in place. What moved it without scrolling was something above it
  // changing size, and a scroll event can arrive in the same frame, before the resize is reported.
  const hold = useCallback(() => {
    // A resize can still be reported while the conversation is closing.
    const node = feed.current
    if (!node) return
    const held = anchor.current
    if (held?.row.isConnected) {
      const top = () => held.row.getBoundingClientRect().top - node.getBoundingClientRect().top
      const shift = top() - held.top + node.scrollTop - position.current
      if (Math.abs(shift) > 0.5) node.scrollTop += shift
      held.top = top()
    }
    position.current = node.scrollTop
  }, [])
  const onScroll = useCallback(() => {
    const node = feed.current!
    const moved = node.scrollTop - position.current
    if (stick.current) position.current = node.scrollTop
    else hold()
    const end = node.scrollHeight - node.scrollTop - node.clientHeight < 50
    // A photo that just loaded pushes the end away without any scrolling. Only going up leaves it.
    stick.current = end || (stick.current && moved >= 0)
    if (stick.current && !end) return markBottom()
    if (stick.current) setUnread(0)
    setAway(!stick.current)
    const edge = node.getBoundingClientRect().top
    const rows = node.querySelectorAll('[data-message-id]')
    let low = 0
    let high = rows.length - 1
    while (low < high) {
      const middle = (low + high) >> 1
      if (rows[middle].getBoundingClientRect().top < edge) low = middle + 1
      else high = middle
    }
    anchor.current = rows[low] ? { row: rows[low], top: rows[low].getBoundingClientRect().top - edge } : null
  }, [markBottom, hold])

  useEffect(() => {
    // Serialize pagination and live updates. Coalesce overlapping invalidations and
    // fetch far enough back to include changes to an earlier page. New messages in the
    // unfiltered view only fetch what follows the newest loaded one.
    let dead = false
    let busy = false
    let older = false
    let newer = false
    let pending = Infinity
    let current: Message[] = []
    const page = async (before?: number, after?: number) =>
      (
        await api<{ messages: Message[] }>('messages', {
          channelId,
          search: search || undefined,
          pinned,
          before,
          after,
        })
      ).messages
    async function run() {
      if (busy || dead) return
      busy = true
      try {
        while (!dead && (older || newer || pending < Infinity)) {
          const appendHistory = older && current.length > 0
          const newest = current.at(-1)?.id
          if (newer && !appendHistory && pending === Infinity && newest !== undefined) {
            newer = false
            const added = await page(undefined, newest)
            if (dead) return
            // A full page may leave a gap. Reload from the newest loaded message instead.
            if (added.length < 100) {
              if (added.length) {
                current = current.concat(added.filter((m) => m.id > newest))
                setItems(current)
              }
              setError('')
              continue
            }
            pending = Math.min(pending, newest)
          }
          const changed = pending
          older = false
          if (!appendHistory) {
            pending = Infinity
            newer = false
          }
          if (appendHistory) setLoading(true)
          const pageItems = await page(appendHistory ? current[0].id : undefined)
          if (dead) return
          let hasOlder = pageItems.length === 100
          if (appendHistory) {
            previousHeight.current = feed.current?.scrollHeight ?? null
            current = [...pageItems, ...current]
            setMore(hasOlder)
          } else {
            // Preserve a contiguous history even if >100 messages arrived offline.
            const target = Math.max(
              current[0]?.id ?? Infinity,
              Math.min(changed, current.at(-1)?.id ?? Infinity),
            )
            while (hasOlder && pageItems[0].id > target) {
              const earlier = await page(pageItems[0].id)
              if (dead) return
              hasOlder = earlier.length === 100
              pageItems.unshift(...earlier)
            }
            const keep = hasOlder ? current.filter((m) => m.id < pageItems[0].id) : []
            if (!keep.length) setMore(hasOlder)
            current = keep.concat(pageItems)
          }
          setError('')
          setItems(current)
          setLoading(false)
        }
      } catch (e) {
        if (!dead) {
          setError(errorText(e))
          setLoading(false)
        }
      } finally {
        busy = false
      }
    }
    // Search results and pins may change with any message, so they always reload.
    request.current = (id = 0, loadMore = false, sent = false) => {
      if (loadMore) older = true
      else if (sent && !filtered) newer = true
      else pending = Math.min(pending, id)
      void run()
    }
    const event = (ev: Event) => {
      const msg = (ev as CustomEvent).detail
      if (msg.type === 'ready') request.current()
      if (msg.type === 'messages' && msg.channelId === channelId)
        request.current(msg.messageId, false, msg.action === 'send')
    }
    window.addEventListener('drift-event', event)
    request.current()
    return () => {
      dead = true
      window.removeEventListener('drift-event', event)
    }
  }, [channelId, search, pinned])
  const previousSent = useRef(sent)
  useEffect(() => {
    if (sent !== previousSent.current) {
      previousSent.current = sent
      markBottom()
      request.current(sent, false, true)
    }
  }, [sent, markBottom])
  useLayoutEffect(() => {
    const node = feed.current!
    const newest = items.at(-1)?.id ?? 0
    if (previousHeight.current !== null) {
      node.scrollTop += node.scrollHeight - previousHeight.current
      position.current = node.scrollTop
      previousHeight.current = null
      stick.current = node.scrollHeight - node.clientHeight - node.scrollTop < 50
      setAway(!stick.current)
    } else if (stick.current) markBottom()
    else if (newest > last.current) {
      const added = items.filter((m) => m.id > last.current).length
      setUnread((n) => n + added)
    }
    last.current = newest
  }, [items, markBottom])
  useEffect(() => {
    // A photo gets its real height once it has loaded. Follow the end of the conversation, or keep the
    // message being read in place while something above it changes size.
    const observer = new ResizeObserver(() => {
      if (stick.current) markBottom()
      else hold()
    })
    observer.observe(feed.current!)
    observer.observe(content.current!)
    return () => observer.disconnect()
  }, [markBottom, hold])

  return {
    items,
    more,
    loading,
    error,
    unread,
    away,
    feed,
    content,
    request,
    filtered,
    markBottom,
    onScroll,
  }
}
