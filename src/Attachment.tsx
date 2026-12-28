import { memo, useEffect, useRef, useState } from 'react'
import { ArrowDown, FileText, ImageIcon, LoaderCircle, RotateCw } from 'lucide-react'
import { attachmentKind, fitMedia, INLINE_GIF_LIMIT } from './gifMedia'
import { playInView } from './loopingVideo'
import { saveAttachment, useAttachment, type Media } from './attachments'
import { errorText, type Message } from './useMessageHistory'

export const fileSize = (n: number) =>
  n < 1024 ? n + ' B' : n < 1024 ** 2 ? Math.ceil(n / 1024) + ' KB' : (n / 1024 ** 2).toFixed(1) + ' MB'

/** The picture or looping clip itself. */
export function MediaView({ media, name }: { media: Media; name: string }) {
  return media.video ? (
    <video
      ref={playInView}
      className="dc-preview"
      src={media.url}
      aria-label={name}
      preload="auto"
      loop
      muted
      playsInline
      disablePictureInPicture
    />
  ) : (
    <img className="dc-preview" src={media.url} alt={name} draggable={false} />
  )
}

export const Attachment = memo(function Attachment({
  message,
  saveSeq = 0,
  onOpen,
}: {
  message: Message
  saveSeq?: number
  onOpen: (id: number) => void
}) {
  const file = message.file!
  const kind = attachmentKind(file.name, file.size)
  const heavy = kind !== 'file' && file.size > INLINE_GIF_LIMIT
  const box = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)
  const { media, failure, percent, retry } = useAttachment(message, near)
  const [saving, setSaving] = useState(false)
  const [saved, progress] = useState(0)
  const [error, setError] = useState('')
  // Load a screen or two ahead of the reader. Pictures over 8 MB wait for a click.
  useEffect(() => {
    const node = box.current
    if (kind === 'file' || heavy || near || media || !node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true)
      },
      { root: node.closest('.dc-feed'), rootMargin: '1200px 0px' },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [kind, heavy, near, media])

  async function save() {
    if (saving) return
    setSaving(true)
    setError('')
    progress(0)
    try {
      await saveAttachment(message, progress)
    } catch (e) {
      setError(errorText(e))
    } finally {
      setSaving(false)
    }
  }
  const saveRef = useRef(save)
  saveRef.current = save
  const lastSave = useRef(saveSeq)
  useEffect(() => {
    if (saveSeq > lastSave.current) {
      lastSave.current = saveSeq
      void saveRef.current()
    }
  }, [saveSeq])

  const alert = error && (
    <div role="alert" className="dc-error">
      {error}
    </div>
  )
  // A clip is a plain file until its bytes prove that it is a silent loop.
  if (kind === 'file' || failure?.plain || (kind === 'clip' && !media))
    return (
      <div ref={box}>
        <button
          type="button"
          className="dc-file"
          title="Save file"
          aria-label={'Save ' + file.name}
          disabled={saving}
          onClick={() => void save()}
        >
          <span className="dc-file-icon">
            {saving ? <LoaderCircle className="dc-spin" /> : <FileText />}
            {!saving && <ArrowDown className="dc-file-save" />}
          </span>
          <span className="dc-file-name">
            {file.name}
            <small>
              {saving && file.size > INLINE_GIF_LIMIT ? 'Saving ' + saved + '%' : fileSize(file.size)}
            </small>
          </span>
        </button>
        {alert}
      </div>
    )

  const small = kind === 'sticker' || kind === 'emoji'
  const limit = kind === 'sticker' ? 160 : kind === 'emoji' ? 56 : 420
  const size = media
    ? fitMedia(media.width, media.height, limit, limit, small ? 1 : 96)
    : small
      ? { width: limit, height: limit }
      : fitMedia(0, 0)
  const slot = { width: size.width, aspectRatio: size.width + ' / ' + size.height }
  return (
    <div ref={box}>
      {media ? (
        small ? (
          <div className={'dc-media dc-' + kind} style={slot}>
            <MediaView media={media} name={file.name} />
          </div>
        ) : (
          <button
            type="button"
            className={'dc-media dc-' + (kind === 'photo' ? 'photo' : 'gif')}
            style={slot}
            aria-label={'Open ' + (kind === 'photo' ? 'photo ' : 'GIF ') + file.name}
            onClick={() => onOpen(message.id)}
          >
            <MediaView media={media} name={file.name} />
          </button>
        )
      ) : failure || (heavy && !near) ? (
        <button
          type="button"
          className="dc-media dc-media-wait"
          style={slot}
          title={file.name}
          onClick={() => (failure ? retry() : setNear(true))}
        >
          {failure ? <RotateCw size={22} /> : <ImageIcon size={24} />}
          <span>{failure ? failure.text : 'Show photo · ' + fileSize(file.size)}</span>
        </button>
      ) : (
        <div
          className="dc-media dc-media-wait"
          style={slot}
          role="status"
          aria-label={'Loading ' + file.name}
        >
          {near && !small && (
            <svg className="dc-ring" viewBox="0 0 44 44" aria-hidden>
              <circle cx="22" cy="22" r="19" />
              <circle
                cx="22"
                cy="22"
                r="19"
                pathLength="100"
                strokeDasharray={Math.max(6, percent) + ' 100'}
              />
            </svg>
          )}
        </div>
      )}
      {alert}
    </div>
  )
})
