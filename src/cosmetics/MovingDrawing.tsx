import { memo, useLayoutEffect, useRef } from 'react'
import { drive } from '../motionClock'
import { pauseOffscreen } from './motion'

// An animated SVG in an <img> is out of reach: Chromium redraws it at its own pace, and no style can pause it.
// Sixteen Portal frames in a chat kept more than a whole CPU core busy. Drawn on a canvas, the same picture
// follows the motion clock and rests by the same styles as every other decoration.
type Source = {
  image: HTMLImageElement
  users: number
  // When the picture was last drawn, or 0 while it rests.
  at: number
  // One drawing per size, shared by everyone who wears the frame.
  sheets: Map<number, { canvas: HTMLCanvasElement; at: number }>
}
const sources = new Map<string, Source>()

function hold(src: string) {
  let source = sources.get(src)
  if (!source) {
    source = { image: new Image(), users: 0, at: 0, sheets: new Map() }
    source.image.className = 'drawing-source'
    source.image.alt = ''
    source.image.hidden = true
    source.image.src = src
    document.body.append(source.image)
    sources.set(src, source)
  }
  source.users++
  return source
}

// Chromium moves an SVG picture on only while the page shows it, so a single invisible pixel of it stays in
// the page for as long as somebody draws it. Hidden, it keeps its place and costs nothing.
function wake(source: Source, at: number) {
  const resting = !source.at
  source.at = at
  if (!resting) return
  source.image.hidden = false
  const rest = () => {
    if (performance.now() - source.at < 200) return void setTimeout(rest, 200)
    source.at = 0
    source.image.hidden = true
  }
  setTimeout(rest, 200)
}

// The drawings are small and change all the time. In plain memory they cost far less than on the graphics card.
const paint = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })

function sheet({ image, sheets }: Source, size: number, at: number) {
  let entry = sheets.get(size)
  if (!entry) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    entry = { canvas, at: -1 }
    sheets.set(size, entry)
  }
  if (entry.at !== at) {
    entry.at = at
    const { naturalWidth: w, naturalHeight: h } = image
    const fit = size / Math.max(w, h)
    const context = paint(entry.canvas)
    context?.clearRect(0, 0, size, size)
    context?.drawImage(image, (size - w * fit) / 2, (size - h * fit) / 2, w * fit, h * fit)
  }
  return entry.canvas
}

function show(canvas: HTMLCanvasElement, src: string) {
  const source = hold(src)
  let size = 0
  const draw = (at: number) => {
    if (!size || !source.image.naturalWidth) return
    const context = paint(canvas)
    context?.clearRect(0, 0, size, size)
    context?.drawImage(sheet(source, size, at), 0, 0)
  }
  // A resting frame shows the moment at which it appeared or changed its size.
  const now = () => draw(performance.now())
  // The size in pixels of the display, so the drawing stays as sharp as the picture was.
  const sizes = new ResizeObserver(([entry]) => {
    const next = Math.round(entry.devicePixelContentBoxSize[0].inlineSize)
    if (next === size) return
    size = canvas.width = canvas.height = next
    now()
  })
  sizes.observe(canvas, { box: 'device-pixel-content-box' })
  source.image.addEventListener('load', now)
  const release = drive(canvas, (at) => {
    wake(source, at)
    draw(at)
  })
  return () => {
    release()
    sizes.disconnect()
    source.image.removeEventListener('load', now)
    if (--source.users) return
    source.image.remove()
    sources.delete(src)
  }
}

export const MovingDrawing = memo(function MovingDrawing({
  src,
  id,
  compact,
  scale,
}: {
  src: string
  id: string
  compact: boolean
  scale: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (canvas.current) return show(canvas.current, src)
  }, [src])
  useLayoutEffect(() => pauseOffscreen(canvas.current), [])
  return (
    <canvas
      ref={canvas}
      className="af-portal-img"
      data-compact={compact}
      data-portal-frame={id}
      aria-hidden
      style={{ inset: `${(1 - scale) * 50}%`, width: `${scale * 100}%`, height: `${scale * 100}%` }}
    />
  )
})
