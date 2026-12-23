import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Clock3, LoaderCircle, Search, Star, TrendingUp, X } from 'lucide-react'
import {
  knownTenor,
  normalizeTerm,
  recentTenor,
  rememberTenor,
  searchTenor,
  tenorFile,
  useTenorPreview,
} from './tenorCache'
import './tenor.css'

type Props = {
  me: number
  saved: Set<string>
  onSave: (item: TenorItem) => Promise<void>
  onUnsave: (item: TenorItem) => Promise<void>
  onSend: (file: File) => void
  onLocal: () => void
}

/** The key of a Tenor GIF in the personal library. */
export const tenorId = (item: TenorItem) => 'tenor-' + new URL(item.link).pathname

const ratio = ({ width, height }: TenorItem) =>
  width > 0 && height > 0 ? Math.min(2.4, Math.max(0.62, width / height)) : 1.3
const skeletons = [1.3, 0.8, 1.1, 1, 1.5, 0.75, 0.9, 1.2, 1.4, 1, 0.8, 1.2]

const Tile = memo(function Tile({
  item,
  saved,
  sending,
  disabled,
  onPick,
  onStar,
}: {
  item: TenorItem
  saved: boolean
  sending: boolean
  disabled: boolean
  onPick: (item: TenorItem) => void
  onStar: (item: TenorItem) => Promise<void>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const [broken, setBroken] = useState(false)
  const [saving, setSaving] = useState(false)
  const { src, failed } = useTenorPreview(item.previewUrl, near, box)
  useEffect(() => {
    const node = box.current!
    const observer = new IntersectionObserver(
      (entries) => setNear(entries[entries.length - 1].isIntersecting),
      { root: node.closest('.dc-tenor-surface'), rootMargin: '500px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return (
    <div
      ref={box}
      className="dc-tenor-card"
      data-sending={sending || undefined}
      style={{ aspectRatio: String(ratio(item)) }}
    >
      <button
        type="button"
        className="dc-tenor-tile"
        aria-label={'Send ' + item.title}
        title={item.title}
        disabled={disabled}
        onClick={() => onPick(item)}
      >
        {failed || broken ? (
          <span className="dc-tenor-tile-fallback">{item.title}</span>
        ) : src ? (
          <img src={src} alt="" draggable={false} onError={() => setBroken(true)} />
        ) : (
          <span className="dc-tenor-skeleton" />
        )}
        {sending && (
          <span className="dc-tenor-sending" role="status" aria-label="Sending GIF">
            <LoaderCircle className="dc-spin" size={24} />
          </span>
        )}
      </button>
      <button
        type="button"
        className="dc-tenor-card-star"
        aria-label={'Keep ' + item.title + ' in My GIFs'}
        aria-pressed={saved}
        title={saved ? 'Remove from My GIFs' : 'Save to My GIFs'}
        disabled={saving}
        onClick={async () => {
          setSaving(true)
          await onStar(item)
          setSaving(false)
        }}
      >
        {saving ? (
          <LoaderCircle className="dc-spin" size={14} />
        ) : (
          <Star size={14} fill={saved ? 'currentColor' : 'none'} />
        )}
      </button>
    </div>
  )
})

// Every new GIF goes under the shortest column, so adding more never moves the ones on screen.
function arrange(items: TenorItem[], count: number) {
  const columns = Array.from({ length: count }, () => ({ height: 0, items: [] as TenorItem[] }))
  for (const item of items) {
    const shortest = columns.reduce((a, b) => (b.height < a.height - 0.001 ? b : a))
    shortest.items.push(item)
    shortest.height += 1 / ratio(item) + 0.04
  }
  return columns.map((column) => column.items)
}

export function Tenor({ me, saved, onSave, onUnsave, onSend, onLocal }: Props) {
  const [query, setQuery] = useState('')
  const [term, setTerm] = useState('')
  const [showRecent, setShowRecent] = useState(false)
  const [recent] = useState(() => recentTenor(me))
  const [items, setItems] = useState(() => knownTenor('')?.items ?? [])
  const [tags, setTags] = useState(() => knownTenor('')?.tags ?? [])
  const [searching, setSearching] = useState(!items.length)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [sending, setSending] = useState('')
  const [more, setMore] = useState<'idle' | 'loading' | 'failed' | 'end'>('idle')
  const [columns, setColumns] = useState(3)
  const surface = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLDivElement>(null)
  // Counts searches. An answer to an earlier one is ignored.
  const turn = useRef(0)
  const current = useRef<string>(undefined)
  const used = useRef(new Set<string>())
  const open = useRef(true)

  useEffect(() => {
    open.current = true
    rememberTenor(me)
    return () => {
      open.current = false
      current.current = undefined
      turn.current++
    }
  }, [me])

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setColumns(entry.contentRect.width >= 440 ? 3 : 2))
    observer.observe(surface.current!)
    return () => observer.disconnect()
  }, [])

  const run = useCallback(async (next: string, renew = false) => {
    const mine = ++turn.current
    current.current = normalizeTerm(next)
    setTerm(next)
    setShowRecent(false)
    setSearching(true)
    setError('')
    setNotice('')
    setMore('idle')
    used.current = new Set([normalizeTerm(next)])
    try {
      const found = await searchTenor(next, renew)
      if (mine !== turn.current) return
      setItems(found.items)
      setTags(found.tags)
      if (!found.items.length) setError('No GIFs found. Try another search.')
    } catch {
      if (mine !== turn.current) return
      setItems([])
      setError('Tenor could not load. Check your connection and try again, or use My GIFs.')
    }
    setSearching(false)
    surface.current?.scrollTo(0, 0)
  }, [])

  useEffect(() => {
    const next = query.trim()
    const timer = setTimeout(
      () => {
        if (current.current !== normalizeTerm(next)) void run(next)
      },
      next ? 350 : 0,
    )
    return () => clearTimeout(timer)
  }, [query, run])

  // Tenor's page has one screen of results. More of them come from the related searches on it.
  const loadMore = useCallback(async () => {
    const mine = turn.current
    const words = term.split(/\s+/)
    const next = [...tags, ...(words.length > 1 ? words.filter((word) => word.length > 2) : [])].find(
      (tag) => !used.current.has(normalizeTerm(tag)),
    )
    if (!next || used.current.size > 14) return setMore('end')
    setMore('loading')
    try {
      const found = await searchTenor(next)
      if (mine !== turn.current) return
      used.current.add(normalizeTerm(next))
      setItems((shown) => {
        const known = new Set(shown.map((item) => item.id))
        return [...shown, ...found.items.filter((item) => !known.has(item.id))]
      })
      setMore('idle')
    } catch {
      if (mine === turn.current) setMore('failed')
    }
  }, [tags, term])

  const shown = showRecent ? recent : items
  const canGrow = !showRecent && !searching && !error && items.length > 0
  useEffect(() => {
    if (!canGrow || more !== 'idle') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void loadMore()
      },
      { root: surface.current, rootMargin: '700px 0px' },
    )
    observer.observe(end.current!)
    return () => observer.disconnect()
  }, [canGrow, more, loadMore])

  const pick = useCallback(
    async (item: TenorItem) => {
      setSending(item.id)
      setNotice('')
      try {
        const file = await tenorFile(item)
        // Closing the picker cancels a GIF that was still loading.
        if (!open.current) return
        rememberTenor(me, item)
        onSend(file)
      } catch {
        if (open.current) setNotice('This GIF could not be loaded. Try again or pick another one.')
      } finally {
        if (open.current) setSending('')
      }
    },
    [me, onSend],
  )
  const star = useCallback(
    async (item: TenorItem) => {
      setNotice('')
      try {
        await (saved.has(tenorId(item)) ? onUnsave(item) : onSave(item))
      } catch {
        if (open.current) setNotice('This GIF could not be saved on this PC.')
      }
    },
    [saved, onSave, onUnsave],
  )

  const arranged = useMemo(() => arrange(shown, columns), [shown, columns])
  const waiting = searching && !showRecent
  return (
    <>
      <div className="dc-expression-search">
        <Search size={16} />
        <input
          autoFocus
          aria-label="Search Tenor GIFs"
          type="text"
          dir="auto"
          placeholder="Search Tenor"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            e.preventDefault()
            if (error || current.current !== normalizeTerm(query)) void run(query.trim(), !!error)
          }}
        />
        {query && (
          <button type="button" aria-label="Clear search" title="Clear search" onClick={() => setQuery('')}>
            <X size={15} />
          </button>
        )}
      </div>

      <div className="dc-tenor-tags" role="group" aria-label="Categories">
        {recent.length > 0 && (
          <button type="button" aria-pressed={showRecent} onClick={() => setShowRecent(true)}>
            <Clock3 size={13} />
            Recent
          </button>
        )}
        <button
          type="button"
          aria-pressed={!showRecent && !term}
          onClick={() => {
            setShowRecent(false)
            setQuery('')
          }}
        >
          <TrendingUp size={13} />
          Trending
        </button>
        {tags.map((tag) => (
          <button
            key={tag}
            type="button"
            dir="auto"
            onClick={() => {
              setShowRecent(false)
              setQuery(tag)
            }}
          >
            {tag}
          </button>
        ))}
      </div>

      {notice && (
        <div role="alert" className="dc-error">
          {notice}
        </div>
      )}

      <div className="dc-tenor-surface" ref={surface} aria-busy={waiting} data-waiting={waiting || undefined}>
        {error && !showRecent ? (
          <div className="dc-tenor-error" role="alert">
            <span>{error}</span>
            <div className="dc-tenor-error-actions">
              <button type="button" onClick={() => void run(term, true)}>
                Try again
              </button>
              <button type="button" onClick={onLocal}>
                Use My GIFs
              </button>
            </div>
          </div>
        ) : waiting && !items.length ? (
          <div className="dc-tenor-grid" role="status" aria-label="Loading GIFs">
            {Array.from({ length: columns }, (_, column) => (
              <div key={column}>
                {skeletons
                  .filter((_, i) => i % columns === column)
                  .map((shape, i) => (
                    <div key={i} className="dc-tenor-card" style={{ aspectRatio: String(shape) }}>
                      <span className="dc-tenor-skeleton" />
                    </div>
                  ))}
              </div>
            ))}
          </div>
        ) : (
          <div className="dc-tenor-grid">
            {arranged.map((column, i) => (
              <div key={i}>
                {column.map((item) => (
                  <Tile
                    key={item.id}
                    item={item}
                    saved={saved.has(tenorId(item))}
                    sending={sending === item.id}
                    disabled={!!sending}
                    onPick={pick}
                    onStar={star}
                  />
                ))}
              </div>
            ))}
          </div>
        )}
        <div ref={end} className="dc-tenor-end">
          {canGrow &&
            (more === 'loading' ? (
              <LoaderCircle className="dc-spin" size={18} aria-label="Loading more GIFs" />
            ) : more === 'failed' ? (
              <button type="button" onClick={() => void loadMore()}>
                Load more
              </button>
            ) : null)}
        </div>
      </div>
    </>
  )
}
