import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { Ban, Clock3, LockKeyhole, Plus, Search, Star, Trash2, X } from 'lucide-react'
import pack from './expressions/catalog.json'
import sheet from './expressions/stickers.webp'
import { Tenor, tenorId } from './Tenor'
import { tenorFile } from './tenorCache'
import { playInView } from './loopingVideo'
import { FeatureNotice, useFeature } from './FeatureGate'
import { featureMessage } from '../server/features.mjs'
import { INLINE_GIF_LIMIT, inferMediaMime, isVideoGifMedia } from './gifMedia'
import {
  isPortalItemNew,
  isSafePortalAssetUrl,
  portalAssetBlob,
  usePortal,
  usePortalAsset,
} from './portal'

export type ExpressionKind = 'GIFs' | 'Stickers' | 'Animated emoji'
type Item = {
  id: string
  kind: ExpressionKind
  name: string
  tags: string
  file?: File
  sprite?: [number, number]
  portalAssetUrl?: string
  isNew?: boolean
}

function portalExpressionKind(kindOrGroup?: unknown): ExpressionKind {
  const s = typeof kindOrGroup === 'string' ? kindOrGroup.toLowerCase() : ''
  if (s.includes('emoji')) return 'Animated emoji'
  if (s.includes('sticker')) return 'Stickers'
  return 'GIFs'
}

// Each GIF is a lazy chunk so animations don't block application startup.
// Embedded bytes work in packaged Electron without fetching a file:// URL.
const loops = import.meta.glob<string>('./expressions/*.gif', { query: '?inline', import: 'default' })
const builtin: Item[] = [
  ...pack.phrases.map(([name, mood, tags], i): Item => ({
    kind: 'GIFs',
    id: 'gif-' + i,
    name,
    tags: tags + ' ' + mood,
  })),
  ...pack.moods.map((name, i): Item => ({
    kind: 'Animated emoji',
    id: 'emoji-' + i,
    name,
    tags: pack.characters[(i * 7) % pack.characters.length],
  })),
  ...pack.moods.flatMap((mood, j) =>
    pack.characters.map((character, i): Item => ({
      kind: 'Stickers',
      id: 'sticker-' + i + '-' + j,
      name: character.split(' ')[0] + ' · ' + mood,
      tags: character,
      sprite: [i, j],
    })),
  ),
]

export function Loop({
  id,
  name,
  file,
  portalAssetUrl,
}: {
  id: string
  name: string
  file?: File
  portalAssetUrl?: string
}) {
  const portalUrl = usePortalAsset(portalAssetUrl)
  const [url, setUrl] = useState('')
  const [failed, fail] = useState(false)
  const isVideo = Boolean(file && isVideoGifMedia(file.name, file.type))
  useEffect(() => {
    if (portalAssetUrl) return
    let active = true
    fail(false)
    if (file) {
      const mime = inferMediaMime(file.name, file.type)
      const blob = mime && file.type !== mime ? new Blob([file], { type: mime }) : file
      const u = URL.createObjectURL(blob)
      setUrl(u)
      return () => URL.revokeObjectURL(u)
    }
    const loader = loops['./expressions/' + id + '.gif']
    if (!loader) {
      fail(true)
      return
    }
    loader().then(
      (u) => {
        if (active) setUrl(u)
      },
      () => {
        if (active) fail(true)
      },
    )
    return () => {
      active = false
    }
  }, [id, file, portalAssetUrl])
  const src = portalAssetUrl ? portalUrl : url
  return failed ? (
    <span>{name}</span>
  ) : src ? (
    isVideo ? (
      <video
        ref={playInView}
        src={src}
        aria-label={name}
        preload="auto"
        loop
        muted
        playsInline
        disablePictureInPicture
        onError={() => fail(true)}
      />
    ) : (
      <img src={src} alt={name} loading="lazy" onError={() => fail(true)} />
    )
  ) : null
}

