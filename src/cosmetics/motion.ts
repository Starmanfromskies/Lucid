import { wakeMotion } from '../motionClock'

// React 19 callback ref. A single observer covers the gallery, roster and chat.
let observer: IntersectionObserver | undefined

export function pauseOffscreen(element: Element | null) {
  if (!element || typeof IntersectionObserver === 'undefined') return
  observer ??= new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries)
      target.toggleAttribute('data-art-paused', !isIntersecting)
    wakeMotion()
  })
  element.setAttribute('data-cosmetic', '')
  observer.observe(element)
  return () => observer?.unobserve(element)
}
