// Silent looping clips in the chat and the GIF library. Every playing clip decodes and redraws, also off screen,
// and the window never counts as hidden for Chromium (calls need that), so nothing else would ever stop them.
// Pausing is enough: unloading the clips far from the reader freed no threads and no graphics memory.
const clips = new Map<HTMLVideoElement, boolean>()
let observer: IntersectionObserver | undefined

const away = () => document.hidden || document.documentElement.hasAttribute('data-art-paused')

function sync(video: HTMLVideoElement) {
  if (!clips.get(video) || away()) video.pause()
  else if (video.paused) void video.play().catch(() => {})
}

function watch() {
  observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      const video = target as HTMLVideoElement
      if (!clips.has(video)) continue
      clips.set(video, isIntersecting)
      sync(video)
    }
  })
  const all = () => {
    for (const video of clips.keys()) sync(video)
  }
  new MutationObserver(all).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-art-paused'],
  })
  document.addEventListener('visibilitychange', all)
  return observer
}

/** React 19 callback ref: plays the clip only while it is on screen in a visible window. */
export function playInView(video: HTMLVideoElement | null) {
  if (!video) return
  clips.set(video, false)
  ;(observer ?? watch()).observe(video)
  return () => {
    observer?.unobserve(video)
    clips.delete(video)
  }
}