function validateVideoGif(blob: Blob): Promise<void> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob)
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.preload = 'metadata'
    const done = (err?: Error) => {
      video.removeAttribute('src')
      video.load()
      URL.revokeObjectURL(url)
      if (err) reject(err)
      else resolve()
    }
    const timer = window.setTimeout(() => done(Error('Could not read this GIF file.')), 8000)
    video.onloadedmetadata = () => {
      window.clearTimeout(timer)
      if (video.videoWidth > 0 && video.videoHeight > 0) done()
      else done(Error('Choose a valid GIF file.'))
    }
    video.onerror = () => {
      window.clearTimeout(timer)
      done(Error('Choose a valid GIF, WebP, MP4 or WebM animation.'))
    }
    video.src = url
  })
}

async function makeFile(item: Item) {
  let blob: Blob
  let resolvedMime = ''
  if (item.file) {
    resolvedMime = inferMediaMime(item.file.name, item.file.type) || item.file.type || 'image/gif'
    blob = item.file.type === resolvedMime ? item.file : new Blob([item.file], { type: resolvedMime })
  } else if (item.portalAssetUrl) {
    const fetched = await portalAssetBlob(item.portalAssetUrl)
    if (!fetched) throw Error('Could not load this expression.')
    blob = fetched
  } else if (item.sprite) {
    const image = new Image()
    image.src = sheet
    await image.decode()
    const [i, j] = item.sprite
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 192
    canvas.getContext('2d')!.drawImage(image, 192 * j, 192 * i, 192, 192, 0, 0, 192, 192)
    blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Could not render sticker.')))),
    )
    resolvedMime = blob.type || 'image/png'
  } else {
    const url = await loops['./expressions/' + item.id + '.gif']()
    const raw = atob(url.slice(url.indexOf(',') + 1))
    blob = new Blob([Uint8Array.from(raw, (c) => c.charCodeAt(0))], { type: 'image/gif' })
    resolvedMime = 'image/gif'
  }
  const effectiveType = resolvedMime || blob.type || ''
  const subtype = effectiveType.includes('/') ? effectiveType.split('/')[1].split(';')[0] : ''
  const rawExt = subtype.replace('jpeg', 'jpg').replace(/[^a-z0-9]/gi, '').toLowerCase()
  const fallbackExt = item.kind === 'Stickers' ? 'png' : 'gif'
  const ext = ['png', 'gif', 'webp', 'jpg', 'mp4', 'webm'].includes(rawExt) ? rawExt : fallbackExt
  const mime =
    effectiveType && /^(?:image|video)\//.test(effectiveType)
      ? effectiveType
      : ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'jpg'
            ? 'image/jpeg'
            : ext === 'mp4'
              ? 'video/mp4'
              : ext === 'webm'
                ? 'video/webm'
                : 'image/gif'
  const title =
    item.name
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 100) || 'reaction'
  const prefix =
    item.kind === 'Stickers'
      ? 'sticker-'
      : item.kind === 'Animated emoji'
        ? 'emoji-'
        : mime.startsWith('video/')
          ? 'gif-'
          : ''
  return new File([blob], prefix + title + '.' + ext, { type: mime })
}

// The personal pack is kept on the PC. Only a selected expression enters chat.
function library<T>(user: number, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const db = indexedDB.open('drift-expressions-' + user, 1)
    db.onupgradeneeded = () => db.result.createObjectStore('items', { keyPath: 'id' })
    db.onerror = () => reject(db.error)
    db.onsuccess = () => {
      const tx = db.result.transaction('items', 'readwrite')
      const request = run(tx.objectStore('items'))
      tx.onabort = () => reject(tx.error)
      tx.oncomplete = () => resolve(request.result)
      db.result.close()
    }
  })
}
function saved(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]')
  } catch {
    return []
  }
}

export function Expressions({
  tab,
  me,
  onClose,
  onSend,
  onKind,
}: {
  tab: ExpressionKind | 'Tenor'
  me: number
  onClose: () => void
  onSend: (file: File) => void
  onKind: (kind: ExpressionKind | 'Tenor') => void
}) {
  const key = 'expressions:' + me + ':'
  const portal = usePortal()
  const tenorState = useFeature('chat.tenor')
  const expressionsState = useFeature('chat.expressions')
  const online = tab === 'Tenor'
  const kind = tab === 'Tenor' ? 'GIFs' : tab
  const [query, search] = useState('')
  const [filter, select] = useState('All')
  const [favorites, favorite] = useState(() => saved(key + 'favorites'))
  const [recent] = useState(() => saved(key + 'recent'))
  const [custom, setCustom] = useState<Item[]>([])
  const [error, setError] = useState('')
  const [busy, wait] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const items = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = root.current!,
      row = panel.parentElement!
    const resize = () => {
      // The chat clips the panel, so keep its tabs and close button below the top of the chat.
      const top = row.closest('.dc-chat')?.getBoundingClientRect().top ?? 36
      panel.style.maxHeight = row.getBoundingClientRect().top - top - 18 + 'px'
    }
    const observer = new ResizeObserver(resize)
    observer.observe(row)
    observer.observe(document.documentElement)
    resize()
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    let active = true
    library<Item[]>(me, (s) => s.getAll()).then(
      (data) => {
        if (active) setCustom(data)
      },
      () => {
        if (active) setError('Could not open your personal library.')
      },
    )
    return () => {
      active = false
    }
  }, [me])
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      const node = e.target as Element
      if (!root.current?.contains(node) && !node.closest('.dc-input-row .dc-icon')) onClose()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    window.addEventListener('drift-close-expressions', onClose)
    return () => {
      window.removeEventListener('drift-close-expressions', onClose)
      window.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [onClose])
  useEffect(() => {
    items.current?.scrollTo(0, 0)
  }, [kind, query, filter])

  const portalItems = useMemo<Item[]>(() => {
    const out: Item[] = []
    for (const item of portal?.expressions ?? []) {
      if (!isSafePortalAssetUrl(item.assetUrl)) continue
      const exprKind = portalExpressionKind(item.config?.kind ?? item.group)
      const tags = [
        item.group,
        typeof item.config?.tags === 'string' ? item.config.tags : Array.isArray(item.config?.tags) ? item.config.tags.join(' ') : '',
        typeof item.config?.mood === 'string' ? item.config.mood : '',
      ]
        .filter(Boolean)
        .join(' ')
      out.push({
        id: 'portal-' + item.id,
        kind: exprKind,
        name: item.label,
        tags,
        portalAssetUrl: item.assetUrl,
        isNew: isPortalItemNew(item),
      })
    }
    return out
  }, [portal?.expressions])

  const all = [...custom, ...portalItems, ...builtin].filter((x) => x.kind === kind)
  const list = filter === 'Recent' ? recent.flatMap((id) => all.filter((x) => x.id === id)) : all
  const shown = list.filter((x) => {
    if (filter === 'Mine' && !x.file) return false
    if (filter === 'Favorites' && !favorites.includes(x.id)) return false
    if (
      !['All', 'Mine', 'Favorites', 'Recent'].includes(filter) &&
      !x.tags.toLowerCase().includes(filter.toLowerCase())
    )
      return false
    return (x.name + ' ' + x.tags).toLowerCase().includes(query.trim().toLowerCase())
  })
  function persist(name: string, ids: string[]) {
    try {
      localStorage.setItem(key + name, JSON.stringify(ids))
    } catch {
      setError('Could not save your selection on this PC.')
    }
  }
  function star(id: string) {
    const next = favorites.includes(id) ? favorites.filter((x) => x !== id) : [id, ...favorites]
    favorite(next)
    persist('favorites', next)
  }
  async function upload(file?: File) {
    if (!file) return
    wait(true)
    setError('')
    try {
      const mime = inferMediaMime(file.name, file.type)
      const allowedGif = mime === 'image/gif' || mime === 'image/webp' || mime === 'video/mp4' || mime === 'video/webm'
      const allowedOther = /^image\/(png|gif|webp|jpeg)$/.test(mime)
      if (kind === 'GIFs' ? !allowedGif : !allowedOther)
        throw Error(
          kind === 'GIFs'
            ? 'Choose a GIF, WebP, MP4 or WebM animation.'
            : 'Choose a GIF, PNG, WebP or JPEG.',
        )
      if (file.size > INLINE_GIF_LIMIT) throw Error('Choose a file up to 8 MB for your library.')
      const normalized = file.type === mime ? file : new File([file], file.name, { type: mime })
      if (mime.startsWith('video/')) {
        await validateVideoGif(normalized)
      } else {
        const bitmap = await createImageBitmap(normalized)
        bitmap.close()
      }
      const item: Item = {
        id: crypto.randomUUID(),
        file: normalized,
        name: file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '),
        tags: '',
        kind,
      }
      await library(me, (s) => s.put(item))
      setCustom((prev) => [item, ...prev])
      select('Mine')
      search('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add that GIF.')
    } finally {
      wait(false)
    }
  }
  const savedTenor = useMemo(() => new Set(custom.map((item) => item.id)), [custom])
  async function saveTenor(item: TenorItem) {
    const id = tenorId(item)
    const entry: Item = { id, kind: 'GIFs', file: await tenorFile(item), name: item.title, tags: 'tenor' }
    await library(me, (s) => s.put(entry))
    setCustom((old) => [entry, ...old.filter((i) => i.id !== id)])
    if (!favorites.includes(id)) star(id)
  }
  async function forgetTenor(item: TenorItem) {
    const id = tenorId(item)
    await library(me, (s) => s.delete(id))
    setCustom((old) => old.filter((i) => i.id !== id))
    if (favorites.includes(id)) star(id)
  }
  async function remove(id: string) {
    try {
      await library(me, (s) => s.delete(id))
      setCustom((prev) => prev.filter((x) => x.id !== id))
      if (favorites.includes(id)) star(id)
    } catch {
      setError('Could not remove this item.')
    }
  }
  async function choose(item: Item) {
    wait(true)
    setError('')
    try {
      const file = await makeFile(item)
      if (!root.current) return
      persist('recent', [item.id, ...recent.filter((id) => id !== item.id)].slice(0, 60))
      onSend(file)
    } catch {
      setError('Could not prepare this image. Please try again.')
    } finally {
      wait(false)
    }
  }
  const filters = [
    'All',
    'Favorites',
    'Recent',
    'Mine',
    ...(kind === 'GIFs' ? ['Love', 'Gaming', 'Happy', 'Sad'] : []),
  ]
  return (
    <div
      ref={root}
      className={'dc-expressions' + (online ? ' dc-online' : '')}
      role="dialog"
      aria-label="Expression library"
    >
      <div className="dc-expression-tabs">
        {tenorState !== 'hidden' && (
          <button
            type="button"
            disabled={busy || tenorState !== 'enabled'}
            title={tenorState !== 'enabled' ? featureMessage(tenorState, 'Tenor GIFs') : undefined}
            aria-pressed={online}
            onClick={() => onKind('Tenor')}
          >
            {tenorState === 'locked' && <LockKeyhole size={13} />}
            {tenorState === 'disabled' && <Ban size={13} />}
            Tenor
          </button>
        )}
        {expressionsState !== 'hidden' &&
          (['GIFs', 'Stickers', 'Animated emoji'] as const).map((tab) => (
            <button
              key={tab}
              disabled={busy || expressionsState !== 'enabled'}
              title={expressionsState !== 'enabled' ? featureMessage(expressionsState, tab) : undefined}
              aria-pressed={!online && kind === tab}
              onClick={() => {
                onKind(tab)
                select('All')
                search('')
                setError('')
              }}
            >
              {expressionsState === 'locked' && <LockKeyhole size={13} />}
              {expressionsState === 'disabled' && <Ban size={13} />}
              {tab === 'GIFs' ? 'My GIFs' : tab}
            </button>
          ))}
        <button title="Close library" aria-label="Close library" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      {online ? (
        tenorState === 'enabled' ? (
          <Tenor
            me={me}
            saved={savedTenor}
            onSave={saveTenor}
            onUnsave={forgetTenor}
            onSend={onSend}
            onLocal={() => onKind('GIFs')}
          />
        ) : (
          <FeatureNotice state={tenorState} label="Tenor GIFs" />
        )
      ) : expressionsState !== 'enabled' ? (
        <FeatureNotice state={expressionsState} label="Stickers and expressions" />
      ) : (
        <>
          <div className="dc-expression-search">
            <Search size={16} />
            <input
              autoFocus
              aria-label="Search library"
              placeholder={'Search ' + (kind === 'GIFs' ? kind : kind.toLowerCase())}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <input
              hidden
              ref={input}
              type="file"
              accept={
                kind === 'GIFs'
                  ? 'image/gif,image/webp,video/mp4,video/webm,.gif,.webp,.mp4,.webm'
                  : 'image/gif,image/png,image/jpeg,image/webp'
              }
              onChange={(e) => {
                void upload(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <button
              disabled={busy}
              title="Add to your library on this PC"
              onClick={() => input.current?.click()}
            >
              <Plus size={15} />
              Add
            </button>
          </div>
          <div className="dc-expression-filters">
            {filters.map((f) => (
              <button key={f} title={f} aria-label={f} aria-pressed={filter === f} onClick={() => select(f)}>
                {f === 'Favorites' ? <Star size={15} /> : f === 'Recent' ? <Clock3 size={15} /> : f}
              </button>
            ))}
          </div>
          {error && (
            <div role="alert" className="dc-error">
              {error}
            </div>
          )}
          <div className="dc-gallery" ref={items} data-kind={kind}>
            {shown.map(({ id, name, sprite, file, portalAssetUrl, isNew }, index) => (
              <div className="dc-card" key={id}>
                {isNew && <span className="portal-new-badge">NEW</span>}
                <button
                  title={'Send ' + name}
                  aria-label={'Send ' + name}
                  className="dc-art"
                  disabled={busy}
                  onClick={() => void choose(shown[index])}
                >
                  {sprite ? (
                    <span
                      style={{
                        backgroundImage: 'url("' + sheet + '")',
                        backgroundSize: pack.moods.length * 100 + '% ' + pack.characters.length * 100 + '%',
                        backgroundPosition:
                          (sprite[1] / (pack.moods.length - 1)) * 100 +
                          '% ' +
                          (sprite[0] / (pack.characters.length - 1)) * 100 +
                          '%',
                      }}
                    />
                  ) : (
                    <Loop id={id} file={file} portalAssetUrl={portalAssetUrl} name={name} />
                  )}
                </button>
                <button
                  className="dc-star"
                  aria-label={'Favorite ' + name}
                  title={favorites.includes(id) ? 'Remove from favorites' : 'Add to favorites'}
                  aria-pressed={favorites.includes(id)}
                  onClick={() => star(id)}
                >
                  <Star size={13} fill={favorites.includes(id) ? 'currentColor' : 'none'} />
                </button>
                {file && (
                  <button
                    className="dc-remove"
                    aria-label={'Remove ' + name}
                    title="Remove from library"
                    onClick={() => void remove(id)}
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
            {!shown.length && (
              <p>
                {query
                  ? 'No matches. Try a different search.'
                  : filter === 'Favorites'
                    ? 'Star an item to keep it here.'
                    : filter === 'Mine'
                      ? 'Choose Add to save an image on this PC.'
                      : 'Your recent picks will appear here.'}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  )
}
